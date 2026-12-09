// The values of an Android build that depend on the machine that builds it unless they are fixed
// (plugins/reproducible-build), read from an APK's files:
// - resources.arsc: no IPv4 address but 127.0.0.1. React Native's Gradle plugin writes the dev
//   server's host there, the build machine's address unless the build fixes it;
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

/** The one IPv4 address a build may hold: a loopback address, the same on every machine. */
const ALLOWED_ADDRESSES = ["127.0.0.1"];

/** An IPv4 address in text, not part of a longer run of digits and dots. */
const IPV4 =
  /(?<![0-9.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![0-9.])/g;

/** The start of the embedded manifest once fixed. */
const FIXED_MANIFEST_START =
  /^\{"id":"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})","commitTime":0,"assets":\[/;

/** RES_TABLE_TYPE, the first chunk of a resources.arsc, with its 12-byte header. */
const RES_TABLE_TYPE = 0x0002;

/**
 * Every IPv4 address in `bytes`, sorted, once each. A resource table's strings are UTF-8 or
 * UTF-16: the bytes are read as both, the UTF-16 ones from either byte.
 */
function ipv4Addresses(bytes) {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const texts = [
    buffer.toString("latin1"),
    buffer.toString("utf16le"),
    buffer.subarray(1).toString("utf16le")
  ];
  const found = new Set();
  for (const text of texts) {
    for (const [address] of text.matchAll(IPV4)) found.add(address);
  }
  return [...found].sort();
}

/**
 * The fixed values of an APK, from its resources.arsc and assets/app.manifest (bytes): the
 * addresses the table holds and the manifest's id. Throws, naming each value that is not fixed.
 */
function fixedValues(resources, manifest) {
  const problems = [];
  const table = Buffer.from(resources.buffer, resources.byteOffset, resources.byteLength);
  if (
    table.length < 12 ||
    table.readUInt16LE(0) !== RES_TABLE_TYPE ||
    table.readUInt16LE(2) !== 12
  ) {
    problems.push("resources.arsc is not a resource table.");
  }
  const addresses = ipv4Addresses(resources);
  const foreign = addresses.filter((address) => !ALLOWED_ADDRESSES.includes(address));
  if (foreign.length > 0) {
    problems.push(`resources.arsc holds a build machine's address: ${foreign.join(", ")}.`);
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
  return { addresses, id: start[1] };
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
    const { addresses, id } = fixedValues(resources, manifest);
    console.log(
      `Fixed: addresses ${addresses.join(", ") || "none"}, embedded manifest ${id}, commitTime 0.`
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

module.exports = { ALLOWED_ADDRESSES, fixedValues, ipv4Addresses };
