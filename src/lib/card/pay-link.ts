import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

/*
 * A card's pay link (LUD-19 `payLink` in the relay's answer to a tap, sattleme/relay 1.1.0,
 * docs/card-relay.md): an LNURL-pay (LUD-06) the relay serves for the tapped card's channel, so
 * that whoever read the card can send it money (a refund). The relay serves the same metadata for
 * every link, and the phone makes the invoice from the card's own wallet with its hash: nothing in
 * the link nor in the invoice tells one card from another.
 */

/**
 * The LUD-06 metadata of every pay link, as the relay serves it (the exact string, 27 UTF-8
 * bytes): its SHA-256 is the description hash of the invoice the phone makes.
 *
 * DEFINITIVE: the relay's copy is the same string (sattleme/relay), and the card's history
 * recognizes what a pay link brought by this hash (card-movement.ts). Never change it.
 */
export const PAY_LINK_METADATA = '[["text/plain","BoltCard"]]';

/** SHA-256 of PAY_LINK_METADATA, lowercase hex (card-pay-link.test.ts holds its value). */
export const PAY_LINK_DESCRIPTION_HASH = bytesToHex(sha256(utf8ToBytes(PAY_LINK_METADATA)));

/** The relay's bounds of a pay link's amount, in whole sats (1 sat to 1 BTC, as a tap's). */
export const MIN_PAY_LINK_SATS = 1n;
export const MAX_PAY_LINK_SATS = 100_000_000n;

/** How long the invoice of a pay link stays payable (s). */
export const PAY_LINK_INVOICE_EXPIRY_SECS = 600;
