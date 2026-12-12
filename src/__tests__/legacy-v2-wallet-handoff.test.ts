import { webcrypto } from "node:crypto";

import { p256 } from "@noble/curves/nist.js";

import vectors from "./fixtures/legacy-v2-handoff.json";

import {
  LEGACY_V2_HANDOFF_PATH,
  LEGACY_V2_RELAY_PROBE_PATH,
  LEGACY_V2_WEB_ORIGINS
} from "@/config/legacy-v2";
import { base64UrlToBytes, bytesToBase64Url } from "@/lib/base64";
import {
  legacyHandoffFragment,
  legacyHandoffPendingText,
  legacyWalletHandoffFetchUrl,
  newLegacyWalletHandoffKey,
  openLegacyWalletSeal,
  parseLegacyHandoff,
  parseLegacyHandoffPending,
  type LegacyWalletSeal
} from "@/lib/legacy-v2/handoff";
import type * as WebStore from "@/lib/legacy-v2/store.web";
import { openLegacyWebWords } from "@/lib/legacy-v2/web-words";

/*
 * The v2 wallet's hand-off (handoff.ts, version 2): the v2 web app of `app.` hands the words of the
 * wallet it created in its browser, still encrypted by the v2 account's password, sealed for the
 * key of the tab that asked ("A merchant account" or "Both" of the migration's choice,
 * store.web.ts). Its vectors (fixtures/legacy-v2-handoff.json, `wallet`) were sealed with
 * WebCrypto, as the v2 web app seals; the same vectors are the v2 web app's own
 * (SwissBitcoinPay/app, `migration-relais-v2.json`).
 */

const wallet = vectors.wallet;
const NONCE = vectors.nonce;
const TTL = 30 * 60 * 1000;
/** Bytes of base64url text, in a buffer of their own (what WebCrypto takes). */
const bytes = (text: string) => new Uint8Array(base64UrlToBytes(text)!);

/** The value sealed for `publicKey`, as the v2 web app seals it: WebCrypto, a key of its own. */
async function sealLikeTheV2App(
  stored: string,
  publicKey: Uint8Array,
  nonce: string
): Promise<Record<string, string>> {
  const { subtle } = webcrypto;
  const encoder = new TextEncoder();
  const ephemeral = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits"
  ]);
  const theirs = await subtle.importKey(
    "raw",
    new Uint8Array(publicKey),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const shared = await subtle.deriveBits(
    { name: "ECDH", public: theirs },
    ephemeral.privateKey,
    256
  );
  const ikm = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const key = await subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: bytes(nonce),
      info: encoder.encode("sbp-v2-wallet-handoff-1")
    },
    ikm,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  );
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(nonce) },
    key,
    encoder.encode(stored)
  );
  const epk = await subtle.exportKey("raw", ephemeral.publicKey);
  return {
    epk: bytesToBase64Url(new Uint8Array(epk)),
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(new Uint8Array(ct))
  };
}

/** The seal of the vectors, as this app reads it. */
function vectorSeal(): LegacyWalletSeal {
  const found = parseLegacyHandoff(wallet.fragment, NONCE);
  if (!found || !("wallet" in found) || !found.wallet) throw new Error("no seal");
  return found.wallet;
}

describe("the v2 wallet's hand-off format", () => {
  it("is the one of the shared vectors, each of its steps", async () => {
    expect(wallet.probePath).toBe(LEGACY_V2_RELAY_PROBE_PATH);
    expect(bytesToBase64Url(p256.getPublicKey(bytes(wallet.secretKey), false))).toBe(
      wallet.publicKey
    );
    expect(legacyWalletHandoffFetchUrl(bytes(wallet.publicKey), NONCE)).toBe(wallet.fetchUrl);
    expect(
      wallet.fetchUrl.startsWith(`${LEGACY_V2_WEB_ORIGINS.app}${LEGACY_V2_HANDOFF_PATH}?k=`)
    ).toBe(true);
    expect(legacyHandoffFragment(wallet.payload)).toBe(wallet.fragment);
    expect(legacyHandoffFragment(wallet.empty.payload)).toBe(wallet.empty.fragment);
    expect(parseLegacyHandoff(wallet.empty.fragment, NONCE)).toEqual({ wallet: null });

    const seal = vectorSeal();
    expect(bytesToBase64Url(seal.epk)).toBe(wallet.payload.wallet.epk);
    expect(bytesToBase64Url(seal.epk)).toBe(
      bytesToBase64Url(p256.getPublicKey(bytes(wallet.ephemeralSecretKey), false))
    );
    expect(bytesToBase64Url(seal.iv)).toBe(wallet.iv);
    // Opened: the v2 app's value as it kept it, which the password opens.
    const stored = openLegacyWalletSeal(seal, bytes(wallet.secretKey), NONCE);
    expect(stored).toBe(wallet.stored);
    await expect(openLegacyWebWords(stored!, wallet.password)).resolves.toEqual({
      status: "words",
      words: wallet.words.split(" ")
    });
  });

  it("opens what the v2 web app seals with WebCrypto, any key of its", async () => {
    const pair = newLegacyWalletHandoffKey((length) =>
      webcrypto.getRandomValues(new Uint8Array(length))
    );
    const sealed = await sealLikeTheV2App(wallet.stored, pair.publicKey, NONCE);
    const found = parseLegacyHandoff(
      legacyHandoffFragment({ v: 2, nonce: NONCE, wallet: sealed }),
      NONCE
    );
    expect(found).toMatchObject({ wallet: { epk: expect.any(Uint8Array) } });
    const seal = (found as { wallet: LegacyWalletSeal }).wallet;
    expect(openLegacyWalletSeal(seal, pair.secretKey, NONCE)).toBe(wallet.stored);
  });

  it("draws the key pair of a request from the random bytes it is given", () => {
    const seed = new Uint8Array(48).fill(7);
    const pair = newLegacyWalletHandoffKey((length) => {
      expect(length).toBe(48);
      return seed;
    });
    expect(p256.utils.isValidSecretKey(pair.secretKey)).toBe(true);
    expect(pair.publicKey).toEqual(p256.getPublicKey(pair.secretKey, false));
    expect(pair.publicKey).toHaveLength(65);
    // The seed is wiped once used.
    expect(seed.every((byte) => byte === 0)).toBe(true);
  });

  it("is taken only with the nonce its tab waits for", () => {
    expect(parseLegacyHandoff(wallet.fragment, null)).toEqual({ refused: "nonce" });
    expect(parseLegacyHandoff(wallet.fragment, "B".repeat(22))).toEqual({ refused: "nonce" });
  });

  it("refuses a wallet out of the shape the v2 web app writes", () => {
    const { epk, iv, ct } = wallet.payload.wallet;
    const refused = (payload: Record<string, unknown>) =>
      parseLegacyHandoff(legacyHandoffFragment({ v: 2, nonce: NONCE, ...payload }), NONCE);
    const shape = { refused: "shape" };
    expect(refused({})).toEqual(shape);
    expect(refused({ wallet: "sealed" })).toEqual(shape);
    expect(refused({ wallet: null, role: "owner" })).toEqual(shape);
    expect(refused({ wallet: { epk, iv } })).toEqual(shape);
    expect(refused({ wallet: { epk, iv, ct, words: "x" } })).toEqual(shape);
    // A compressed point, an IV of 16 bytes, a ciphertext without its tag, or far too long.
    const compressed = bytesToBase64Url(p256.getPublicKey(bytes(wallet.ephemeralSecretKey), true));
    expect(refused({ wallet: { epk: compressed, iv, ct } })).toEqual(shape);
    expect(refused({ wallet: { epk, iv: bytesToBase64Url(new Uint8Array(16)), ct } })).toEqual(
      shape
    );
    expect(refused({ wallet: { epk, iv, ct: bytesToBase64Url(new Uint8Array(16)) } })).toEqual(
      shape
    );
    expect(refused({ wallet: { epk, iv, ct: bytesToBase64Url(new Uint8Array(4_200)) } })).toEqual(
      shape
    );
    expect(refused({ wallet: { epk: `${epk}==`, iv, ct } })).toEqual(shape);
    expect(refused({ wallet: { epk: 1, iv, ct } })).toEqual(shape);
  });

  it("opens nothing with another key, another nonce, or a seal altered", () => {
    const seal = vectorSeal();
    const secretKey = bytes(wallet.secretKey);
    const other = newLegacyWalletHandoffKey((length) => new Uint8Array(length).fill(9));
    expect(openLegacyWalletSeal(seal, other.secretKey, NONCE)).toBeNull();
    expect(openLegacyWalletSeal(seal, secretKey, "B".repeat(22))).toBeNull();
    expect(openLegacyWalletSeal(seal, secretKey, "not a nonce")).toBeNull();
    const ct = seal.ct.slice();
    ct[0] ^= 1;
    expect(openLegacyWalletSeal({ ...seal, ct }, secretKey, NONCE)).toBeNull();
    const iv = seal.iv.slice();
    iv[0] ^= 1;
    expect(openLegacyWalletSeal({ ...seal, iv }, secretKey, NONCE)).toBeNull();
    // A point off the curve.
    const epk = seal.epk.slice();
    epk[64] ^= 1;
    expect(openLegacyWalletSeal({ ...seal, epk }, secretKey, NONCE)).toBeNull();
    // Untouched, it still opens.
    expect(openLegacyWalletSeal(seal, secretKey, NONCE)).toBe(wallet.stored);
  });
});

describe("a wallet's request awaiting its answer", () => {
  const now = 1_800_000_000_000;
  const walletKey = bytes(wallet.secretKey);

  it("keeps the secret key of its request, for half an hour", () => {
    const text = legacyHandoffPendingText({ nonce: NONCE, at: now, walletKey });
    expect(JSON.parse(text)).toEqual({
      nonce: NONCE,
      at: now,
      purpose: "wallet",
      key: wallet.secretKey
    });
    expect(parseLegacyHandoffPending(text, now + TTL)).toEqual({
      nonce: NONCE,
      at: now,
      walletKey
    });
    expect(parseLegacyHandoffPending(text, now + TTL + 1)).toBeNull();
  });

  it("keeps whether its owner holds cards, only as `true`", () => {
    const text = legacyHandoffPendingText({ nonce: NONCE, at: now, walletKey, cards: true });
    expect(JSON.parse(text)).toEqual({
      nonce: NONCE,
      at: now,
      purpose: "wallet",
      key: wallet.secretKey,
      cards: true
    });
    expect(parseLegacyHandoffPending(text, now)).toEqual({
      nonce: NONCE,
      at: now,
      walletKey,
      cards: true
    });
    // Any other value says nothing of cards, the request still awaited.
    const kept = { nonce: NONCE, at: now, purpose: "wallet", key: wallet.secretKey };
    for (const cards of [false, "true", 1, null, {}]) {
      expect(parseLegacyHandoffPending(JSON.stringify({ ...kept, cards }), now)).toEqual({
        nonce: NONCE,
        at: now,
        walletKey
      });
    }
    // An account's request never says it.
    expect(JSON.parse(legacyHandoffPendingText({ nonce: NONCE, at: now, cards: true }))).toEqual({
      nonce: NONCE,
      at: now
    });
  });

  it("still reads an account's request as kept before", () => {
    expect(parseLegacyHandoffPending(JSON.stringify({ nonce: NONCE, at: now }), now)).toEqual({
      nonce: NONCE,
      at: now
    });
  });

  it("is nothing of another purpose, or without a valid key", () => {
    const parse = (fields: Record<string, unknown>) =>
      parseLegacyHandoffPending(JSON.stringify({ nonce: NONCE, at: now, ...fields }), now);
    expect(parse({ purpose: "account" })).toBeNull();
    expect(parse({ purpose: "wallet" })).toBeNull();
    expect(parse({ purpose: "wallet", key: wallet.publicKey })).toBeNull();
    expect(parse({ purpose: "wallet", key: bytesToBase64Url(new Uint8Array(32)) })).toBeNull();
    expect(
      parse({ purpose: "wallet", key: bytesToBase64Url(new Uint8Array(32).fill(255)) })
    ).toBeNull();
  });
});

describe("the v2 wallet's hand-off in the browser", () => {
  const session = new Map<string, string>();
  const left: string[] = [];
  const replaced: string[] = [];
  const page = { href: "" };
  /** What the v2 web app's image does when loaded: `load`, `error`, or nothing. */
  const relay = { answer: "load" as "load" | "error" | "none", loaded: [] as string[] };
  const media = { standalone: false };
  let web: typeof WebStore;
  const saved: Record<string, PropertyDescriptor | undefined> = {};

  /** Opens the page at `url`, as a new load of the web app (its modules anew), and captures. */
  function open(url: string) {
    page.href = url;
    jest.isolateModules(() => {
      web = jest.requireActual<typeof WebStore>("@/lib/legacy-v2/store.web");
    });
    web.captureLegacyHandoff();
  }

  /**
   * "A merchant account" (or "Both", `cards`) of the migration's choice pressed: the URL the
   * browser is sent to.
   */
  async function ask(
    request?: Parameters<typeof web.askLegacyWallet>[0]
  ): Promise<{ publicKey: Uint8Array; nonce: string }> {
    await expect(web.askLegacyWallet(request)).resolves.toBe(true);
    const url = new URL(left.at(-1) ?? "");
    expect(`${url.origin}${url.pathname}`).toBe(
      `${LEGACY_V2_WEB_ORIGINS.app}${LEGACY_V2_HANDOFF_PATH}`
    );
    const publicKey = bytes(url.searchParams.get("k") ?? "");
    const nonce = url.hash.slice("#n=".length);
    expect(publicKey).toHaveLength(65);
    expect(nonce).toMatch(/^[A-Za-z0-9_-]{22}$/);
    return { publicKey, nonce };
  }

  const storage = (map: Map<string, string>) => ({
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, String(value)),
    removeItem: (key: string) => void map.delete(key)
  });

  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 0;
    set src(url: string) {
      relay.loaded.push(url);
      if (relay.answer === "none") return;
      setTimeout(() => {
        if (relay.answer === "load") {
          this.naturalWidth = 1;
          this.onload?.();
        } else this.onerror?.();
      }, 0);
    }
  }

  beforeAll(() => {
    for (const name of ["localStorage", "sessionStorage", "location", "history", "Image"]) {
      saved[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    }
    saved.matchMedia = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
    const define = (name: string, value: unknown) =>
      Object.defineProperty(globalThis, name, { configurable: true, get: () => value });
    define("localStorage", storage(new Map()));
    define("sessionStorage", storage(session));
    define("Image", FakeImage);
    define("matchMedia", (query: string) => ({
      matches: query === "(display-mode: standalone)" && media.standalone
    }));
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      get: () => {
        const url = new URL(page.href);
        return {
          hash: url.hash,
          pathname: url.pathname,
          search: url.search,
          replace: (to: string) => void left.push(to)
        };
      }
    });
    define("history", {
      state: null,
      replaceState: (_state: unknown, _title: string, url: string) => {
        replaced.push(url);
        page.href = new URL(url, page.href).href;
      }
    });
  });

  afterAll(() => {
    for (const [name, descriptor] of Object.entries(saved)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as Record<string, unknown>)[name];
    }
  });

  beforeEach(() => {
    session.clear();
    left.length = 0;
    replaced.length = 0;
    relay.answer = "load";
    relay.loaded.length = 0;
    media.standalone = false;
    open("https://web.example/");
  });

  it("asks the v2 web app once its image loads, and takes the wallet back in memory only", async () => {
    const { publicKey, nonce } = await ask();
    expect(relay.loaded).toEqual([`${LEGACY_V2_WEB_ORIGINS.app}${LEGACY_V2_RELAY_PROBE_PATH}`]);
    // The tab keeps the request's secret key, which the URL never carries.
    const pending = JSON.parse(session.get("legacy-v2-handoff-request") ?? "{}");
    expect(pending).toMatchObject({ nonce, purpose: "wallet", key: expect.any(String) });
    expect(left[0]).not.toContain(pending.key);

    const sealed = await sealLikeTheV2App(wallet.stored, publicKey, nonce);
    open(`https://web.example/${legacyHandoffFragment({ v: 2, nonce, wallet: sealed })}`);
    expect(page.href).toBe("https://web.example/");
    expect(web.legacyWebWallet()).toBe(wallet.stored);
    // Spent: its key forgotten with it.
    expect(session.size).toBe(0);
    // The welcome screen leads to the migration, once.
    expect(web.takeLegacyMigrationRequest()).toEqual({ cards: false });
    expect(web.takeLegacyMigrationRequest()).toBeNull();
    // Nothing of an owner's hand-off: the password reads the v2 account.
    await expect(web.readLegacyState()).resolves.toBeNull();

    web.forgetLegacyWebWallet();
    expect(web.legacyWebWallet()).toBeNull();
  });

  it('goes on with the cards its owner holds ("Both"), once, the wallet taken back as well', async () => {
    const { publicKey, nonce } = await ask({ cards: true });
    expect(JSON.parse(session.get("legacy-v2-handoff-request") ?? "{}")).toMatchObject({
      nonce,
      purpose: "wallet",
      cards: true
    });
    const sealed = await sealLikeTheV2App(wallet.stored, publicKey, nonce);
    open(`https://web.example/${legacyHandoffFragment({ v: 2, nonce, wallet: sealed })}`);
    expect(web.legacyWebWallet()).toBe(wallet.stored);
    expect(web.takeLegacyMigrationRequest()).toEqual({ cards: true });
    expect(web.takeLegacyMigrationRequest()).toBeNull();
  });

  it("keeps the cards its owner holds through a load without an answer", async () => {
    await ask({ cards: true });
    open("https://web.example/");
    expect(web.takeLegacyMigrationRequest()).toEqual({ cards: true });
  });

  it("forgets it at a reload", async () => {
    const { publicKey, nonce } = await ask();
    const sealed = await sealLikeTheV2App(wallet.stored, publicKey, nonce);
    open(`https://web.example/${legacyHandoffFragment({ v: 2, nonce, wallet: sealed })}`);
    expect(web.legacyWebWallet()).toBe(wallet.stored);
    open(page.href);
    expect(web.legacyWebWallet()).toBeNull();
    expect(web.takeLegacyMigrationRequest()).toBeNull();
  });

  it("goes on without a wallet when the browser keeps none", async () => {
    const { nonce } = await ask();
    open(`https://web.example/${legacyHandoffFragment({ v: 2, nonce, wallet: null })}`);
    expect(web.legacyWebWallet()).toBeNull();
    expect(web.takeLegacyMigrationRequest()).toEqual({ cards: false });
    expect(session.size).toBe(0);
  });

  it("takes a load without an answer as none: one tap, one round trip", async () => {
    await ask();
    open("https://web.example/");
    expect(replaced).toEqual([]);
    expect(web.legacyWebWallet()).toBeNull();
    expect(web.takeLegacyMigrationRequest()).toEqual({ cards: false });
    expect(session.size).toBe(0);
    open("https://web.example/");
    expect(web.takeLegacyMigrationRequest()).toBeNull();
  });

  it("goes on without a wallet whose seal does not open", async () => {
    const { publicKey, nonce } = await ask();
    const sealed = await sealLikeTheV2App(wallet.stored, publicKey, nonce);
    const ct = bytes(sealed.ct);
    ct[3] ^= 1;
    const altered = { ...sealed, ct: bytesToBase64Url(ct) };
    open(`https://web.example/${legacyHandoffFragment({ v: 2, nonce, wallet: altered })}`);
    expect(web.legacyWebWallet()).toBeNull();
    expect(web.takeLegacyMigrationRequest()).toEqual({ cards: false });
  });

  it("refuses an answer of another nonce, and keeps waiting for its own", async () => {
    const { publicKey, nonce } = await ask();
    const sealed = await sealLikeTheV2App(wallet.stored, publicKey, nonce);
    open(`https://web.example/${legacyHandoffFragment({ v: 2, nonce: NONCE, wallet: sealed })}`);
    expect(page.href).toBe("https://web.example/");
    expect(web.legacyWebWallet()).toBeNull();
    expect(web.takeLegacyMigrationRequest()).toBeNull();
    expect(session.size).toBe(1);
    open(`https://web.example/${legacyHandoffFragment({ v: 2, nonce, wallet: sealed })}`);
    expect(web.legacyWebWallet()).toBe(wallet.stored);
  });

  it("refuses an account's answer to a wallet's request, and a wallet's to an account's", async () => {
    const { nonce } = await ask();
    open(`https://web.example/${legacyHandoffFragment({ v: 1, nonce, role: "owner" })}`);
    await expect(web.readLegacyState()).resolves.toBeNull();
    expect(web.takeLegacyMigrationRequest()).toBeNull();

    session.clear();
    open(`https://web.example/${vectors.requests.app}`);
    const fetchUrl = left.at(-1) ?? "";
    const accountNonce = fetchUrl.slice(fetchUrl.indexOf("#n=") + 3);
    open(
      `https://web.example/${legacyHandoffFragment({ v: 2, nonce: accountNonce, wallet: null })}`
    );
    expect(web.takeLegacyMigrationRequest()).toBeNull();
    expect(session.size).toBe(1);
  });

  it.each([
    ["the v2 web app has no such page (its index.html is no image)", "error"],
    ["the v2 web app does not answer in time", "none"]
  ] as const)("starts the migration at once when %s", async (_name, answer) => {
    jest.useFakeTimers();
    try {
      relay.answer = answer;
      const asked = web.askLegacyWallet();
      await jest.advanceTimersByTimeAsync(3_000);
      await expect(asked).resolves.toBe(false);
      expect(left).toEqual([]);
      expect(session.size).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it("starts the migration at once in the installed web app, without asking", async () => {
    media.standalone = true;
    await expect(web.askLegacyWallet()).resolves.toBe(false);
    expect(relay.loaded).toEqual([]);
    expect(left).toEqual([]);
  });

  it("starts the migration at once without the tab's storage", async () => {
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      get: () => {
        throw new Error("blocked");
      }
    });
    try {
      await expect(web.askLegacyWallet()).resolves.toBe(false);
      expect(left).toEqual([]);
    } finally {
      Object.defineProperty(globalThis, "sessionStorage", {
        configurable: true,
        get: () => storage(session)
      });
    }
  });

  it("refuses a wallet past its half hour", async () => {
    const pair = newLegacyWalletHandoffKey((length) => new Uint8Array(length).fill(3));
    session.set(
      "legacy-v2-handoff-request",
      legacyHandoffPendingText({
        nonce: NONCE,
        at: Date.now() - TTL - 1000,
        walletKey: pair.secretKey
      })
    );
    const sealed = await sealLikeTheV2App(wallet.stored, pair.publicKey, NONCE);
    open(`https://web.example/${legacyHandoffFragment({ v: 2, nonce: NONCE, wallet: sealed })}`);
    expect(web.legacyWebWallet()).toBeNull();
    expect(web.takeLegacyMigrationRequest()).toBeNull();
  });
});
