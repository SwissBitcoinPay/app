import { escposImage } from "@/lib/receipt/escpos";

/*
 * A receipt's image in ESC/POS (src/lib/receipt/escpos.ts): the bytes a Bluetooth or network
 * printer receives.
 */

const RESET = [0x1b, 0x40];
/** The paper fed past the cutter, then cut. */
const END = [0x1b, 0x4a, 96, 0x1d, 0x56, 1];

describe("escposImage", () => {
  it("prints an image in one band, its size in bytes across and dots down", () => {
    expect([...escposImage(Uint8Array.of(0x80, 0x01, 0xff, 0x00), 16)]).toEqual([
      ...RESET,
      ...[0x1d, 0x76, 0x30, 0, 2, 0, 2, 0],
      ...[0x80, 0x01, 0xff, 0x00],
      ...END
    ]);
  });

  it("cuts a long image into bands that lose nothing", () => {
    const rowBytes = 72;
    const bits = Uint8Array.from({ length: rowBytes * 300 }, (_, index) => index % 251);
    const bytes = escposImage(bits, rowBytes * 8);
    const heights: number[] = [];
    const image: number[] = [];
    let at = RESET.length;
    while (bytes[at] === 0x1d && bytes[at + 1] === 0x76) {
      expect([...bytes.subarray(at, at + 6)]).toEqual([0x1d, 0x76, 0x30, 0, rowBytes, 0]);
      const height = bytes[at + 6] + bytes[at + 7] * 256;
      heights.push(height);
      image.push(...bytes.subarray(at + 8, at + 8 + height * rowBytes));
      at += 8 + height * rowBytes;
    }
    expect(heights).toEqual([128, 128, 44]);
    expect(image).toEqual([...bits]);
    expect([...bytes.subarray(at)]).toEqual(END);
  });

  it("refuses what is no image of that width", () => {
    expect(() => escposImage(new Uint8Array(3), 16)).toThrow("Not an image");
    expect(() => escposImage(new Uint8Array(4), 12)).toThrow("Not an image");
    expect(() => escposImage(new Uint8Array(4), 0)).toThrow("Not an image");
  });
});
