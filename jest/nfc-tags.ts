import type { FakeNdefRecord, FakeTag } from "./nfc-manager";

/*
 * Tags held to the point of sale's reading (src/lib/nfc/boltcard.ts) other than a FakeNtag424,
 * for jest/nfc-manager.ts (`holdCard`).
 *
 * FakeBankCard: a contactless bank card, as EMV Book B shows it: ISO-DEP without NDEF; it answers
 * the SELECT of the contactless payment directory (PPSE, "2PAY.SYS.DDF01") with its FCI, one
 * application (a Mastercard AID), and 9000, any other command with 6D00 (instruction not
 * supported: nothing else of it is read here). `{ payment: false }`: another ISO-DEP tag (a
 * transit card, an access badge), which answers any SELECT with 6A82 (file not found).
 *
 * FakeBoltCardTag: a BoltCard as Android finds it: NDEF and ISO-DEP, its NDEF message one URI
 * record (RTD URI, no prefix abbreviation) holding its LNURL.
 */

const UID = Uint8Array.of(0x08, 0x12, 0x34, 0x56);

function hexBytes(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/../g) ?? [], (byte) => parseInt(byte, 16));
}

/** "2PAY.SYS.DDF01" */
const PPSE = "325041592e5359532e4444463031";

export const SELECT_PPSE = hexBytes(`00a404000e${PPSE}00`);

/** The PPSE's FCI: its name (84), then one directory entry (61) of a Mastercard AID (4F). */
const PPSE_FCI = hexBytes(`6f23840e${PPSE}a511bf0c0e610c4f07a0000000041010870101`);

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

export class FakeBankCard implements FakeTag {
  readonly techs = ["IsoDep"];
  /** Every APDU received, in order. */
  readonly received: Uint8Array[] = [];
  private readonly payment: boolean;

  constructor({ payment = true }: { payment?: boolean } = {}) {
    this.payment = payment;
  }

  powerCycle(): void {}

  anticollisionUid(): Uint8Array {
    return UID.slice();
  }

  async transceive(apdu: Uint8Array): Promise<Uint8Array> {
    this.received.push(apdu.slice());
    const select = apdu[0] === 0x00 && apdu[1] === 0xa4;
    if (!select) return Uint8Array.of(0x6d, 0x00);
    if (this.payment && sameBytes(apdu, SELECT_PPSE)) {
      return Uint8Array.of(...PPSE_FCI, 0x90, 0x00);
    }
    return Uint8Array.of(0x6a, 0x82);
  }
}

/** An RTD URI record of `uri`, without prefix abbreviation (identifier code 0). */
function uriRecord(uri: string): FakeNdefRecord {
  return { tnf: 1, type: "U", payload: [0, ...Array.from(uri, (c) => c.charCodeAt(0))] };
}

export class FakeBoltCardTag implements FakeTag {
  readonly techs = ["Ndef", "IsoDep"];
  readonly ndefMessage: readonly FakeNdefRecord[];
  /** Every APDU received, in order: none for a reading of its NDEF message. */
  readonly received: Uint8Array[] = [];

  constructor(lnurl: string) {
    this.ndefMessage = [uriRecord(lnurl)];
  }

  powerCycle(): void {}

  anticollisionUid(): Uint8Array {
    return Uint8Array.of(0x04, 0x99, 0x6c, 0x6a, 0x92, 0x69, 0x80);
  }

  async transceive(apdu: Uint8Array): Promise<Uint8Array> {
    this.received.push(apdu.slice());
    return Uint8Array.of(0x6d, 0x00);
  }
}
