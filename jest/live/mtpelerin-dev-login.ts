/**
 * Mt Pelerin's dev/test environment for the live test (mtpelerin-sell.live.ts): its address, and
 * its login, the only one that works there (it sends no SMS): the device registered with an EVM
 * address (`identifier_type: "address"`), then authenticated with that address's EIP-191
 * `personal_sign` of the device id (as UTF-8 text), base64. The app never connects to it: its
 * login is production's, by SMS.
 */
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import { DEVICE_PLATFORM } from "@/config/mtpelerin";
import { bytesToBase64 } from "@/lib/base64";
import type { MtPelerinApi, MtpTransport } from "@/lib/mtpelerin/api";
import { readDevice } from "@/lib/mtpelerin/guards";
import { secureRandomBytes } from "@/lib/random";

/**
 * Mt Pelerin's dev/test sandbox. Shared and unprotected: what is sent there can be read by anyone
 * with access to it, so fictitious data only.
 */
export const MTPELERIN_DEV_URL = "https://api-dev.smex.tech";

/** EIP-55: the address's hex digits in capitals where its keccak hash's are 8 or more. */
function checksumAddress(hex40: string): string {
  const lower = hex40.toLowerCase();
  const hash = bytesToHex(keccak_256(utf8ToBytes(lower)));
  let out = "0x";
  for (let i = 0; i < lower.length; i++) {
    out += parseInt(hash[i]!, 16) >= 8 ? lower[i]!.toUpperCase() : lower[i]!;
  }
  return out;
}

/** The EVM address of the secp256k1 public key `publicKey` (compressed or not). */
function evmAddress(publicKey: Uint8Array): string {
  const point = secp256k1.Point.fromBytes(publicKey).toBytes(false);
  return checksumAddress(bytesToHex(keccak_256(point.subarray(1)).subarray(12)));
}

/** EIP-191 version 0x45 (`personal_sign`): the digest of `message`'s UTF-8 bytes. */
function personalMessageDigest(message: string): Uint8Array {
  const bytes = utf8ToBytes(message);
  const prefix = utf8ToBytes(`\x19Ethereum Signed Message:\n${bytes.length}`);
  return keccak_256(concatBytes(prefix, bytes));
}

/** `personal_sign`'s 65 bytes, `r ‖ s ‖ v` with `v` = 27 + the recovery bit. */
function personalSign(secretKey: Uint8Array, message: string): Uint8Array {
  const recovered = secp256k1.sign(personalMessageDigest(message), secretKey, {
    prehash: false,
    format: "recovered"
  });
  // noble's recovered format puts the recovery bit first.
  return concatBytes(recovered.subarray(1), Uint8Array.of(27 + recovered[0]!));
}

/**
 * Logs in to dev/test with a new key of this run's (never one that holds anything), so a new
 * profile: the session's refresh token.
 */
export async function devLogin(
  transport: MtpTransport,
  api: MtPelerinApi,
  version: string
): Promise<string> {
  const key = secureRandomBytes(32);
  const address = evmAddress(secp256k1.getPublicKey(key, true));
  const response = await transport({
    method: "POST",
    path: "/devices/add",
    body: {
      identifier_type: "address",
      address,
      deviceInfo: { platform: DEVICE_PLATFORM, version }
    }
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`POST /devices/add: ${response.status}`);
  }
  const device = readDevice(response.body);
  const tokens = await api.authenticate(device.id, bytesToBase64(personalSign(key, device.id)));
  return tokens.refreshToken;
}
