import { webcrypto } from "node:crypto";

import vectors from "./fixtures/legacy-v2-handoff.json";

import { bytesToBase64 } from "@/lib/base64";
import { openLegacyWebWords } from "@/lib/legacy-v2/web-words";

/*
 * The words of the wallet the v2 web app created, as its browser kept them (web-words.ts): encrypted
 * by the v2 account's password with WebCrypto (SwissBitcoinPay/app, `AsyncStorage.ts` on the web),
 * opened here with @noble's PBKDF2 and AES-GCM.
 */

const { stored, password, words } = vectors.wallet;
const WORDS = words.split(" ");

/** `text` encrypted by `secret` as the v2 web app's AsyncStorage.setItem does, a salt of its own. */
async function encryptLikeTheV2App(text: string, secret: string): Promise<string> {
  const { subtle } = webcrypto;
  const encoder = new TextEncoder();
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const material = await subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );
  const key = await subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 100_000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  );
  const sealed = new Uint8Array(
    await subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(text))
  );
  const combined = new Uint8Array(16 + 12 + sealed.length);
  combined.set(salt);
  combined.set(iv, 16);
  combined.set(sealed, 28);
  return bytesToBase64(combined);
}

describe("the v2 web app's wallet words", () => {
  it("open with the password they were encrypted with, as the vectors say", async () => {
    await expect(openLegacyWebWords(stored, password)).resolves.toEqual({
      status: "words",
      words: WORDS
    });
  });

  it("open as WebCrypto encrypted them, a password out of ASCII included", async () => {
    const secret = "Läkeside café 2025 ✓";
    await expect(
      openLegacyWebWords(await encryptLikeTheV2App(words, secret), secret)
    ).resolves.toEqual({ status: "words", words: WORDS });
    // Separated by commas, in capitals.
    await expect(
      openLegacyWebWords(await encryptLikeTheV2App(WORDS.join(",").toUpperCase(), secret), secret)
    ).resolves.toEqual({ status: "words", words: WORDS });
  });

  it("say when another password does not open them", async () => {
    await expect(openLegacyWebWords(stored, "Lakeside-2026")).resolves.toEqual({
      status: "refused"
    });
    await expect(openLegacyWebWords(stored, "")).resolves.toEqual({ status: "refused" });
  });

  it("are the value itself when the v2 app kept them without a password", async () => {
    await expect(openLegacyWebWords(` ${words} `, "anything")).resolves.toEqual({
      status: "words",
      words: WORDS
    });
    await expect(openLegacyWebWords(WORDS.join(","), "anything")).resolves.toEqual({
      status: "words",
      words: WORDS
    });
  });

  it("are none in any other value, opened or not", async () => {
    for (const value of [
      "",
      "not base64!",
      bytesToBase64(new Uint8Array(40)),
      words.replace("about", "abandon")
    ]) {
      await expect(openLegacyWebWords(value, password)).resolves.toEqual({ status: "unreadable" });
    }
    // Opened by its password, but no wallet's words.
    await expect(
      openLegacyWebWords(await encryptLikeTheV2App("hello world", password), password)
    ).resolves.toEqual({ status: "unreadable" });
  });
});
