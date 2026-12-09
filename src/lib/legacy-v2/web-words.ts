import { gcm } from "@noble/ciphers/aes.js";
import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";

import { base64ToBytes } from "@/lib/base64";

import { parseLegacyWords } from "./data";

/*
 * The words of the wallet the v2 web app created, as its browser kept them
 * (`localStorage["settings.wallet.mnemonicWords"]`, handed over by store.web.ts): encrypted by the
 * v2 account's password at their creation (SwissBitcoinPay/app, `src/utils/AsyncStorage/
 * AsyncStorage.ts`, never encrypted again when the password changed): standard base64 of salt (16
 * bytes) ‖ IV (12) ‖ AES-256-GCM ciphertext and tag, the key PBKDF2-HMAC-SHA256 of the password's
 * UTF-8, 100 000 rounds. A value the v2 app kept without a password is the words themselves.
 *
 * IRREVERSIBLE: the v2 app's format, as it wrote it.
 */

const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const PBKDF2_ROUNDS = 100_000;

/** What opening the v2 web app's value gave. */
export type LegacyWebWordsRead =
  /** The 12 words, their checksum verified. */
  | { status: "words"; words: string[] }
  /** The password does not open it (another password than the one it was encrypted with). */
  | { status: "refused" }
  /** No words the v2 app wrote: out of shape, or not 12 BIP-39 words once opened. */
  | { status: "unreadable" };

/** 12 words as the v2 app wrote them: separated by spaces, or by commas. */
function wordsOf(text: string): string[] | null {
  return parseLegacyWords(text.replace(/,/g, " ").toLowerCase());
}

/**
 * The words of the v2 web app's `stored` value, opened with `password` (see above). Never rejects;
 * the key derived and the text opened are wiped before it returns. The words returned are the
 * caller's to forget (emptied once used).
 */
export async function openLegacyWebWords(
  stored: string,
  password: string
): Promise<LegacyWebWordsRead> {
  const plain = wordsOf(stored);
  if (plain) return { status: "words", words: plain };
  const bytes = base64ToBytes(stored.trim());
  if (!bytes || bytes.length <= SALT_BYTES + IV_BYTES + TAG_BYTES) return { status: "unreadable" };
  const secret = new TextEncoder().encode(password);
  const key = await pbkdf2Async(sha256, secret, bytes.subarray(0, SALT_BYTES), {
    c: PBKDF2_ROUNDS,
    dkLen: 32
  });
  secret.fill(0);
  let opened: Uint8Array;
  try {
    opened = gcm(key, bytes.subarray(SALT_BYTES, SALT_BYTES + IV_BYTES)).decrypt(
      bytes.subarray(SALT_BYTES + IV_BYTES)
    );
  } catch {
    // GCM's tag: another password, or an altered value, which no password opens either.
    return { status: "refused" };
  } finally {
    key.fill(0);
  }
  try {
    const words = wordsOf(new TextDecoder("utf-8", { fatal: true }).decode(opened));
    return words ? { status: "words", words } : { status: "unreadable" };
  } catch {
    return { status: "unreadable" };
  } finally {
    opened.fill(0);
  }
}
