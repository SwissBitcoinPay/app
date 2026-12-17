// The values of an Android build that depend on the machine that builds it unless they are fixed
// (plugins/reproducible-build), read from an APK's files:
// - resources.arsc: the string resource react_native_dev_server_ip, which React Native's Gradle
//   plugin sets to the build machine's address unless the build fixes it, read by its name:
//   `localhost`, in every configuration that has it. Other strings of the table may look like
//   addresses (a library's version, 2.6.0.17): they are not the machine's;
// - assets/app.manifest: expo-updates' embedded manifest, its id in a UUID's form and its
//   commitTime 0, not a random id and the time of the build.
//
//   unzip -p <apk> resources.arsc > resources.arsc
//   unzip -p <apk> assets/app.manifest > app.manifest
//   node scripts/fdroid-apk-fixed-values.js resources.arsc app.manifest
//
// Prints what it read and fails if a value is not fixed. Node.js only: no package.
const { Buffer } = require("node:buffer");
const fs = require("node:fs");

/** React Native's resource of the dev server's host, and its fixed value (FIXED_DEV_SERVER_IP). */
const DEV_SERVER_IP_RESOURCE = "react_native_dev_server_ip";
const FIXED_DEV_SERVER_IP = "localhost";

/** The start of the embedded manifest once fixed. */
const FIXED_MANIFEST_START =
  /^\{"id":"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})","commitTime":0,"assets":\[/;

// A resource table's layout (Android's frameworks/base, libs/androidfw/ResourceTypes.h): chunks,
// each with a header (type, header size, size), little-endian.
const RES_STRING_POOL_TYPE = 0x0001;
const RES_TABLE_TYPE = 0x0002;
const RES_TABLE_PACKAGE_TYPE = 0x0200;
const RES_TABLE_TYPE_TYPE = 0x0201;
/** ResStringPool_header's flag: UTF-8 strings, not UTF-16. */
const UTF8_FLAG = 0x0100;
/** ResTable_type's flags: entries as (index, offset / 4) pairs, or offsets / 4 on 16 bits. */
const FLAG_SPARSE = 0x01;
const FLAG_OFFSET16 = 0x02;
/** ResTable_entry's flags: a bag (no single value), or a compact entry (type in the flags). */
const FLAG_COMPLEX = 0x0001;
const FLAG_COMPACT = 0x0008;
/** Res_value's type of a string: its data is an index in the table's string pool. */
const TYPE_STRING = 0x03;

/** The chunk at `offset` of `table`, checked to lie within it. */
function chunkAt(table, offset) {
  const type = table.readUInt16LE(offset);
  const headerSize = table.readUInt16LE(offset + 2);
  const size = table.readUInt32LE(offset + 4);
  if (headerSize < 8 || size < headerSize || offset + size > table.length) {
    throw new Error(`A chunk at ${offset} is out of the table.`);
  }
  return { type, headerSize, size };
}

/** The strings of the string pool at `offset`. */
function stringPool(table, offset) {
  const { type, headerSize } = chunkAt(table, offset);
  if (type !== RES_STRING_POOL_TYPE) throw new Error(`No string pool at ${offset}.`);
  const count = table.readUInt32LE(offset + 8);
  const utf8 = (table.readUInt32LE(offset + 16) & UTF8_FLAG) !== 0;
  const stringsStart = offset + table.readUInt32LE(offset + 20);
  const strings = [];
  for (let index = 0; index < count; index++) {
    let at = stringsStart + table.readUInt32LE(offset + headerSize + 4 * index);
    if (utf8) {
      // Its length in UTF-16 units, then in bytes, each on one byte, or two from 0x80.
      at += table[at] & 0x80 ? 2 : 1;
      const length = table[at] & 0x80 ? ((table[at] & 0x7f) << 8) | table[at + 1] : table[at];
      at += table[at] & 0x80 ? 2 : 1;
      strings.push(table.toString("utf8", at, at + length));
    } else {
      // Its length in UTF-16 units, on two bytes, or four from 0x8000.
      const short = table.readUInt16LE(at);
      const length = short & 0x8000 ? ((short & 0x7fff) << 16) | table.readUInt16LE(at + 2) : short;
      at += short & 0x8000 ? 4 : 2;
      strings.push(table.toString("utf16le", at, at + 2 * length));
    }
  }
  return strings;
}

/** The entries' offsets of the type chunk at `offset`, from its entries' start. */
function entryOffsets(table, offset, headerSize) {
  const flags = table[offset + 9];
  const count = table.readUInt32LE(offset + 12);
  const offsets = [];
  for (let index = 0; index < count; index++) {
    if (flags & FLAG_SPARSE) {
      offsets.push(4 * table.readUInt16LE(offset + headerSize + 4 * index + 2));
    } else if (flags & FLAG_OFFSET16) {
      const value = table.readUInt16LE(offset + headerSize + 2 * index);
      if (value !== 0xffff) offsets.push(4 * value);
    } else {
      const value = table.readUInt32LE(offset + headerSize + 4 * index);
      if (value !== 0xffffffff) offsets.push(value);
    }
  }
  return offsets;
}

/**
 * The values of the string resource `name` in a resource table (bytes), one per configuration
 * that has it: a string, or null when its value is not one. Throws on what is not a table.
 */
function stringResource(resources, name) {
  const table = Buffer.from(resources.buffer, resources.byteOffset, resources.byteLength);
  if (
    table.length < 12 ||
    table.readUInt16LE(0) !== RES_TABLE_TYPE ||
    table.readUInt16LE(2) !== 12
  ) {
    throw new Error("Not a resource table.");
  }
  const end = chunkAt(table, 0).size;
  let values = null;
  const found = [];
  for (let offset = 12; offset < end; offset += chunkAt(table, offset).size) {
    const { type, headerSize, size } = chunkAt(table, offset);
    if (type === RES_STRING_POOL_TYPE && values === null) values = stringPool(table, offset);
    if (type !== RES_TABLE_PACKAGE_TYPE) continue;
    // ResTable_package: its id, its name (128 UTF-16 units), then its types' and keys' pools.
    const types = stringPool(table, offset + table.readUInt32LE(offset + 268));
    const keys = stringPool(table, offset + table.readUInt32LE(offset + 276));
    for (
      let inner = offset + headerSize;
      inner < offset + size;
      inner += chunkAt(table, inner).size
    ) {
      const chunk = chunkAt(table, inner);
      if (chunk.type === RES_TABLE_TYPE_TYPE && types[table[inner + 8] - 1] === "string") {
        const entries = inner + table.readUInt32LE(inner + 16);
        for (const entry of entryOffsets(table, inner, chunk.headerSize)) {
          const at = entries + entry;
          const flags = table.readUInt16LE(at + 2);
          if (flags & FLAG_COMPACT) {
            if (keys[table.readUInt16LE(at)] !== name) continue;
            found.push(flags >> 8 === TYPE_STRING ? values[table.readUInt32LE(at + 4)] : null);
          } else {
            if (keys[table.readUInt32LE(at + 4)] !== name) continue;
            const value = at + table.readUInt16LE(at);
            const string = !(flags & FLAG_COMPLEX) && table[value + 3] === TYPE_STRING;
            found.push(string ? values[table.readUInt32LE(value + 4)] : null);
          }
        }
      }
    }
  }
  return found.map((value) => value ?? null);
}

/**
 * The fixed values of an APK, from its resources.arsc and assets/app.manifest (bytes): the dev
 * server's host and the manifest's id. Throws, naming each value that is not fixed.
 */
function fixedValues(resources, manifest) {
  const problems = [];
  let hosts = [];
  try {
    hosts = stringResource(resources, DEV_SERVER_IP_RESOURCE);
  } catch {
    problems.push("resources.arsc is not a resource table.");
  }
  if (problems.length === 0 && hosts.length === 0) {
    problems.push(`resources.arsc has no string ${DEV_SERVER_IP_RESOURCE}.`);
  }
  const foreign = hosts.filter((host) => host !== FIXED_DEV_SERVER_IP);
  if (foreign.length > 0) {
    problems.push(
      `resources.arsc holds a build machine's address: ${DEV_SERVER_IP_RESOURCE} is ` +
        `${foreign.join(", ")}, not ${FIXED_DEV_SERVER_IP}.`
    );
  }
  const start = FIXED_MANIFEST_START.exec(
    Buffer.from(manifest.buffer, manifest.byteOffset, manifest.byteLength).toString(
      "latin1",
      0,
      128
    )
  );
  if (!start) {
    problems.push("assets/app.manifest does not start with a fixed id and a commitTime of 0.");
  }
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return { devServerIp: FIXED_DEV_SERVER_IP, id: start[1] };
}

if (require.main === module) {
  try {
    const files = process.argv.slice(2);
    if (files.length !== 2) {
      throw new Error(
        "Usage: node scripts/fdroid-apk-fixed-values.js <resources.arsc> <app.manifest>"
      );
    }
    const [resources, manifest] = files.map((file) => fs.readFileSync(file));
    const { devServerIp, id } = fixedValues(resources, manifest);
    console.log(
      `Fixed: ${DEV_SERVER_IP_RESOURCE} ${devServerIp}, embedded manifest ${id}, commitTime 0.`
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

module.exports = { DEV_SERVER_IP_RESOURCE, FIXED_DEV_SERVER_IP, fixedValues, stringResource };
