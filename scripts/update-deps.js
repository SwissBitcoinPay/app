// The weekly dependency update (scripts/update-deps.sh, `npm run deps:update`): the version of each
// direct dependency, of expo-doctor, of Node.js and of each SHA-pinned GitHub Action it installs,
// and the pull request's table of what changed and what did not.
//
// A version is installed once it has been published for 7 days, 14 days when it is a new major
// version (a package's, Expo's SDK, Node.js's; for a 0.x package, a new minor): a broken or
// malicious release is mostly pulled or fixed within days, before it reaches the app. A security
// fix is the exception, installed whatever its age: `npm audit`'s fixes (update-deps.sh) and
// Node.js's security releases. A version is never taken past its registry's `latest` tag (Expo
// publishes its next SDK as `next` first), nor a pre-release, nor a version that a package of the
// tree refuses as a peer, or whose own peers the tree does not give.
//
//   node scripts/update-deps.js <command> --today YYYY-MM-DD --state <file> [argument]
//
//   cutoffs        prints `MINOR_CUTOFF=… MAJOR_CUTOFF=…` (ISO dates, for npm's --before)
//   expo           sets `expo` to the version to install (a new SDK as a new major)
//   packages       sets the other direct dependencies, but the ones the installed expo's list
//                  (bundledNativeModules.json) names, and expo-doctor, to the versions to install
//   pin            pins each direct dependency to the exact version installed
//   overrides-drop takes package.json's overrides out, kept in the state file
//   transitive     moves the packages of the tree within their ranges (`npm update --before`)
//   overrides-audit pins with an override each package `npm audit` still finds vulnerable, on
//                  the fixed release of its major (never a major its dependents do not accept)
//   audit-status   lists what `npm audit` still finds; fails when the audit itself fails
//   allow-scripts  approves each install script of the lockfile, at its version
//   actions        moves each SHA-pinned GitHub Action to the commit of its tag to install
//   node           moves Node.js (.nvmrc, eas.json, the EAS workflows) and the CI's npm 12
//   verify-ages <ref> fails on a version of the lockfile that is not <ref>'s, published after the
//                  cutoff, and no security fix
//   report <ref>   prints the pull request's tables: what changed since <ref>, what was not applied
//
// The state file (JSON) carries what a command found for `report`. Reads npm's registry with
// `npm view` and GitHub with `gh api`: their own configuration and credentials, no other package
// than semver (npm's own, in node_modules).
const { Buffer } = require("node:buffer");
const { execFile, execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");

const ROOT = path.join(__dirname, "..");
const DAY_MS = 24 * 60 * 60 * 1000;

/** Days a version waits after its publication, by kind of upgrade. */
const WAIT_DAYS = { minor: 7, major: 14 };

/**
 * Direct dependencies kept at their version, whatever is published, with the reason: a rule of the
 * project (dependencies.test.ts) that no registry data tells.
 */
const HELD = {
  "react-native-keychain":
    "reads the v2 app's stored values with the very library that wrote them (dependencies.test.ts)"
};

/** Packages published together, installed at one same version (dependencies.test.ts for Breez). */
const SAME_VERSION = [
  ["@breeztech/breez-sdk-spark", "@breeztech/breez-sdk-spark-react-native"],
  ["react-native-vision-camera", "react-native-vision-camera-worklets"]
];

/**
 * Direct dependencies installed at the exact version their leaders depend on
 * (dependencies.test.ts): the Bitcoin libraries on @scure's @noble, the web barcode reader's ZXing
 * on its own .wasm.
 */
const FOLLOWERS = [
  { leaders: ["@scure/bip32", "@scure/btc-signer"], followers: ["@noble/curves", "@noble/hashes"] },
  { leaders: ["barcode-detector"], followers: ["zxing-wasm"] }
];

/** A stable version: no pre-release, no build. */
const STABLE = /^(\d+)\.(\d+)\.(\d+)$/;

/** expo-doctor's version in package.json's `doctor` script. */
const DOCTOR = /\bexpo-doctor@(\d+\.\d+\.\d+)\b/;

/** A SHA-pinned action of a GitHub workflow, with its tag as a comment. */
const ACTION =
  /^(\s*(?:-\s+)?uses:\s+)([\w.-]+\/[\w.-]+)((?:\/[\w./-]+)?)@([0-9a-f]{40}) # (v?\d+\.\d+\.\d+)\s*$/;

/** The CI's npm 12 (ci.yml, fdroid-rehearsal-npm). */
const CI_NPM = /\bnpm@(12\.\d+\.\d+)\b/;

// -------------------------------------------------------------------------------------------------
// Rules: pure functions, tested by src/__tests__/update-deps-script.test.ts.

/** The cutoffs of `today` (YYYY-MM-DD): a version must be published before them, 00:00 UTC. */
function cutoffs(today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today ?? "")) throw new Error(`Not a date: ${today}`);
  const start = Date.parse(`${today}T00:00:00Z`);
  // A day of the calendar only: Date reads 2026-02-31 as March 3rd.
  if (Number.isNaN(start) || new Date(start).toISOString().slice(0, 10) !== today) {
    throw new Error(`Not a date: ${today}`);
  }
  return {
    minor: new Date(start - WAIT_DAYS.minor * DAY_MS),
    major: new Date(start - WAIT_DAYS.major * DAY_MS)
  };
}

/** [major, minor, patch] of a stable version, or null. */
function parts(version) {
  const match = STABLE.exec(version ?? "");
  return match ? match.slice(1).map(Number) : null;
}

/** Negative when `a` comes before `b`, 0 when equal (stable versions only). */
function compareVersions(a, b) {
  const [x, y] = [parts(a), parts(b)];
  if (!x || !y) throw new Error(`Not a stable version: ${x ? b : a}`);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/**
 * Whether `to` is a new major version of `from`: another major, or for 0.x another minor (and for
 * 0.0.x another patch), as semver's caret reads it.
 */
function isMajorUpgrade(from, to) {
  const [x, y] = [parts(from), parts(to)];
  if (!x || !y) throw new Error(`Not a stable version: ${x ? to : from}`);
  if (x[0] !== y[0]) return true;
  if (x[0] === 0 && x[1] !== y[1]) return true;
  return x[0] === 0 && x[1] === 0 && x[2] !== y[2];
}

/** "patch", "minor" or "major": the kind of the upgrade from `from` to `to`. */
function upgradeKind(from, to) {
  if (isMajorUpgrade(from, to)) return "major";
  const [x, y] = [parts(from), parts(to)];
  return x[0] === y[0] && x[1] === y[1] ? "patch" : "minor";
}

/** ISO date (YYYY-MM-DD) of a time. */
const day = (time) => new Date(time).toISOString().slice(0, 10);

/**
 * The versions of `time` (npm's: version → publication) that the registry still serves: stable,
 * in `versions` (npm's list, without the unpublished ones `time` keeps) when it is given.
 */
function served(time, versions) {
  const listed = versions ? new Set(versions) : null;
  return Object.entries(time ?? {}).filter(
    ([version]) => parts(version) !== null && (!listed || listed.has(version))
  );
}

/**
 * The versions of a package that are upgrades of `current`, newest first: served (served()), never
 * past `latest` (the registry's `latest` tag), each with its kind and whether it has waited
 * long enough at `cut` (cutoffs()).
 */
function candidates({ current, time, versions, latest, cut }) {
  return served(time, versions)
    .filter(([version]) => compareVersions(version, current) > 0)
    .filter(([version]) => !latest || compareVersions(version, latest) <= 0)
    .map(([version, published]) => {
      const kind = upgradeKind(current, version);
      const limit = kind === "major" ? cut.major : cut.minor;
      return { version, published, kind, oldEnough: new Date(published) < limit };
    })
    .sort((a, b) => compareVersions(b.version, a.version));
}

/**
 * The version of a package to install: the newest candidate (candidates()) that has waited long
 * enough and that `blockedBy(version)` does not refuse (a reason, or null). Also what was not
 * applied: the newest version still too recent, and the newest refused, each above the chosen one.
 */
function pickVersion({ current, time, versions, latest, cut, blockedBy = () => null }) {
  const notApplied = [];
  let tooRecent = null;
  let refused = null;
  // A stable version past `latest` (Expo's next SDK, tagged `next`): never taken, but named.
  const ahead = latest
    ? served(time, versions)
        .map(([version]) => version)
        .filter((version) => compareVersions(version, latest) > 0)
        .filter((version) => compareVersions(version, current) > 0)
        .sort((a, b) => compareVersions(b, a))[0]
    : undefined;
  if (ahead) {
    notApplied.push({
      version: ahead,
      kind: upgradeKind(current, ahead),
      reason: `not npm's latest yet (latest is ${latest})`
    });
  }
  for (const candidate of candidates({ current, time, versions, latest, cut })) {
    if (!candidate.oldEnough) {
      tooRecent ??= candidate;
      continue;
    }
    const reason = blockedBy(candidate.version);
    if (reason) {
      refused ??= { ...candidate, reason };
      continue;
    }
    if (tooRecent) notApplied.push(tooRecentEntry(tooRecent));
    if (refused) notApplied.push(refusedEntry(refused));
    return { version: candidate.version, kind: candidate.kind, notApplied };
  }
  if (tooRecent) notApplied.push(tooRecentEntry(tooRecent));
  if (refused) notApplied.push(refusedEntry(refused));
  return { version: current, kind: null, notApplied };
}

function tooRecentEntry({ version, published, kind }) {
  const days = kind === "major" ? WAIT_DAYS.major : WAIT_DAYS.minor;
  return { version, kind, reason: `published ${day(published)}, less than ${days} days ago` };
}

function refusedEntry({ version, kind, reason }) {
  return { version, kind, reason };
}

/**
 * Why the tree refuses `name@version` (a sentence), or null: a package of the tree whose peer range
 * leaves that version out, or a peer of the version (`peers`) that the tree gives outside its
 * range. `tree` is the lockfile's packages; `planned` maps a direct dependency set to a new version
 * to that version and its manifest, which then stand for the lockfile's.
 */
function peerConflict({ name, version, peers = {}, tree, planned, satisfies }) {
  const installed = (dependency) =>
    planned.get(dependency)?.version ?? tree[`node_modules/${dependency}`]?.version;
  for (const [peer, range] of Object.entries(peers)) {
    const have = installed(peer);
    if (have === undefined) continue; // npm installs a missing peer itself, or it is optional.
    if (!satisfies(have, range)) {
      return `needs ${peer} ${range}, the tree has ${have}`;
    }
  }
  for (const [location, entry] of Object.entries(tree)) {
    if (location === "") continue;
    const dependent = packageName(location);
    if (dependent === name) continue;
    const manifest = planned.get(dependent)?.manifest;
    const theirPeers = manifest
      ? (manifest.peerDependencies ?? {})
      : (entry.peerDependencies ?? {});
    const range = theirPeers[name];
    if (range === undefined) continue;
    if (!satisfies(version, range)) {
      const theirVersion = planned.get(dependent)?.version ?? entry.version;
      return `${dependent} ${theirVersion} accepts ${name} ${range} only`;
    }
  }
  return null;
}

/**
 * The registry's name of a lockfile entry: its `name` for an alias ("string-width-cjs" installs
 * string-width), else its location's (packageName()).
 */
function registryName(location, entry) {
  return entry.name ?? packageName(location);
}

/** The package name of a lockfile location ("node_modules/a/node_modules/@b/c" → "@b/c"). */
function packageName(location) {
  return location.slice(location.lastIndexOf("node_modules/") + "node_modules/".length);
}

/**
 * The newest version common to every member of a SAME_VERSION group: `picks` maps each member to
 * the versions it may take (newest first, its current one last). Null when they share none.
 */
function commonVersion(picks) {
  const [first, ...others] = picks;
  return first.find((version) => others.every((list) => list.includes(version))) ?? null;
}

/**
 * The exact version a follower takes from its leaders' manifests (`dependencies`), or null when a
 * leader depends on no exact version of it, or the leaders disagree.
 */
function followedVersion(follower, leaderManifests) {
  const versions = new Set(
    leaderManifests.map((manifest) => manifest.dependencies?.[follower] ?? null)
  );
  if (versions.size !== 1) return null;
  const [version] = versions;
  return version && parts(version) ? version : null;
}

/**
 * The tag of a GitHub Action to install: the newest stable release of the same style (with or
 * without its "v") that has waited long enough, else `current`. `releases`: GitHub's, each with
 * `tag_name`, `published_at`, `draft`, `prerelease`.
 */
function pickActionTag({ current, releases, cut }) {
  const prefix = current.startsWith("v") ? "v" : "";
  const time = {};
  for (const release of releases) {
    if (release.draft || release.prerelease || !release.published_at) continue;
    if (!release.tag_name.startsWith(prefix)) continue;
    const version = release.tag_name.slice(prefix.length);
    if (parts(version)) time[version] = release.published_at;
  }
  const picked = pickVersion({ current: current.slice(prefix.length), time, cut });
  return {
    tag: `${prefix}${picked.version}`,
    kind: picked.kind,
    notApplied: picked.notApplied.map((entry) => ({ ...entry, version: prefix + entry.version }))
  };
}

/**
 * The Node.js version to install from GitHub's releases of nodejs/node: on `current`'s major (the
 * one package.json's devEngines and the F-Droid build accept), the newest release that has waited
 * long enough or, newer still, the newest security release. Also the newest release of a later
 * major that has waited long enough, which the update does not install by itself.
 */
function pickNode({ current, releases, cut }) {
  const [major] = parts(current);
  const stable = releases
    .filter((release) => !release.draft && !release.prerelease)
    .map((release) => ({
      version: release.tag_name.replace(/^v/, ""),
      published: release.published_at,
      security: /^\s*This is a security release\./.test(release.body ?? "")
    }))
    .filter((release) => parts(release.version) !== null)
    .sort((a, b) => compareVersions(b.version, a.version));
  const line = stable.filter((release) => parts(release.version)[0] === major);
  const upgrades = line.filter((release) => compareVersions(release.version, current) > 0);
  const old = upgrades.find((release) => new Date(release.published) < cut.minor);
  const security = upgrades.find((release) => release.security);
  let version = current;
  let reason = null;
  if (security && (!old || compareVersions(security.version, old.version) > 0)) {
    version = security.version;
    reason = "security";
  } else if (old) {
    version = old.version;
  }
  const notApplied = [];
  const newer = upgrades.find((release) => compareVersions(release.version, version) > 0);
  if (newer) notApplied.push(tooRecentEntry({ ...newer, kind: "minor" }));
  const nextMajor = stable.find(
    (release) => parts(release.version)[0] > major && new Date(release.published) < cut.major
  );
  if (nextMajor) {
    notApplied.push({
      version: nextMajor.version,
      kind: "major",
      reason:
        "the F-Droid build installs Debian's Node.js, which package.json's devEngines must accept " +
        "(fdroid/README.md, dependencies.test.ts): a new major moves both, by hand"
    });
  }
  return { version, reason, notApplied };
}

/**
 * The fix of a vulnerable copy of a package (`installed`) for `npm audit`'s advisories: a version
 * (`time`, served()) above it, of its major (what its dependents accept), outside every vulnerable
 * range. The newest that has waited long enough; else, as a security fix, the oldest safe one (the
 * fix itself, never a release that came after it and has not waited). `fix` is null when its major
 * has none; `elsewhere` is then the first safe version of a later major, which the update does not
 * force on the dependents.
 */
function pickSecurityFix({ installed, vulnerableRanges, time, versions, latest, cut, satisfies }) {
  const safe = served(time, versions)
    .filter(([version]) => compareVersions(version, installed) > 0)
    .filter(([version]) => !latest || compareVersions(version, latest) <= 0)
    .filter(([version]) => vulnerableRanges.every((range) => !satisfies(version, range)))
    .map(([version, published]) => ({ version, published }))
    .sort((a, b) => compareVersions(b.version, a.version));
  const line = safe.filter((entry) => !isMajorUpgrade(installed, entry.version));
  if (line.length === 0) return { fix: null, elsewhere: safe.at(-1)?.version ?? null };
  const old = line.find((entry) => new Date(entry.published) < cut.minor);
  return { fix: (old ?? line.at(-1)).version, elsewhere: null };
}

/**
 * The override key of a fix: the package's name when the tree has one major line of it (`lines`,
 * the semver lines of its copies: "3", "0.2"), else the name with the fixed line, so that the
 * copies of the other lines keep their versions.
 */
function overrideKey(name, version, lines) {
  if (new Set(lines).size <= 1) return name;
  return `${name}@${semverLine(version)}`;
}

/** The line of a version that semver's caret keeps: "3" of 3.1.5, "0.2" of 0.2.7, "0.0.3". */
function semverLine(version) {
  const [major, minor, patch] = parts(version);
  if (major > 0) return `${major}`;
  return minor > 0 ? `0.${minor}` : `0.0.${patch}`;
}

/**
 * The packages of the tree that `npm update` may move, by the names the tree installs them under:
 * from npm's registry, no direct dependency, and every copy of which (`tree`, the lockfile's
 * packages) was published before the cutoff (`times`: registry name, an alias's package's
 * included → npm's `time`). A copy published after it (a recent direct dependency's, a security
 * fix) stays as the lockfile has it: npm's --before would find no version for it, or an older one.
 */
function transitiveNames({ tree, direct, times, cut }) {
  const copies = new Map();
  for (const [location, entry] of Object.entries(tree)) {
    if (location === "" || entry.link) continue;
    if (!/^https:\/\/registry\.npmjs\.org\//.test(entry.resolved ?? "")) continue;
    const name = packageName(location);
    if (direct.has(name)) continue;
    const copy = { registry: registryName(location, entry), version: entry.version };
    copies.set(name, [...(copies.get(name) ?? []), copy]);
  }
  return [...copies]
    .filter(([, list]) =>
      list.every(({ registry, version }) => {
        const published = times.get(registry)?.[version];
        return published !== undefined && new Date(published) < cut.minor;
      })
    )
    .map(([name]) => name)
    .sort();
}

/** The package npm's --before found no version of, from its error output, or null. */
function notargetPackage(output) {
  const spec = /No matching version found for (\S+) with a date before/.exec(output)?.[1];
  if (!spec) return null;
  const at = spec.lastIndexOf("@");
  return at > 0 ? spec.slice(0, at) : spec;
}

/** `text` with each SHA-pinned action of `repository` moved to `sha` and `tag`. */
function moveAction(text, repository, sha, tag) {
  return text
    .split("\n")
    .map((line) => {
      const match = ACTION.exec(line);
      if (!match || match[2] !== repository) return line;
      return `${match[1]}${match[2]}${match[3]}@${sha} # ${tag}`;
    })
    .join("\n");
}

/** The SHA-pinned actions of a workflow's text: repository → { sha, tag } (the first seen). */
function actionsOf(text) {
  const actions = new Map();
  for (const line of text.split("\n")) {
    const match = ACTION.exec(line);
    if (match && !actions.has(match[2])) actions.set(match[2], { sha: match[4], tag: match[5] });
  }
  return actions;
}

/**
 * The pull request's tables (Markdown): `changes` ({ name, from, to, kind }) and `notApplied`
 * ({ name, version, reason }), each sorted by name.
 */
function reportTables({ changes, notApplied }) {
  const byName = (a, b) => a.name.localeCompare(b.name);
  // A table cell's text: its backslashes first, then its pipes escaped (GitHub splits a row on
  // every pipe without a backslash before it), on one line.
  const cell = (text) =>
    String(text)
      .replace(/\\/g, "\\\\")
      .replace(/\|/g, "\\|")
      .replace(/\s*[\r\n]+\s*/g, " ");
  const lines = [];
  if (changes.length === 0) {
    lines.push("No update.");
  } else {
    lines.push("| Package | Before | After | Type |", "| --- | --- | --- | --- |");
    for (const change of [...changes].sort(byName)) {
      lines.push(
        `| ${cell(change.name)} | ${cell(change.from ?? "—")} | ${cell(change.to ?? "—")} | ${change.kind} |`
      );
    }
  }
  lines.push("", "### Not applied", "");
  if (notApplied.length === 0) {
    lines.push("Nothing.");
  } else {
    lines.push("| Package | Version | Why |", "| --- | --- | --- |");
    const seen = new Set();
    for (const entry of [...notApplied].sort(byName)) {
      const key = `${entry.name}@${entry.version}`;
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(`| ${cell(entry.name)} | ${cell(entry.version)} | ${cell(entry.reason)} |`);
    }
  }
  return lines.join("\n") + "\n";
}

// -------------------------------------------------------------------------------------------------
// Commands: they read and write the checkout, the registry and GitHub.

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
}

/** Writes package.json as npm does: two spaces, a final line break. */
function writePackageJson(manifest) {
  fs.writeFileSync(path.join(ROOT, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
}

function readState(file) {
  return fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : { notApplied: [], security: [], approvedScripts: [], droppedOverrides: {} };
}

function writeState(file, state) {
  fs.writeFileSync(file, JSON.stringify(state, null, 2) + "\n");
}

/** `npm view <spec> [fields] --json`, parsed (npm's registry, configuration and credentials). */
function npmView(spec, fields = []) {
  const out = execFileSync("npm", ["view", spec, ...fields, "--json"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "inherit"]
  });
  return out.trim() === "" ? {} : JSON.parse(out);
}

function ghApi(endpoint) {
  return JSON.parse(
    execFileSync("gh", ["api", endpoint], {
      encoding: "utf8",
      maxBuffer: 1 << 26,
      stdio: ["ignore", "pipe", "inherit"]
    })
  );
}

function semverSatisfies() {
  const semver = require(path.join(ROOT, "node_modules", "semver"));
  return (version, range) => semver.satisfies(version, range, { includePrerelease: false });
}

function installedVersion(name) {
  return readJson(path.join("node_modules", name, "package.json")).version;
}

/**
 * The registry data a pick needs: every version's time, the versions still served, the `latest`
 * tag (all three always set, so npm prints them as one object).
 */
function registryInfo(name) {
  const info = npmView(name, ["time", "dist-tags", "versions"]);
  return {
    time: info.time ?? {},
    versions: info.versions ?? [],
    latest: info["dist-tags"]?.latest
  };
}

/** A version's whole manifest: npm prints a lone field's value unwrapped, so no field is asked. */
function manifestOf(name, version) {
  return npmView(`${name}@${version}`);
}

function commandExpo({ cut, state }) {
  const manifest = readJson("package.json");
  const current = manifest.dependencies.expo;
  const { time, versions, latest } = registryInfo("expo");
  const picked = pickVersion({ current, time, versions, latest, cut });
  for (const entry of picked.notApplied) state.notApplied.push({ name: "expo", ...entry });
  if (picked.version !== current) {
    manifest.dependencies.expo = picked.version;
    writePackageJson(manifest);
    console.log(`expo ${current} → ${picked.version} (${picked.kind})`);
    if (picked.kind === "major") {
      console.log("A new Expo SDK: follow its upgrade guide (native config, plugins, F-Droid).");
    }
  }
}

function commandPackages({ cut, state }) {
  const manifest = readJson("package.json");
  const tree = readJson("package-lock.json").packages;
  const satisfies = semverSatisfies();
  const bundled = readJson(path.join("node_modules", "expo", "bundledNativeModules.json"));
  const direct = new Map();
  for (const section of ["dependencies", "devDependencies"]) {
    for (const [name, spec] of Object.entries(manifest[section] ?? {})) {
      direct.set(name, { section, spec });
    }
  }
  const followers = new Set(FOLLOWERS.flatMap((group) => group.followers));
  const grouped = new Set(SAME_VERSION.flat());
  const planned = new Map();
  const found = new Map();
  const manifests = new Map();
  const manifestAt = (name, version) => {
    const key = `${name}@${version}`;
    if (!manifests.has(key)) manifests.set(key, manifestOf(name, version));
    return manifests.get(key);
  };
  const conflict = (name, version) =>
    peerConflict({
      name,
      version,
      peers: manifestAt(name, version).peerDependencies,
      tree,
      planned,
      satisfies
    });
  const plan = (name, version) => {
    if (version === direct.get(name).spec) planned.delete(name);
    else planned.set(name, { version, manifest: manifestAt(name, version) });
  };

  // Each package alone: its newest version that waited long enough and that the tree takes
  // (peers read against the lockfile and the versions planned so far).
  for (const name of [...direct.keys()].sort()) {
    const { spec } = direct.get(name);
    if (name === "expo" || name in bundled || followers.has(name)) continue;
    if (!parts(spec)) continue; // A git or file dependency: not from the registry.
    const { time, versions, latest } = registryInfo(name);
    if (HELD[name]) {
      const newest = candidates({ current: spec, time, versions, latest, cut }).find(
        (c) => c.oldEnough
      );
      if (newest) {
        state.notApplied.push({ name, version: newest.version, reason: `held: ${HELD[name]}` });
      }
      continue;
    }
    const picked = pickVersion({
      current: spec,
      time,
      versions,
      latest,
      cut,
      blockedBy: (version) => conflict(name, version)
    });
    found.set(name, { time, versions, latest, picked });
    plan(name, picked.version);
  }

  // Packages published together: the newest version every one of them may take.
  for (const group of SAME_VERSION) {
    const members = group.filter((name) => found.has(name));
    if (members.length < 2) continue;
    const allowed = members.map((name) => {
      const { time, versions: served, latest } = found.get(name);
      const { spec } = direct.get(name);
      const versions = candidates({ current: spec, time, versions: served, latest, cut })
        .filter(
          (c) => c.oldEnough && compareVersions(c.version, found.get(name).picked.version) <= 0
        )
        .map((c) => c.version);
      return [...versions, spec];
    });
    const version = commonVersion(allowed);
    for (const name of members) plan(name, version ?? direct.get(name).spec);
  }

  // Followers: the exact version their leaders depend on, else the leaders stay.
  for (const { leaders, followers: group } of FOLLOWERS) {
    const versionOf = (name) => planned.get(name)?.version ?? direct.get(name).spec;
    const leaderManifests = leaders.map((name) => manifestAt(name, versionOf(name)));
    const versions = group.map((follower) => followedVersion(follower, leaderManifests));
    if (versions.some((version) => version === null)) {
      for (const name of leaders.filter((leader) => planned.has(leader))) {
        state.notApplied.push({
          name,
          version: versionOf(name),
          reason: `${leaders.join(" and ")} would depend on different versions of ${group.join(", ")}`
        });
        planned.delete(name);
      }
      continue;
    }
    group.forEach((follower, i) => plan(follower, versions[i]));
  }

  // The plan as a whole: a version that a later choice refused goes back, until none does.
  for (let changed = true; changed;) {
    changed = false;
    for (const [name, { version }] of planned) {
      if (followers.has(name) || grouped.has(name)) continue;
      const reason = conflict(name, version);
      if (reason) {
        state.notApplied.push({ name, version, reason });
        planned.delete(name);
        changed = true;
      }
    }
  }

  for (const [name, { picked }] of found) {
    const installed = planned.get(name)?.version ?? direct.get(name).spec;
    for (const entry of picked.notApplied) {
      if (compareVersions(entry.version, installed) > 0) state.notApplied.push({ name, ...entry });
    }
  }

  for (const [name, { version }] of [...planned].sort(([a], [b]) => a.localeCompare(b))) {
    const { section, spec } = direct.get(name);
    manifest[section][name] = version;
    console.log(`${name} ${spec} → ${version} (${upgradeKind(spec, version)})`);
  }

  // expo-doctor, in the `doctor` scripts (dependencies.test.ts: both run the same one).
  const doctor = DOCTOR.exec(manifest.scripts.doctor)?.[1];
  if (doctor) {
    const { time, versions, latest } = registryInfo("expo-doctor");
    const picked = pickVersion({ current: doctor, time, versions, latest, cut });
    for (const entry of picked.notApplied) state.notApplied.push({ name: "expo-doctor", ...entry });
    if (picked.version !== doctor) {
      for (const script of ["doctor", "doctor:latest"]) {
        manifest.scripts[script] = manifest.scripts[script].replace(
          `expo-doctor@${doctor}`,
          `expo-doctor@${picked.version}`
        );
      }
      console.log(`expo-doctor ${doctor} → ${picked.version} (${picked.kind})`);
    }
  }
  writePackageJson(manifest);
}

function commandPin() {
  const manifest = readJson("package.json");
  for (const section of ["dependencies", "devDependencies"]) {
    for (const [name, spec] of Object.entries(manifest[section] ?? {})) {
      if (parts(spec) || /^(git\+|github:|file:|https?:)/.test(spec)) continue;
      const version = installedVersion(name);
      manifest[section][name] = version;
      console.log(`${name} ${spec} → ${version} (pinned)`);
    }
  }
  writePackageJson(manifest);
}

function commandOverridesDrop({ state }) {
  const manifest = readJson("package.json");
  state.droppedOverrides = manifest.overrides ?? {};
  // The overrides that are no fix: they keep a range of the tree's (dependencies.test.ts).
  const kept = Object.fromEntries(
    Object.entries(state.droppedOverrides).filter(([, spec]) => spec.startsWith("$"))
  );
  if (Object.keys(kept).length > 0) manifest.overrides = kept;
  else delete manifest.overrides;
  writePackageJson(manifest);
}

/** `fn` over `items`, `limit` at a time, results in order. */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function commandTransitive({ cut }) {
  const manifest = readJson("package.json");
  const tree = readJson("package-lock.json").packages;
  const direct = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.devDependencies ?? {})
  ]);
  const names = [
    ...new Set(
      Object.entries(tree)
        .filter(([location]) => location !== "" && !direct.has(packageName(location)))
        .map(([location, entry]) => registryName(location, entry))
    )
  ];
  const run = promisify(execFile);
  const times = new Map(
    await mapLimit(names, 16, async (name) => {
      try {
        const { stdout } = await run("npm", ["view", name, "time", "--json"], {
          cwd: ROOT,
          maxBuffer: 1 << 28
        });
        return [name, JSON.parse(stdout)];
      } catch {
        return [name, undefined]; // Not on the registry: left as it is.
      }
    })
  );
  const eligible = transitiveNames({ tree, direct, times, cut });
  console.log(`${eligible.length} of ${names.length} packages of the tree may move.`);
  for (let attempt = 0; attempt < 50; attempt++) {
    const result = spawnSync(
      "npm",
      ["update", "--no-audit", "--no-fund", `--before=${cut.minor.toISOString()}`, ...eligible],
      { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 }
    );
    process.stdout.write(result.stdout);
    if (result.status === 0) return;
    const name = notargetPackage(result.stderr);
    const at = eligible.indexOf(name);
    if (at === -1) {
      process.stderr.write(result.stderr);
      throw new Error("npm update failed.");
    }
    // A range of the tree that only a recent version satisfies: that package stays.
    eligible.splice(at, 1);
    console.log(`${name}: no version before the cutoff in its range, left as it is.`);
  }
  throw new Error("npm update: too many packages without a version before the cutoff.");
}

/**
 * `npm audit --json`'s output as a report, or a throw: a failed audit (network, registry) prints
 * `{ "error": … }` or nothing, never "no advisory".
 */
function parseAudit(output) {
  let report;
  try {
    report = JSON.parse(output);
  } catch {
    throw new Error("npm audit printed no report.");
  }
  if (!report || report.error || !report.vulnerabilities || !report.metadata) {
    throw new Error(`npm audit gave no report: ${JSON.stringify(report?.error ?? report)}`);
  }
  return report;
}

/** `npm audit --json`'s report (npm exits with 1 when it finds anything). */
function auditReport() {
  const result = spawnSync("npm", ["audit", "--json"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 1 << 26
  });
  return parseAudit(result.stdout ?? "");
}

/** The advisories of a package in an audit report, by their GitHub id, and their ranges. */
function advisoriesOf(report, name) {
  const advisories = (report.vulnerabilities?.[name]?.via ?? []).filter(
    (via) => typeof via === "object"
  );
  return {
    ids: advisories.map((advisory) => advisory.url?.split("/").pop() ?? advisory.title),
    ranges: advisories.map((advisory) => advisory.range)
  };
}

function commandOverridesAudit({ cut, state }) {
  const satisfies = semverSatisfies();
  const report = auditReport();
  const tree = readJson("package-lock.json").packages;
  const manifest = readJson("package.json");
  const overrides = { ...(manifest.overrides ?? {}) };
  for (const name of Object.keys(report.vulnerabilities ?? {}).sort()) {
    const { ids, ranges } = advisoriesOf(report, name);
    if (ids.length === 0) continue; // Vulnerable through another package only.
    const copies = Object.entries(tree)
      .filter(([location, entry]) => location !== "" && registryName(location, entry) === name)
      .map(([, entry]) => entry.version)
      .filter((version) => parts(version) !== null);
    const lines = copies.map(semverLine);
    const vulnerable = [...new Set(copies)].filter((version) =>
      ranges.some((range) => satisfies(version, range))
    );
    const { time, versions, latest } = registryInfo(name);
    const section = manifest.dependencies?.[name]
      ? "dependencies"
      : manifest.devDependencies?.[name]
        ? "devDependencies"
        : null;
    for (const installed of vulnerable) {
      const { fix, elsewhere } = pickSecurityFix({
        installed,
        vulnerableRanges: ranges,
        time,
        versions,
        latest,
        cut,
        satisfies
      });
      if (!fix) {
        state.notApplied.push({
          name,
          version: installed,
          reason: elsewhere
            ? `${ids.join(", ")}: fixed in ${elsewhere} only, a new major its dependents do not accept`
            : `${ids.join(", ")}: no fixed version`
        });
        continue;
      }
      state.security.push({ name, from: installed, to: fix, advisories: ids });
      if (section && manifest[section][name] === installed) manifest[section][name] = fix;
      else overrides[overrideKey(name, fix, lines)] = fix;
      console.log(`${name} ${installed} → ${fix} (security: ${ids.join(", ")})`);
    }
  }
  if (Object.keys(overrides).length > 0) manifest.overrides = overrides;
  writePackageJson(manifest);
}

/** What `npm audit` still finds once the fixes are in, as the report's Not applied lists it. */
function commandAuditStatus() {
  const report = auditReport();
  const names = Object.keys(report.vulnerabilities).sort();
  console.log(
    names.length === 0
      ? "npm audit: no advisory."
      : `npm audit: ${names.length} packages still have advisories (Not applied): ${names.join(", ")}.`
  );
}

function commandAllowScripts({ state }) {
  const manifest = readJson("package.json");
  const lock = readJson("package-lock.json");
  const wanted = Object.entries(lock.packages)
    .filter(([location, entry]) => location !== "" && entry.hasInstallScript)
    .map(([location, entry]) => `${packageName(location)}@${entry.version}`)
    .sort();
  const before = new Set(Object.keys(manifest.allowScripts ?? {}));
  manifest.allowScripts = Object.fromEntries(wanted.map((key) => [key, true]));
  state.approvedScripts = wanted.filter((key) => !before.has(key));
  for (const key of state.approvedScripts) console.log(`install script approved: ${key}`);
  writePackageJson(manifest);
}

function commandActions({ cut, state }) {
  const directory = path.join(ROOT, ".github", "workflows");
  const files = fs.readdirSync(directory).filter((file) => /\.ya?ml$/.test(file));
  const texts = new Map(
    files.map((file) => [file, fs.readFileSync(path.join(directory, file), "utf8")])
  );
  const actions = new Map();
  for (const text of texts.values()) {
    for (const [repository, pin] of actionsOf(text))
      if (!actions.has(repository)) actions.set(repository, pin);
  }
  for (const [repository, { tag }] of [...actions].sort(([a], [b]) => a.localeCompare(b))) {
    const releases = ghApi(`repos/${repository}/releases?per_page=100`);
    const picked = pickActionTag({ current: tag, releases, cut });
    for (const entry of picked.notApplied) state.notApplied.push({ name: repository, ...entry });
    if (picked.tag === tag) continue;
    const commit = ghApi(`repos/${repository}/commits/${picked.tag}`);
    const sha = commit.sha;
    if (!/^[0-9a-f]{40}$/.test(sha ?? "")) {
      throw new Error(`${repository}@${picked.tag}: no commit.`);
    }
    // The release's age says nothing of a tag moved since: its commit must have waited too.
    const committed = commit.commit?.committer?.date;
    const limit = picked.kind === "major" ? cut.major : cut.minor;
    if (!committed || new Date(committed) >= limit) {
      state.notApplied.push({
        name: repository,
        version: picked.tag,
        reason: `its tag points to a commit of ${committed ?? "unknown date"}, after the cutoff`
      });
      continue;
    }
    for (const [file, text] of texts)
      texts.set(file, moveAction(text, repository, sha, picked.tag));
    console.log(`${repository} ${tag} → ${picked.tag} (${sha})`);
  }
  for (const [file, text] of texts) fs.writeFileSync(path.join(directory, file), text);
}

function commandNode({ cut, state }) {
  const current = fs.readFileSync(path.join(ROOT, ".nvmrc"), "utf8").trim();
  const releases = ghApi("repos/nodejs/node/releases?per_page=100");
  const picked = pickNode({ current, releases, cut });
  for (const entry of picked.notApplied) state.notApplied.push({ name: "node", ...entry });
  if (picked.version !== current) {
    const npm = JSON.parse(
      Buffer.from(
        ghApi(`repos/nodejs/node/contents/deps/npm/package.json?ref=v${picked.version}`).content,
        "base64"
      ).toString("utf8")
    ).version;
    const replaceIn = (file, from, to) => {
      const target = path.join(ROOT, file);
      const text = fs.readFileSync(target, "utf8");
      if (!text.includes(from)) throw new Error(`${file}: ${from} not found.`);
      fs.writeFileSync(target, text.split(from).join(to));
    };
    replaceIn(".nvmrc", current, picked.version);
    replaceIn("eas.json", `"node": "${current}"`, `"node": "${picked.version}"`);
    for (const file of fs.readdirSync(path.join(ROOT, ".eas", "workflows"))) {
      if (file.endsWith(".yml")) {
        replaceIn(
          path.join(".eas", "workflows", file),
          `node: "${current}"`,
          `node: "${picked.version}"`
        );
      }
    }
    // The npm the new Node ships with (dependencies.test.ts reads no network).
    const test = path.join(ROOT, "src", "__tests__", "dependencies.test.ts");
    const text = fs.readFileSync(test, "utf8");
    const line = /^const NPM_OF_NODE: Record<string, string> = \{ "[\d.]+": "[\d.]+" \};$/m;
    if (!line.test(text)) throw new Error("dependencies.test.ts: NPM_OF_NODE not found.");
    fs.writeFileSync(
      test,
      text.replace(
        line,
        `const NPM_OF_NODE: Record<string, string> = { "${picked.version}": "${npm}" };`
      )
    );
    if (picked.reason === "security") {
      state.security.push({
        name: "node",
        from: current,
        to: picked.version,
        advisories: ["security release"]
      });
    }
    console.log(
      `node ${current} → ${picked.version}${picked.reason ? ` (${picked.reason})` : ""}, npm ${npm}`
    );
  }

  // The CI's npm 12 (ci.yml), and the README that names it.
  const ci = path.join(ROOT, ".github", "workflows", "ci.yml");
  const ciText = fs.readFileSync(ci, "utf8");
  const npm12 = CI_NPM.exec(ciText)?.[1];
  if (npm12) {
    const { time, versions, latest } = registryInfo("npm");
    const lineTime = Object.fromEntries(
      Object.entries(time).filter(([version]) => parts(version)?.[0] === 12)
    );
    const npmPicked = pickVersion({ current: npm12, time: lineTime, versions, latest, cut });
    for (const entry of npmPicked.notApplied) {
      state.notApplied.push({ name: "npm (CI's npm 12)", ...entry });
    }
    if (npmPicked.version !== npm12) {
      // On the lines that name npm only: the step's name, its install and its check.
      const moved = ciText
        .split("\n")
        .map((line) => (/\bnpm\b/.test(line) ? line.split(npm12).join(npmPicked.version) : line))
        .join("\n");
      fs.writeFileSync(ci, moved);
      const readme = path.join(ROOT, "fdroid", "README.md");
      const readmeText = fs.readFileSync(readme, "utf8");
      fs.writeFileSync(readme, readmeText.split(`npm ${npm12}`).join(`npm ${npmPicked.version}`));
      console.log(`CI's npm 12: ${npm12} → ${npmPicked.version}`);
    }
  }
}

/** A file of `ref` (git), or null when the ref has none. */
function gitShow(ref, file) {
  try {
    return execFileSync("git", ["show", `${ref}:${file}`], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    return null;
  }
}

/**
 * The versions of the lockfile (`lock`: location → its registry name and version) that are not
 * `base`'s (location → version) and were published after the cutoff (`times`: registry name →
 * npm's `time`), but the security fixes (`security`: name → the versions installed as one); and
 * those whose publication is unknown (`published` null), which nothing proves old enough. The
 * update must have brought none.
 */
function recentVersions({ base, lock, times, security, cut }) {
  const recent = [];
  for (const [location, { name, version }] of lock) {
    if (base.get(location) === version) continue;
    if (security.get(name)?.has(version)) continue;
    const published = times.get(name)?.[version] ?? null;
    if (published !== null && new Date(published) < cut.minor) continue;
    recent.push({ name, version, published });
  }
  return recent;
}

async function commandVerifyAges({ cut, state, ref }) {
  if (!ref) throw new Error("verify-ages: which git ref to compare with?");
  const tree = readJson("package-lock.json").packages;
  const base = new Map(
    Object.entries(JSON.parse(gitShow(ref, "package-lock.json")).packages).map(
      ([location, entry]) => [location, entry.version]
    )
  );
  const lock = new Map(
    Object.entries(tree)
      .filter(([location, entry]) => location !== "" && !entry.link)
      .filter(([, entry]) => /^https:\/\/registry\.npmjs\.org\//.test(entry.resolved ?? ""))
      .map(([location, entry]) => [
        location,
        { name: registryName(location, entry), version: entry.version }
      ])
  );
  const names = [
    ...new Set([...lock].filter(([l, e]) => base.get(l) !== e.version).map(([, e]) => e.name))
  ];
  const run = promisify(execFile);
  const times = new Map(
    await mapLimit(names, 16, async (name) => {
      const { stdout } = await run("npm", ["view", name, "time", "--json"], {
        cwd: ROOT,
        maxBuffer: 1 << 28
      });
      return [name, JSON.parse(stdout)];
    })
  );
  const security = new Map();
  for (const entry of state.security) {
    security.set(entry.name, new Set([...(security.get(entry.name) ?? []), entry.to]));
  }
  const recent = recentVersions({ base, lock, times, security, cut });
  console.log(`${names.length} packages changed version; ${recent.length} not proven old enough.`);
  if (recent.length > 0) {
    for (const entry of recent) {
      console.error(`${entry.name} ${entry.version}: published ${entry.published ?? "when?"}`);
    }
    throw new Error(
      "Versions published after the cutoff, or of unknown date, and no security fix."
    );
  }
}

function commandReport({ state, ref }) {
  if (!ref) throw new Error("report: which git ref to compare with?");
  const before = JSON.parse(gitShow(ref, "package.json"));
  const after = readJson("package.json");
  const security = new Map(state.security.map((entry) => [entry.name, entry]));
  const kindOf = (name, from, to) => {
    if (security.has(name) && security.get(name).to === to) return "security";
    if (!from || !to || !parts(from) || !parts(to)) return from ? "removed" : "added";
    return upgradeKind(from, to);
  };
  const changes = [];
  for (const section of ["dependencies", "devDependencies", "overrides"]) {
    const was = before[section] ?? {};
    const is = after[section] ?? {};
    for (const name of new Set([...Object.keys(was), ...Object.keys(is)])) {
      if (was[name] === is[name]) continue;
      const label = section === "overrides" ? `${name} (override)` : name;
      const kind =
        section === "overrides" && is[name] === undefined
          ? "override removed"
          : kindOf(name, was[name], is[name]);
      changes.push({ name: label, from: was[name], to: is[name], kind });
    }
  }
  const doctor = [DOCTOR.exec(before.scripts.doctor)?.[1], DOCTOR.exec(after.scripts.doctor)?.[1]];
  if (doctor[0] !== doctor[1]) {
    changes.push({
      name: "expo-doctor",
      from: doctor[0],
      to: doctor[1],
      kind: kindOf("expo-doctor", ...doctor)
    });
  }
  const node = [
    gitShow(ref, ".nvmrc")?.trim(),
    fs.readFileSync(path.join(ROOT, ".nvmrc"), "utf8").trim()
  ];
  if (node[0] !== node[1])
    changes.push({ name: "node", from: node[0], to: node[1], kind: kindOf("node", ...node) });
  const workflows = path.join(".github", "workflows");
  const actionsBefore = new Map();
  const actionsAfter = new Map();
  for (const file of fs.readdirSync(path.join(ROOT, workflows))) {
    for (const [repository, pin] of actionsOf(gitShow(ref, path.join(workflows, file)) ?? "")) {
      actionsBefore.set(repository, pin);
    }
    for (const [repository, pin] of actionsOf(
      fs.readFileSync(path.join(ROOT, workflows, file), "utf8")
    )) {
      actionsAfter.set(repository, pin);
    }
  }
  for (const [repository, pin] of actionsAfter) {
    const was = actionsBefore.get(repository);
    if (was && was.tag !== pin.tag)
      changes.push({ name: repository, from: was.tag, to: pin.tag, kind: "action" });
  }
  const ciNpm = [
    CI_NPM.exec(gitShow(ref, path.join(workflows, "ci.yml")) ?? "")?.[1],
    CI_NPM.exec(fs.readFileSync(path.join(ROOT, workflows, "ci.yml"), "utf8"))?.[1]
  ];
  if (ciNpm[0] !== ciNpm[1])
    changes.push({
      name: "npm (CI's npm 12)",
      from: ciNpm[0],
      to: ciNpm[1],
      kind: upgradeKind(...ciNpm)
    });

  const lockBefore = JSON.parse(gitShow(ref, "package-lock.json")).packages;
  const lockAfter = readJson("package-lock.json").packages;
  let transitive = 0;
  for (const [location, entry] of Object.entries(lockAfter)) {
    if (location === "" || !lockBefore[location]) continue;
    if (lockBefore[location].version !== entry.version) transitive++;
  }
  const directNames = new Set(changes.map((change) => change.name));
  for (const entry of state.security) {
    if (!directNames.has(entry.name) && !directNames.has(`${entry.name} (override)`)) {
      changes.push({ ...entry, kind: "security" });
    }
  }
  const tables = reportTables({ changes, notApplied: state.notApplied });
  const notes = [];
  notes.push(
    `Lockfile: ${transitive} installed packages changed version (transitive ones included).`
  );
  if (state.security.length > 0) {
    const fixes = state.security.map(
      (entry) => `${entry.name} ${entry.to} (${entry.advisories.join(", ")})`
    );
    notes.push(`Security fixes: ${fixes.join("; ")}.`);
  }
  if (state.approvedScripts.length > 0) {
    notes.push(
      `Install scripts approved (allowScripts), to review: ${state.approvedScripts.join(", ")}.`
    );
  }
  process.stdout.write(tables + "\n" + notes.join("\n") + "\n");
}

async function main(argv) {
  const [command, ...rest] = argv;
  const option = (name) => {
    const at = rest.indexOf(name);
    return at === -1 ? undefined : rest[at + 1];
  };
  const today = option("--today");
  const stateFile = option("--state");
  const cut = cutoffs(today);
  // A day to come would let in what is published until then.
  if (today > new Date().toISOString().slice(0, 10)) throw new Error(`${today} is to come.`);
  if (command === "cutoffs") {
    console.log(`MINOR_CUTOFF=${cut.minor.toISOString()} MAJOR_CUTOFF=${cut.major.toISOString()}`);
    return;
  }
  if (!stateFile) throw new Error("--state <file> is required.");
  const state = readState(stateFile);
  const commands = {
    expo: commandExpo,
    packages: commandPackages,
    pin: commandPin,
    "overrides-drop": commandOverridesDrop,
    transitive: commandTransitive,
    "overrides-audit": commandOverridesAudit,
    "audit-status": commandAuditStatus,
    "allow-scripts": commandAllowScripts,
    actions: commandActions,
    node: commandNode,
    "verify-ages": commandVerifyAges,
    report: commandReport
  };
  const run = commands[command];
  if (!run) throw new Error(`Unknown command: ${command}`);
  const positional = rest.filter(
    (arg, i) => !arg.startsWith("--") && !rest[i - 1]?.startsWith("--")
  );
  await run({ cut, state, ref: positional[0] });
  writeState(stateFile, state);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = {
  WAIT_DAYS,
  HELD,
  SAME_VERSION,
  FOLLOWERS,
  cutoffs,
  compareVersions,
  isMajorUpgrade,
  upgradeKind,
  candidates,
  pickVersion,
  peerConflict,
  packageName,
  registryName,
  commonVersion,
  followedVersion,
  pickActionTag,
  pickNode,
  pickSecurityFix,
  overrideKey,
  semverLine,
  transitiveNames,
  recentVersions,
  notargetPackage,
  parseAudit,
  moveAction,
  actionsOf,
  reportTables
};
