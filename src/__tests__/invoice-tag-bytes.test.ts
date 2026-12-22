import { bytesToHex } from "@noble/hashes/utils.js";

import { capabilityContainer, invoiceTag, ndefFile, uriMessage } from "@/lib/nfc/invoice-tag";
import { decodeUriPayload } from "@/lib/nfc/ndef";

/** The URI a reader finds in a message of one record whose header is `header` bytes long. */
const read = (message: Uint8Array, header: number) => decodeUriPayload([...message.slice(header)]);

describe("the invoice's tag", () => {
  it("writes a short URI as one short record", () => {
    // D1: one record, short, well-known; type "U" (55), 13 bytes, no prefix (00).
    expect(bytesToHex(uriMessage("lightning:ab"))).toBe("d1010d55006c696768746e696e673a6162");
    expect(read(uriMessage("lightning:ab"), 4)).toBe("lightning:ab");
  });

  it("writes a payload over 255 bytes with its length on 4", () => {
    const longest = `lightning:${"a".repeat(244)}`;
    expect(bytesToHex(uriMessage(longest).slice(0, 5))).toBe("d101ff5500");
    const uri = `${longest}b`;
    const message = uriMessage(uri);
    expect(bytesToHex(message.slice(0, 8))).toBe("c101000001005500");
    expect(message).toHaveLength(7 + 256);
    expect(read(message, 7)).toBe(uri);
  });

  it.each([
    ["nothing", ""],
    ["a space", "lightning:a b"],
    ["a letter out of ASCII", "lightning:é"],
    ["a control character", "lightning:\n"]
  ])("refuses %s", (_, uri) => {
    expect(() => uriMessage(uri)).toThrow("Not a URI in printable ASCII");
  });

  it("refuses a URI a reader's offsets cannot reach the end of", () => {
    const most = 0x7ffd - 8;
    expect(ndefFile(uriMessage("a".repeat(most)))).toHaveLength(0x7fff);
    expect(() => uriMessage("a".repeat(most + 1))).toThrow("URI too long for a tag");
  });

  it("tells the NDEF file and its size, read by anyone and written by no one", () => {
    expect(bytesToHex(capabilityContainer(0x0123))).toBe("000f20003b00340406e104012300ff");
    const { cc, ndef } = invoiceTag("lightning:ab");
    expect(bytesToHex(ndef)).toBe("0011d1010d55006c696768746e696e673a6162");
    expect(cc).toEqual(capabilityContainer(19));
  });
});
