import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

import { DEFAULT_RELAYS } from "@/config/relays";
import { sealRecord } from "@/lib/nostr/record";
import {
  cardAnnouncementAddress,
  cardAnnouncementEvent,
  cardReturnHash,
  isCardAnnouncement,
  newCardReturn,
  publishCardAnnouncement,
  readCardAnnouncements,
  watchCardAnnouncements
} from "@/lib/payment-link/card-announcement";
import { deriveSaleKeys } from "@/lib/registry/registry";

import type * as RelaysFake from "../../jest/nostr-relays";
import { afterMajorityOf } from "../../jest/relay-lists";

/*
 * The payer's return from Stripe's page (src/lib/payment-link/card-announcement.ts). Its
 * derivations are locked here: changing them loses the announcements of the links already shared.
 */

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

const SALE_KEY = hexToBytes("ab".repeat(32));
const OTHER_KEY = hexToBytes("cd".repeat(32));
/** 16 bytes 07. */
const SECRET = "BwcHBwcHBwcHBwcHBwcHBw";
const BACK = "6ixcb1TKMmEIe8QmHPXkjQ";
const LINK = { key: SALE_KEY, back: BACK };
const AT = 1_793_000_000;

/** What the announcement holds, sealed by whoever holds the sale's key. */
function sealed(value: unknown, changes: { type?: string; signer?: Uint8Array } = {}) {
  return sealRecord({
    type: changes.type ?? "payment-link-card",
    value,
    signer: changes.signer ?? deriveSaleKeys(SALE_KEY).nostr.secretKey,
    encryptionKey: hexToBytes("16832500c8399353ea68a7e179261675d20bf70bcabc2c2f508934d32a6abe1c"),
    address: cardAnnouncementAddress(SALE_KEY),
    createdAt: AT
  });
}

beforeEach(() => relays.resetRelays());

describe("the announcement of a card payment", () => {
  it("keeps its derivations", () => {
    // Locked: never change the prefix, the salt nor the infos once released.
    expect(cardReturnHash(SECRET)).toBe(BACK);
    expect(cardAnnouncementAddress(SALE_KEY)).toBe(
      "2e16d454af806292d5be66f08c1df9cb5fbf993f687fc2e99698385be3811cd0"
    );
    const event = cardAnnouncementEvent(SALE_KEY, SECRET, AT);
    expect(event.pubkey).toBe(deriveSaleKeys(SALE_KEY).nostr.publicKey);
    expect(event.tags).toEqual([["d", cardAnnouncementAddress(SALE_KEY)]]);
    expect(event.content).not.toContain(SECRET);
    // Sealed as the vector's encryption key opens it.
    expect(isCardAnnouncement(sealed({ version: 1, secret: SECRET }), LINK)).toBe(true);
    expect(isCardAnnouncement(event, LINK)).toBe(true);
  });

  it("makes another secret for each link, which its hash does not tell", () => {
    const first = newCardReturn();
    expect(first.back).toBe(cardReturnHash(first.secret));
    expect(first.back).not.toBe(first.secret);
    expect(newCardReturn().secret).not.toBe(first.secret);
  });

  it("takes nothing but a secret in its form", () => {
    for (const secret of ["", "abc", `${SECRET}Bw`, "not base64!", bytesToHex(SALE_KEY)]) {
      expect(cardReturnHash(secret)).toBeNull();
    }
  });

  it("is only the link's own, with the secret Stripe alone was given", () => {
    const value = { version: 1, secret: SECRET };
    // Whoever holds the link can write there: not without the secret.
    expect(isCardAnnouncement(sealed({ ...value, secret: newCardReturn().secret }), LINK)).toBe(
      false
    );
    expect(isCardAnnouncement(sealed({ ...value, secret: BACK }), LINK)).toBe(false);
    expect(isCardAnnouncement(sealed({ version: 2, secret: SECRET }), LINK)).toBe(false);
    expect(isCardAnnouncement(sealed({ version: 1 }), LINK)).toBe(false);
    expect(isCardAnnouncement(sealed(null), LINK)).toBe(false);
    expect(isCardAnnouncement(sealed(value, { type: "payment-link" }), LINK)).toBe(false);
    expect(isCardAnnouncement(sealed(value, { signer: OTHER_KEY }), LINK)).toBe(false);
    expect(isCardAnnouncement(sealed(value), { key: OTHER_KEY, back: BACK })).toBe(false);
    expect(isCardAnnouncement({ ...sealed(value), content: "x" }, LINK)).toBe(false);
  });

  it("is read from the relays, for the links announced alone", async () => {
    const other = { key: OTHER_KEY, back: newCardReturn().back };
    expect(await readCardAnnouncements([LINK, other], DEFAULT_RELAYS)).toEqual(new Set());
    await publishCardAnnouncement(SALE_KEY, SECRET, DEFAULT_RELAYS);
    // Announced for the other sale with a secret that is not its own.
    await publishCardAnnouncement(OTHER_KEY, SECRET, DEFAULT_RELAYS);
    expect(await readCardAnnouncements([LINK, other], DEFAULT_RELAYS)).toEqual(new Set([LINK]));
    for (const relay of DEFAULT_RELAYS) relays.unreachable.add(relay);
    expect(await readCardAnnouncements([LINK], DEFAULT_RELAYS)).toEqual(new Set());
  });

  it("is said published once a majority of the relays took it", async () => {
    for (const relay of afterMajorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    await publishCardAnnouncement(SALE_KEY, SECRET, DEFAULT_RELAYS);
    for (const relay of DEFAULT_RELAYS) relays.unreachable.add(relay);
    await expect(publishCardAnnouncement(SALE_KEY, SECRET, DEFAULT_RELAYS)).rejects.toThrow();
  });

  it("comes to those who follow the link as a relay takes it, until they stop", async () => {
    const seen = jest.fn();
    const stop = watchCardAnnouncements([LINK], DEFAULT_RELAYS, seen);
    await publishCardAnnouncement(SALE_KEY, SECRET, DEFAULT_RELAYS);
    expect(seen).toHaveBeenCalledWith(LINK);
    stop();
    expect(relays.watches.size).toBe(0);
  });
});
