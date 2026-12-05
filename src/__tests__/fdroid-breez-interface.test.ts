// scripts/fdroid-breez-interface.js: the F-Droid build's Breez library, made from its sources, must
// give the npm package's generated bindings the interface they check at start. Read here from
// ELF files written by the test, 32 and 64 bits.
type Symbol = { size: number; bytes: Uint8Array | null };
const script = jest.requireActual<{
  exportedSymbols(bytes: Uint8Array): Map<string, Symbol>;
  breezInterface(symbols: Map<string, Symbol>): string[];
}>("../../scripts/fdroid-breez-interface.js");
const { Buffer } = jest.requireActual<{
  Buffer: {
    alloc(size: number): Uint8Array & {
      writeUInt8(value: number, offset: number): number;
      writeUInt16LE(value: number, offset: number): number;
      writeUInt32LE(value: number, offset: number): number;
      writeUInt32BE(value: number, offset: number): number;
      writeBigUInt64LE(value: bigint, offset: number): number;
      set(bytes: ArrayLike<number>, offset: number): void;
    };
  };
}>("buffer");

type Spec = {
  name: string;
  /** Global without one. */
  binding?: "local" | "weak";
  /** 2: function, 1: object. */
  type: number;
  /** Offset in the data section, or undefined for an undefined symbol. */
  at?: number;
  size: number;
};

const DATA_ADDRESS = 0x1000;

/**
 * A minimal shared library: an ELF file with the sections a dynamic symbol table needs (`.dynstr`,
 * `.dynsym`), one data section at DATA_ADDRESS holding `data`, and an empty NOBITS section.
 */
function elf(bits: 32 | 64, machine: number, data: number[], specs: Spec[]): Uint8Array {
  const is64 = bits === 64;
  const strings = [0];
  const nameOffsets = specs.map((spec) => {
    const offset = strings.length;
    for (const char of spec.name) strings.push(char.charCodeAt(0));
    strings.push(0);
    return offset;
  });
  const symSize = is64 ? 24 : 16;
  const symbols = Buffer.alloc(symSize * (specs.length + 1));
  specs.forEach((spec, index) => {
    const at = symSize * (index + 1);
    // ELF's bindings: 0 local, 1 global, 2 weak.
    const binding = spec.binding === "local" ? 0 : spec.binding === "weak" ? 2 : 1;
    const info = (binding << 4) | spec.type;
    const shndx = spec.at === undefined ? 0 : 3;
    const value = spec.at === undefined ? 0 : DATA_ADDRESS + spec.at;
    symbols.writeUInt32LE(nameOffsets[index], at);
    if (is64) {
      symbols.writeUInt8(info, at + 4);
      symbols.writeUInt16LE(shndx, at + 6);
      symbols.writeBigUInt64LE(BigInt(value), at + 8);
      symbols.writeBigUInt64LE(BigInt(spec.size), at + 16);
    } else {
      symbols.writeUInt32LE(value, at + 4);
      symbols.writeUInt32LE(spec.size, at + 8);
      symbols.writeUInt8(info, at + 12);
      symbols.writeUInt16LE(shndx, at + 14);
    }
  });
  const headerSize = is64 ? 64 : 52;
  const sectionSize = is64 ? 64 : 40;
  const stringsAt = headerSize;
  const symbolsAt = stringsAt + strings.length;
  const dataAt = symbolsAt + symbols.length;
  const sectionsAt = dataAt + data.length;
  // Sections: null, .dynstr, .dynsym, data, NOBITS.
  const sections = [
    { type: 0, addr: 0, offset: 0, size: 0, link: 0, entsize: 0 },
    { type: 3, addr: 0, offset: stringsAt, size: strings.length, link: 0, entsize: 0 },
    { type: 11, addr: 0, offset: symbolsAt, size: symbols.length, link: 1, entsize: symSize },
    { type: 1, addr: DATA_ADDRESS, offset: dataAt, size: data.length, link: 0, entsize: 0 },
    { type: 8, addr: 0x9000, offset: dataAt, size: 64, link: 0, entsize: 0 }
  ];
  const file = Buffer.alloc(sectionsAt + sections.length * sectionSize);
  file.writeUInt32BE(0x7f454c46, 0);
  file.writeUInt8(is64 ? 2 : 1, 4);
  file.writeUInt8(1, 5);
  file.writeUInt16LE(machine, 18);
  if (is64) {
    file.writeBigUInt64LE(BigInt(sectionsAt), 0x28);
    file.writeUInt16LE(sectionSize, 0x3a);
    file.writeUInt16LE(sections.length, 0x3c);
  } else {
    file.writeUInt32LE(sectionsAt, 0x20);
    file.writeUInt16LE(sectionSize, 0x2e);
    file.writeUInt16LE(sections.length, 0x30);
  }
  file.set(strings, stringsAt);
  file.set(symbols, symbolsAt);
  file.set(data, dataAt);
  sections.forEach((section, index) => {
    const at = sectionsAt + index * sectionSize;
    file.writeUInt32LE(section.type, at + 4);
    if (is64) {
      file.writeBigUInt64LE(BigInt(section.addr), at + 16);
      file.writeBigUInt64LE(BigInt(section.offset), at + 24);
      file.writeBigUInt64LE(BigInt(section.size), at + 32);
      file.writeUInt32LE(section.link, at + 40);
      file.writeBigUInt64LE(BigInt(section.entsize), at + 56);
    } else {
      file.writeUInt32LE(section.addr, at + 12);
      file.writeUInt32LE(section.offset, at + 16);
      file.writeUInt32LE(section.size, at + 20);
      file.writeUInt32LE(section.link, at + 24);
      file.writeUInt32LE(section.entsize, at + 36);
    }
  });
  return file;
}

/** A library's uniffi exports, `metadata` and `checksum` its bytes. */
function library(bits: 32 | 64, metadata: number[], checksum: number[], machine = 62) {
  const data = [...metadata, ...checksum, 0xaa, 0xbb];
  return elf(bits, machine, data, [
    { name: "UNIFFI_META_BREEZ_SDK_SPARK_FUNC_CONNECT", type: 1, at: 0, size: metadata.length },
    {
      name: "uniffi_breez_sdk_spark_checksum_func_connect",
      type: 2,
      // A Thumb function's address has its lowest bit set.
      at: metadata.length + (machine === 40 ? 1 : 0),
      size: checksum.length
    },
    { name: "ffi_breez_sdk_spark_rust_future_poll_u8", type: 2, at: data.length - 2, size: 2 },
    { name: "ffi_breez_sdk_spark_weak", binding: "weak", type: 2, at: data.length - 2, size: 2 },
    { name: "local_helper", binding: "local", type: 2, at: data.length - 2, size: 2 },
    { name: "malloc", type: 2, size: 0 }
  ]);
}

const META = [1, 2, 3, 4, 5, 6];
const CHECKSUM = [0x66, 0xb8, 0x39, 0x30, 0xc3];

describe("the Breez library's interface", () => {
  it.each([32, 64] as const)(
    "reads the exports of a %i-bit library, defined and global",
    (bits) => {
      const symbols = script.exportedSymbols(library(bits, META, CHECKSUM));
      expect([...symbols.keys()].sort()).toEqual([
        "UNIFFI_META_BREEZ_SDK_SPARK_FUNC_CONNECT",
        "ffi_breez_sdk_spark_rust_future_poll_u8",
        "ffi_breez_sdk_spark_weak",
        "uniffi_breez_sdk_spark_checksum_func_connect"
      ]);
      expect([...symbols.get("UNIFFI_META_BREEZ_SDK_SPARK_FUNC_CONNECT")!.bytes!]).toEqual(META);
      expect([...symbols.get("uniffi_breez_sdk_spark_checksum_func_connect")!.bytes!]).toEqual(
        CHECKSUM
      );
    }
  );

  it("reads a Thumb function's code at its address without the Thumb bit", () => {
    const symbols = script.exportedSymbols(library(32, META, CHECKSUM, 40));
    expect([...symbols.get("uniffi_breez_sdk_spark_checksum_func_connect")!.bytes!]).toEqual(
      CHECKSUM
    );
  });

  it("is the same for the same exports, metadata and checksums, whatever else differs", () => {
    const of = (bits: 32 | 64, metadata: number[], checksum: number[]) =>
      script.breezInterface(script.exportedSymbols(library(bits, metadata, checksum)));
    expect(of(64, META, CHECKSUM)).toEqual(of(64, META, CHECKSUM));
    expect(of(64, META, CHECKSUM)).toContain("ffi_breez_sdk_spark_rust_future_poll_u8");
    expect(of(64, [...META.slice(0, -1), 9], CHECKSUM)).not.toEqual(of(64, META, CHECKSUM));
    expect(of(64, META, [0x66, 0xb8, 0x3a, 0x30, 0xc3])).not.toEqual(of(64, META, CHECKSUM));
  });

  it("refuses what is not a little-endian ELF file", () => {
    expect(() => script.exportedSymbols(new Uint8Array(64))).toThrow(/Not an ELF file/);
    const bigEndian = library(64, META, CHECKSUM);
    bigEndian[5] = 2;
    expect(() => script.exportedSymbols(bigEndian)).toThrow(/little-endian/);
  });
});
