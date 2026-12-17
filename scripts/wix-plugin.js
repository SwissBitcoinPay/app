/**
 * The Wix plugin's files that the app's Wix guide copies (src/features/integrations/wix-plugin.ts),
 * those of the release of sattleme/checkout-wix that wix-plugin-release.json pins by each file's
 * SHA-256: every bundle of a commit holds the same files, wherever and whenever it is made (a
 * rebuild from the sources gives the same bytes, README.md "Reproducible builds"). Written into
 * assets/plugins/wix/, which git ignores: each file as `<name>.txt` (Metro's text assets), then
 * release.json, a copy of the pin. Files already there that match the pin are kept, with no
 * network; otherwise each is downloaded from the release, never through GitHub's API (which limits
 * the requests of an address without a token), and checked against the pin before anything is
 * written. metro.config.js runs it before each bundle (dev server, web export, native builds,
 * updates), once per process tree, except for the iOS extension's engine, which holds none of them
 * (withoutWixPlugin). Without the files, the bundle fails.
 *
 * A new release of the plugin reaches the app through a commit of its pin:
 *
 *   node scripts/wix-plugin.js pin v1.2.3
 *
 * fetches that release through GitHub's API (GITHUB_TOKEN or GH_TOKEN, when set, goes to
 * api.github.com only, never to the downloads), checks each file against the SHA-256 its notes
 * list, and writes the pin and Jest's copy of the release (jest/wix-plugin/).
 */
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const REPOSITORY = "sattleme/checkout-wix";

/** The files the guide has made in Wix, in its order: a release must have exactly these. */
const WIX_PLUGIN_NAMES = [
  "sattleme-plugin.js",
  "http-functions.js",
  "events.js",
  "jobs.config",
  "sattlemeCheckout.js",
  "sattlemeCheckout-config.js"
];

const DIRECTORY = path.join(__dirname, "..", "assets", "plugins", "wix");

/** The release the app bundles, as release.json: `{ version, tag, files: [{ name, sha256 }] }`. */
const PIN = path.join(__dirname, "wix-plugin-release.json");

/** Jest's copy of the release (jest.config.js): its files and release.json. */
const JEST_COPY = path.join(__dirname, "..", "jest", "wix-plugin");

/** Set once the files are fetched: Metro's workers and Expo's child processes fetch nothing. */
const FETCHED = "SATTLEME_WIX_PLUGIN_FETCHED";

/**
 * Each file's SHA-256 from a release's notes, whose "Files" table the plugin's release workflow
 * writes: | `name` | `place in the site` | `sha256` |.
 */
function releaseHashes(notes) {
  const hashes = new Map();
  for (const line of String(notes).split(/\r?\n/)) {
    const row = /^\|\s*`([^`]+)`\s*\|\s*`[^`]+`\s*\|\s*`([0-9a-f]{64})`\s*\|\s*$/.exec(line.trim());
    if (row) hashes.set(row[1], row[2]);
  }
  return hashes;
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/**
 * Fetches a release's files through GitHub's API and checks them against its notes (the pin
 * command): `{ version, tag, files: [{ name, sha256 }] }`, the files' bytes in `bytes`, nothing
 * written. Throws on anything unexpected.
 */
async function fetchRelease({ fetch: get = fetch, tag, token }) {
  const api = `https://api.github.com/repos/${REPOSITORY}/releases/tags/${encodeURIComponent(tag)}`;
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const answer = await get(api, { headers });
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status} for ${api}`);
  const release = await answer.json();
  const version = /^v(\d+\.\d+\.\d+)$/.exec(release.tag_name ?? "")?.[1];
  if (!version || release.tag_name !== tag) {
    throw new Error(`Unexpected release tag: ${release.tag_name}`);
  }
  const hashes = releaseHashes(release.body);
  const assets = new Map((release.assets ?? []).map((asset) => [asset.name, asset]));
  const listed = [...hashes.keys()].sort().join(", ");
  if (listed !== [...WIX_PLUGIN_NAMES].sort().join(", ")) {
    throw new Error(
      `The release ${release.tag_name} lists other files than the guide's: ${listed}`
    );
  }
  const bytes = new Map();
  for (const name of WIX_PLUGIN_NAMES) {
    const asset = assets.get(name);
    if (!asset) throw new Error(`The release ${release.tag_name} has no file ${name}`);
    const download = await get(asset.browser_download_url);
    if (!download.ok) throw new Error(`GitHub answered ${download.status} for ${name}`);
    const content = new Uint8Array(await download.arrayBuffer());
    if (sha256(content) !== hashes.get(name)) {
      throw new Error(`${name} of ${release.tag_name} does not match its SHA-256`);
    }
    bytes.set(name, content);
  }
  return {
    version,
    tag: release.tag_name,
    files: WIX_PLUGIN_NAMES.map((name) => ({ name, sha256: hashes.get(name) })),
    bytes
  };
}

/**
 * Writes a fetched release into `directory`: each file next to its new name, then renamed, then
 * release.json last, so that a release.json always describes the files beside it.
 */
function writeRelease({ version, tag, files, bytes }, directory = DIRECTORY) {
  fs.mkdirSync(directory, { recursive: true });
  for (const { name } of files) {
    const file = path.join(directory, `${name}.txt`);
    fs.writeFileSync(`${file}.part`, bytes.get(name));
    fs.renameSync(`${file}.part`, file);
  }
  const manifest = path.join(directory, "release.json");
  fs.writeFileSync(`${manifest}.part`, `${JSON.stringify({ version, tag, files }, null, 2)}\n`);
  fs.renameSync(`${manifest}.part`, manifest);
}

/** The release.json of files fetched earlier whose bytes still match it, else null. */
function readRelease(directory = DIRECTORY) {
  try {
    const release = JSON.parse(fs.readFileSync(path.join(directory, "release.json"), "utf8"));
    const names = (release.files ?? []).map((file) => file.name);
    if (names.join("\n") !== WIX_PLUGIN_NAMES.join("\n")) return null;
    for (const file of release.files) {
      const bytes = fs.readFileSync(path.join(directory, `${file.name}.txt`));
      if (sha256(bytes) !== file.sha256) return null;
    }
    return release;
  } catch {
    return null;
  }
}

/** `release` as a pin, `{ version, tag, files }` of the guide's six files; throws otherwise. */
function checkedPin(release) {
  const version = /^v(\d+\.\d+\.\d+)$/.exec(release?.tag ?? "")?.[1];
  const files = Array.isArray(release?.files) ? release.files : [];
  if (
    !version ||
    release.version !== version ||
    files.map((file) => file?.name).join("\n") !== WIX_PLUGIN_NAMES.join("\n") ||
    !files.every((file) => /^[0-9a-f]{64}$/.test(file.sha256 ?? ""))
  ) {
    throw new Error("scripts/wix-plugin-release.json is not a release of the guide's files");
  }
  return { version, tag: release.tag, files: files.map(({ name, sha256 }) => ({ name, sha256 })) };
}

/** The pinned release (wix-plugin-release.json). */
function readPin(file = PIN) {
  return checkedPin(JSON.parse(fs.readFileSync(file, "utf8")));
}

/**
 * Downloads the pinned release's files, each checked against the pin: the pin with the files'
 * bytes in `bytes`, nothing written. Throws on anything unexpected.
 */
async function fetchPinned(pin, { fetch: get = fetch } = {}) {
  const bytes = new Map();
  for (const { name, sha256: expected } of pin.files) {
    const url = `https://github.com/${REPOSITORY}/releases/download/${encodeURIComponent(
      pin.tag
    )}/${encodeURIComponent(name)}`;
    const download = await get(url);
    if (!download.ok) throw new Error(`GitHub answered ${download.status} for ${name}`);
    const content = new Uint8Array(await download.arrayBuffer());
    if (sha256(content) !== expected) {
      throw new Error(`${name} of ${pin.tag} does not match its pinned SHA-256`);
    }
    bytes.set(name, content);
  }
  return { ...pin, bytes };
}

/** Whether `earlier` (readRelease: files that match their release.json) is the pinned release. */
const isPinned = (earlier, pin) =>
  earlier !== null &&
  earlier.version === pin.version &&
  earlier.tag === pin.tag &&
  JSON.stringify(earlier.files.map(({ name, sha256 }) => [name, sha256])) ===
    JSON.stringify(pin.files.map(({ name, sha256 }) => [name, sha256]));

/**
 * The files of the pinned release in `directory`: kept when they are there, else downloaded.
 * Whether they were downloaded.
 */
async function bundle({ fetch: get = fetch, pinFile = PIN, directory = DIRECTORY } = {}) {
  const pin = readPin(pinFile);
  if (isPinned(readRelease(directory), pin)) return false;
  writeRelease(await fetchPinned(pin, { fetch: get }), directory);
  return true;
}

/** The pin command: `tag`'s release, checked against its notes, as the pin and Jest's copy. */
async function pinRelease(
  tag,
  { fetch: get = fetch, token, pinFile = PIN, jestCopy = JEST_COPY } = {}
) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag ?? "")) {
    throw new Error("Usage: node scripts/wix-plugin.js pin v1.2.3");
  }
  const release = await fetchRelease({ fetch: get, tag, token });
  const { version, files } = release;
  writeRelease(release, jestCopy);
  fs.writeFileSync(pinFile, `${JSON.stringify({ version, tag: release.tag, files }, null, 2)}\n`);
}

/** The command: the bundle's files, or, with `pin <tag>`, a new pin. */
async function main([command, tag] = process.argv.slice(2)) {
  try {
    if (command === "pin") {
      await pinRelease(tag, {
        token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN || undefined
      });
      console.log(`Wix plugin ${tag} pinned: commit scripts/wix-plugin-release.json and jest/.`);
    } else if (command === undefined) {
      const fetched = await bundle();
      if (fetched) console.log("Wix plugin: the pinned release's files fetched and checked.");
    } else {
      throw new Error("Usage: node scripts/wix-plugin.js [pin v1.2.3]");
    }
  } catch (error) {
    console.error(`Wix plugin: ${error.message}.`);
    process.exitCode = 1;
  }
}

/**
 * How many loads of metro.config.js for a bundle that holds none of the plugin's files are under
 * way in this process (withoutWixPlugin). A count in memory, not a variable of the environment:
 * nothing outside the process can keep an app's bundle from fetching the files.
 */
let loadsWithoutPlugin = 0;

/**
 * Runs `load` (a load of metro.config.js, through Metro.loadConfig) with nothing fetched: for a
 * bundle that holds none of the plugin's files, the iOS extension's engine
 * (scripts/extension-engine.js), whose walk refuses the `require` of src/features/integrations/
 * wix-plugin.ts. Only for the time of `load`: a bundle loaded after it fetches the files again.
 */
async function withoutWixPlugin(load) {
  loadsWithoutPlugin += 1;
  try {
    return await load();
  } finally {
    loadsWithoutPlugin -= 1;
  }
}

/**
 * Runs the command in a process of its own, synchronously, once per process tree (metro.config.js
 * is synchronous), except within withoutWixPlugin. Throws when it fails.
 *
 * What the command writes goes to standard error, never to standard output: a process that loads
 * metro.config.js may answer on its standard output, which a line written there would corrupt. EAS
 * Build's `eas build:internal` loads it (eas-cli, validateMetroConfigForManagedWorkflowAsync) and
 * answers its build job as JSON there (@expo/build-tools, easBuildInternal.js: `JSON.parse`).
 */
const STDIO = ["ignore", 2, 2];

function fetchWixPluginSync() {
  if (loadsWithoutPlugin > 0 || process.env[FETCHED]) return;
  const run = spawnSync(process.execPath, [__filename], { stdio: STDIO });
  if (run.status !== 0) {
    throw new Error("The Wix plugin's files could not be fetched (scripts/wix-plugin.js)");
  }
  process.env[FETCHED] = "1";
}

if (require.main === module) main();

module.exports = {
  PIN_FILE: PIN,
  WIX_PLUGIN_NAMES,
  bundle,
  checkedPin,
  fetchPinned,
  fetchRelease,
  fetchWixPluginSync,
  isPinned,
  pinRelease,
  readPin,
  readRelease,
  releaseHashes,
  withoutWixPlugin,
  writeRelease
};
