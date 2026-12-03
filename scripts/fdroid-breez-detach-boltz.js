// The Breez SDK's sources (scripts/fdroid-build-breez.sh) without its optional boltz-client
// dependency, before the F-Droid build compiles them:
//
//   node scripts/fdroid-breez-detach-boltz.js <checkout of breez/spark-sdk>
//
// boltz-client (cross-chain swaps from Lightning to stablecoins) is behind the SDK core's `boltz`
// feature, which neither the bindings the app uses nor the build turns on: none of its code is in
// the library. Cargo still loads every git dependency its lock file names, and that dependency's
// repository (github.com/breez/boltz-client) is not public: no build from source could start. This
// takes it out of the SDK's manifests, keeps the `boltz` feature with nothing in it (the SDK's own
// `#[cfg(feature = "boltz")]` stays valid), then lets Cargo take its packages out of the lock file
// (`cargo update --workspace`) and fails unless that only removed packages, boltz-client among them:
// no version, source or checksum of the packages that remain changes. Every change expects the text
// it changes exactly as the pinned tag has it (BREEZ_SDK_SOURCE): another version fails here.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const { replaceOnce } = require("./fdroid-prepare");

/** The changes to the SDK's manifests, each found exactly once. */
const EDITS = [
  {
    file: "Cargo.toml",
    from: 'boltz-client = { git = "https://github.com/breez/boltz-client", rev = "4dff8864c35b5d8c2543b725e2ef675efeb756b2" }\n',
    to: ""
  },
  {
    file: "crates/breez-sdk/core/Cargo.toml",
    from: 'boltz = ["dep:boltz-client"]\n',
    to: "boltz = []\n"
  },
  {
    file: "crates/breez-sdk/core/Cargo.toml",
    from: "boltz-client = { workspace = true, optional = true }\n",
    to: ""
  }
];

/** The SDK's manifests (`files`: path → text) without boltz-client. Throws if a text is not there. */
function detachManifests(files) {
  const out = { ...files };
  for (const { file, from, to } of EDITS) {
    if (out[file] === undefined) throw new Error(`breez/spark-sdk: no ${file}.`);
    out[file] = replaceOnce(out[file], from, to, `breez/spark-sdk's ${file}`);
  }
  return out;
}

/** A Cargo.lock's packages: "name version source" → checksum (null without one). */
function lockPackages(lock) {
  const packages = new Map();
  for (const block of lock.split("\n[[package]]\n").slice(1)) {
    const field = (name) => new RegExp(`^${name} = "([^"]*)"$`, "m").exec(block)?.[1] ?? null;
    const name = field("name");
    const version = field("version");
    if (!name || !version) throw new Error("Cargo.lock: a package without its name or version.");
    packages.set(`${name} ${version} ${field("source") ?? ""}`, field("checksum"));
  }
  return packages;
}

/**
 * Throws unless the lock file `after` only lost packages of `before`, boltz-client among them:
 * nothing added, and every package left has the same version, source and checksum.
 */
function checkPruned(before, after) {
  const was = lockPackages(before);
  const is = lockPackages(after);
  for (const [key, checksum] of is) {
    if (!was.has(key)) throw new Error(`Cargo.lock: ${key} was added.`);
    if (was.get(key) !== checksum) throw new Error(`Cargo.lock: ${key} changed its checksum.`);
  }
  const removed = [...was.keys()].filter((key) => !is.has(key));
  if (!removed.some((key) => key.startsWith("boltz-client "))) {
    throw new Error("Cargo.lock: boltz-client is still there.");
  }
  return removed;
}

function main(sdk) {
  if (!sdk) throw new Error("Usage: node scripts/fdroid-breez-detach-boltz.js <breez/spark-sdk>");
  const files = Object.fromEntries(
    [...new Set(EDITS.map(({ file }) => file))].map((file) => [
      file,
      fs.readFileSync(path.join(sdk, file), "utf8")
    ])
  );
  const lockFile = path.join(sdk, "Cargo.lock");
  const before = fs.readFileSync(lockFile, "utf8");
  for (const [file, text] of Object.entries(detachManifests(files))) {
    fs.writeFileSync(path.join(sdk, file), text);
  }
  execFileSync("cargo", ["update", "--workspace"], { cwd: sdk, stdio: ["ignore", 2, 2] });
  const removed = checkPruned(before, fs.readFileSync(lockFile, "utf8"));
  console.error(`boltz-client detached: ${removed.length} packages out of Cargo.lock.`);
}

if (require.main === module) {
  try {
    main(process.argv[2]);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

module.exports = { EDITS, checkPruned, detachManifests, lockPackages };
