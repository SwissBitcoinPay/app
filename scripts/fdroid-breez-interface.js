// The interface the Breez SDK's native library gives the app's generated bindings (uniffi, in
// @breeztech/breez-sdk-spark-react-native): the symbols it exports, the uniffi metadata it embeds
// (`UNIFFI_META_*`, which uniffi derives the API's checksums from) and the code of its checksum
// functions, which the bindings call and compare with their own at start. The F-Droid build makes
// the library from its sources (scripts/fdroid-build-breez.sh): its bytes may differ from the npm
// package's (another protoc, other paths), its interface must not.
//
//   node scripts/fdroid-breez-interface.js <library.so> <other library.so>
//
// Prints each library's interface and fails unless both are the same. Reads ELF files (32 or 64
// bits, little-endian), with Node.js only: no package.
const { Buffer } = require("node:buffer");
const crypto = require("node:crypto");
const fs = require("node:fs");

const SHT_NOBITS = 8;
const SHT_DYNSYM = 11;
const EM_ARM = 40;

/** The exported symbols of the ELF file `file` (bytes), each with the bytes it points to. */
function exportedSymbols(file) {
  const bytes = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  if (bytes.length < 64) throw new Error("Not an ELF file.");
  if (bytes.readUInt32BE(0) !== 0x7f454c46) throw new Error("Not an ELF file.");
  const is64 = bytes[4] === 2;
  if (bytes[5] !== 1) throw new Error("Not a little-endian ELF file.");
  const word = (offset) =>
    is64 ? Number(bytes.readBigUInt64LE(offset)) : bytes.readUInt32LE(offset);
  const machine = bytes.readUInt16LE(18);
  const shoff = word(is64 ? 0x28 : 0x20);
  const shentsize = bytes.readUInt16LE(is64 ? 0x3a : 0x2e);
  const shnum = bytes.readUInt16LE(is64 ? 0x3c : 0x30);
  const sections = [];
  for (let i = 0; i < shnum; i++) {
    const at = shoff + i * shentsize;
    sections.push(
      is64
        ? {
            type: bytes.readUInt32LE(at + 4),
            addr: word(at + 16),
            offset: word(at + 24),
            size: word(at + 32),
            link: bytes.readUInt32LE(at + 40),
            entsize: word(at + 56)
          }
        : {
            type: bytes.readUInt32LE(at + 4),
            addr: bytes.readUInt32LE(at + 12),
            offset: bytes.readUInt32LE(at + 16),
            size: bytes.readUInt32LE(at + 20),
            link: bytes.readUInt32LE(at + 24),
            entsize: bytes.readUInt32LE(at + 36)
          }
    );
  }
  const dynsym = sections.find((section) => section.type === SHT_DYNSYM);
  if (!dynsym) throw new Error("The file has no dynamic symbols.");
  const strings = sections[dynsym.link];
  const nameAt = (offset) => {
    const start = strings.offset + offset;
    return bytes.toString("latin1", start, bytes.indexOf(0, start));
  };
  /** The bytes at a virtual address, in the section that holds them. */
  const bytesAt = (address, size) => {
    const section = sections.find(
      (candidate) =>
        candidate.type !== SHT_NOBITS &&
        candidate.addr <= address &&
        address + size <= candidate.addr + candidate.size
    );
    if (!section) return null;
    const start = section.offset + (address - section.addr);
    return bytes.subarray(start, start + size);
  };
  const symbols = new Map();
  for (
    let at = dynsym.offset;
    at + dynsym.entsize <= dynsym.offset + dynsym.size;
    at += dynsym.entsize
  ) {
    const name = nameAt(bytes.readUInt32LE(at));
    const info = is64 ? bytes[at + 4] : bytes[at + 12];
    const shndx = bytes.readUInt16LE(is64 ? at + 6 : at + 14);
    let value = is64 ? word(at + 8) : bytes.readUInt32LE(at + 4);
    const size = is64 ? word(at + 16) : bytes.readUInt32LE(at + 8);
    const binding = info >> 4;
    // Defined (not SHN_UNDEF) and global or weak: what the library exports.
    if (name === "" || shndx === 0 || (binding !== 1 && binding !== 2)) continue;
    // A Thumb function's address has its lowest bit set.
    if (machine === EM_ARM && (info & 0xf) === 2) value &= ~1;
    symbols.set(name, { size, bytes: bytesAt(value, size) });
  }
  return symbols;
}

/**
 * The interface of a library (`exportedSymbols`): every exported name, and the SHA-256 of the
 * uniffi metadata and of each checksum function's code.
 */
function breezInterface(symbols) {
  const lines = [];
  for (const name of [...symbols.keys()].sort()) {
    const { bytes } = symbols.get(name);
    if (/^UNIFFI_META_|_checksum_/.test(name)) {
      if (!bytes) throw new Error(`${name}: its bytes are not in the file.`);
      lines.push(`${name} ${crypto.createHash("sha256").update(bytes).digest("hex")}`);
    } else {
      lines.push(name);
    }
  }
  return lines;
}

if (require.main === module) {
  try {
    const files = process.argv.slice(2);
    if (files.length !== 2) {
      throw new Error(
        "Usage: node scripts/fdroid-breez-interface.js <library.so> <other library.so>"
      );
    }
    const [first, second] = files.map((file) =>
      breezInterface(exportedSymbols(fs.readFileSync(file)))
    );
    const checksums = first.filter((line) => /_checksum_/.test(line)).length;
    const metadata = first.filter((line) => line.startsWith("UNIFFI_META_")).length;
    if (checksums === 0 || metadata === 0) {
      throw new Error("The first library has no uniffi checksum function or metadata.");
    }
    const onlyFirst = first.filter((line) => !second.includes(line));
    const onlySecond = second.filter((line) => !first.includes(line));
    if (onlyFirst.length > 0 || onlySecond.length > 0) {
      for (const line of onlyFirst) console.error(`< ${line}`);
      for (const line of onlySecond) console.error(`> ${line}`);
      throw new Error("The two libraries do not have the same interface.");
    }
    const digest = crypto.createHash("sha256").update(first.join("\n")).digest("hex");
    console.log(
      `Same interface: ${first.length} exported symbols, ${checksums} uniffi checksums, ` +
        `${metadata} uniffi metadata (${digest}).`
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

module.exports = { breezInterface, exportedSymbols };
