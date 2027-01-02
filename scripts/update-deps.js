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
// Nor a deprecated version (npm's `deprecated`, any truthy value, read from the registry, never
// from the lockfile): its author tells not to use it, often because it is broken or unsafe. The
// newest version that is not deprecated and has waited is taken instead, and the deprecated one
// is named in Not applied with its author's notice. A deprecated package is replaced, not
// updated: a deprecated version in place is never moved to another deprecated version, but by a
// security fix of its own line under the very same notice when that line has no other fix. Every
// deprecated package of the app is listed in the report's To replace. A version's notice is
// written by a third party: it is shown as plain text only (noticeText()).
//
//   node scripts/update-deps.js <command> --today YYYY-MM-DD --state <file> [argument]
//
//   cutoffs        prints `MINOR_CUTOFF=… MAJOR_CUTOFF=…` (ISO dates, for npm's --before)
//   expo           sets `expo` to the version to install (a new SDK as a new major)
//   packages       sets the other direct dependencies, but the ones the installed expo's list
//                  (bundledNativeModules.json) names, and expo-doctor, to the versions to install
//   pin            pins each direct dependency to the exact version installed
//   overrides-drop takes package.json's overrides out, kept in the state file
//   transitive     moves the packages of the tree within their ranges (`npm update --before`),
//                  but the new majors that have not waited 14 days
//   overrides-audit pins with an override each package `npm audit` still finds vulnerable, on
//                  the fixed release of its major (never a major its dependents do not accept)
//   audit-status   lists what `npm audit` still finds; fails when the audit itself fails
//   allow-scripts <ref> approves each install script of the lockfile, at its version, but those
//                  of the packages <ref> already had unapproved, whatever their new version
//   actions        moves each SHA-pinned GitHub Action to the commit of its tag to install
//   node           moves Node.js (.nvmrc, eas.json, the EAS workflows)
//   verify-ages <ref> fails on a version of the lockfile that is not <ref>'s, published after its
//                  cutoff (a new major's: 14 days), and no security fix; or deprecated, and no
//                  version of that package was under the same notice in <ref>, unless the
//                  environment's DEPS_ACCEPT_DEPRECATED ("name@version name@version") accepts it
//                  by hand. Lists the lockfile's deprecated packages for the report.
//   report <ref>   prints the pull request's tables: what changed since <ref>, what was not
//                  applied, what to replace (deprecated), and the deprecated versions accepted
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
 * Deprecated ones included.
 */
function publishedVersions(time, versions) {
  const listed = versions ? new Set(versions) : null;
  return Object.entries(time ?? {}).filter(
    ([version]) => parts(version) !== null && (!listed || listed.has(version))
  );
}

/**
 * The versions of `time` that may be installed: served (publishedVersions()) and not deprecated
 * (`deprecated`: version → npm's `deprecated`, when it is given).
 */
function served(time, versions, deprecated) {
  return publishedVersions(time, versions).filter(([version]) => !deprecated?.[version]);
}

/**
 * The author's notice of a deprecated version (npm's `deprecated`, a truthy value), as shown:
 * plain text on one line, its backticks made quotes, so that it stays inside the code span the
 * report puts it in (no mention, link nor HTML rendered); 200 characters at most.
 */
function noticeText(deprecated) {
  const text =
    typeof deprecated === "string"
      ? deprecated
          .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
          .replace(/`/g, "'")
          .replace(/\s+/g, " ")
          .trim()
      : "";
  if (text === "") return "no reason given";
  const characters = Array.from(text);
  return characters.length > 200 ? `${characters.slice(0, 200).join("").trimEnd()}…` : text;
}

/** Not applied's reason for a deprecated version. */
function deprecatedReason(deprecated) {
  return `deprecated: \`${noticeText(deprecated)}\``;
}

/**
 * Whether two versions are deprecated under the same notice: the very same string, as their
 * author wrote it (a line at its end of life, not one release flagged as broken).
 */
function sameNotice(a, b) {
  return typeof a === "string" && a !== "" && a === b;
}

/**
 * The deprecated versions of a package from the output of
 * `npm view "<name>@>=0.0.0" name version deprecated --json`: version → npm's `deprecated`, the
 * deprecated ones only. npm prints an array for several versions, one object for one, nothing for
 * none; anything else (an error) throws, a failed read is never "not deprecated".
 */
function parseDeprecations(output) {
  if (output.trim() === "") return {};
  const parsed = JSON.parse(output);
  const deprecated = {};
  for (const entry of Array.isArray(parsed) ? parsed : [parsed]) {
    if (typeof entry?.version !== "string") {
      throw new Error(`npm view printed no version: ${JSON.stringify(entry).slice(0, 200)}`);
    }
    if (entry.deprecated) deprecated[entry.version] = entry.deprecated;
  }
  return deprecated;
}

/**
 * One version's registry data from the output of
 * `npm view "<name>@<version>" name version time deprecated dist-tags.latest --json`: the
 * package's `time`, that version's `deprecated`, the `latest` tag.
 */
function parseVersionView(output, version) {
  const parsed = output.trim() === "" ? null : JSON.parse(output);
  const entry = Array.isArray(parsed) ? parsed.find((item) => item?.version === version) : parsed;
  if (entry?.version !== version) throw new Error(`npm view printed no ${version}.`);
  return {
    time: entry.time ?? {},
    deprecated: entry.deprecated,
    latest: entry["dist-tags.latest"]
  };
}

/**
 * The version to install instead of a deprecated package: `latest` when it is stable, known not
 * to be deprecated (`supported(version)`), and above every version installed; else null.
 */
function supportedVersion({ latest, installed, supported }) {
  if (!parts(latest) || !supported(latest)) return null;
  return installed.every((version) => !parts(version) || compareVersions(latest, version) > 0)
    ? latest
    : null;
}

/**
 * The versions of a package that are upgrades of `current`, newest first: served (served(), so
 * never a deprecated one), never past `latest` (the registry's `latest` tag), each with its kind
 * and whether it has waited long enough at `cut` (cutoffs()).
 */
function candidates({ current, time, versions, latest, cut, deprecated }) {
  return served(time, versions, deprecated)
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
 * The version of a package to install: the newest candidate (candidates(), never deprecated) that
 * has waited long enough and that `blockedBy(version)` does not refuse (a reason, or null), else
 * `current`, deprecated or not. Also what was not applied: the newest version still too recent,
 * the newest refused and the newest deprecated (`deprecated`: version → npm's `deprecated`), each
 * above the chosen one.
 */
function pickVersion({ current, time, versions, latest, cut, deprecated, blockedBy = () => null }) {
  const notApplied = [];
  let tooRecent = null;
  let refused = null;
  let chosen = null;
  // A stable version past `latest` (Expo's next SDK, tagged `next`): never taken, but named.
  const ahead = latest
    ? served(time, versions, deprecated)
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
  for (const candidate of candidates({ current, time, versions, latest, cut, deprecated })) {
    if (!candidate.oldEnough) {
      tooRecent ??= candidate;
      continue;
    }
    const reason = blockedBy(candidate.version);
    if (reason) {
      refused ??= { ...candidate, reason };
      continue;
    }
    chosen = candidate;
    break;
  }
  if (tooRecent) notApplied.push(tooRecentEntry(tooRecent));
  if (refused) notApplied.push(refusedEntry(refused));
  const version = chosen?.version ?? current;
  const skipped = publishedVersions(time, versions)
    .map(([candidate]) => candidate)
    .filter((candidate) => deprecated?.[candidate])
    .filter((candidate) => compareVersions(candidate, version) > 0)
    .filter((candidate) => !latest || compareVersions(candidate, latest) <= 0)
    .sort((a, b) => compareVersions(b, a))[0];
  if (skipped) {
    notApplied.push({
      version: skipped,
      kind: upgradeKind(current, skipped),
      reason: deprecatedReason(deprecated[skipped])
    });
  }
  return { version, kind: chosen?.kind ?? null, notApplied };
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
 * to that version and its manifest, which then stand for the lockfile's. A range on a package of
 * `lifted` (liftedNames()) does not count, the version's own or a dependent's: npm gives every
 * package of the tree the direct dependency's version, whatever their range.
 */
function peerConflict({ name, version, peers = {}, tree, planned, satisfies, lifted = new Set() }) {
  const installed = (dependency) =>
    planned.get(dependency)?.version ?? tree[`node_modules/${dependency}`]?.version;
  for (const [peer, range] of Object.entries(peers)) {
    if (lifted.has(peer)) continue;
    const have = installed(peer);
    if (have === undefined) continue; // npm installs a missing peer itself, or it is optional.
    if (!satisfies(have, range)) {
      return `needs ${peer} ${range}, the tree has ${have}`;
    }
  }
  if (lifted.has(name)) return null;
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
 * The packages that package.json's overrides give the direct dependency's own version
 * (`"name": "$name"`): npm installs that version even where a range of the tree refuses it
 * (dependencies.test.ts).
 */
function liftedNames(overrides = {}) {
  return new Set(
    Object.entries(overrides)
      .filter(([name, spec]) => spec === `$${name}`)
      .map(([name]) => name)
  );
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
 * one package.json's devEngines accepts), the newest release that has waited long enough or,
 * newer still, the newest security release. Also the newest release of a later major that has
 * waited long enough, which the update does not install by itself.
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
        "package.json's devEngines accepts the current major only (dependencies.test.ts): a new " +
        "major moves it and .nvmrc, by hand"
    });
  }
  return { version, reason, notApplied };
}

/**
 * The fix of a vulnerable copy of a package (`installed`) for `npm audit`'s advisories: a version
 * (`time`, served()) above it, of its major (what its dependents accept), outside every vulnerable
 * range. The newest that has waited long enough; else, as a security fix, the oldest safe one (the
 * fix itself, never a release that came after it and has not waited). Never a deprecated version
 * (`deprecated`: version → npm's `deprecated`), but when its major has no other fix and `installed`
 * is deprecated under the very same notice (sameNotice()): a line at its end of life still gets
 * its own security fixes. `fix` is null when its major has none; `elsewhere` is then the first
 * safe version of a later major, which the update does not force on the dependents, never a
 * deprecated one; `deprecatedFix` the fix of its major left out for being deprecated, if any.
 */
function pickSecurityFix({
  installed,
  vulnerableRanges,
  time,
  versions,
  latest,
  cut,
  deprecated,
  satisfies
}) {
  const fixes = publishedVersions(time, versions)
    .filter(([version]) => compareVersions(version, installed) > 0)
    .filter(([version]) => !latest || compareVersions(version, latest) <= 0)
    .filter(([version]) => vulnerableRanges.every((range) => !satisfies(version, range)))
    .map(([version, published]) => ({ version, published }))
    .sort((a, b) => compareVersions(b.version, a.version));
  const pick = (list) => list.find((entry) => new Date(entry.published) < cut.minor) ?? list.at(-1);
  const safe = fixes.filter((entry) => !deprecated?.[entry.version]);
  const line = safe.filter((entry) => !isMajorUpgrade(installed, entry.version));
  if (line.length > 0) return { fix: pick(line).version, elsewhere: null };
  const deprecatedLine = fixes.filter(
    (entry) => deprecated?.[entry.version] && !isMajorUpgrade(installed, entry.version)
  );
  const sameLine = deprecatedLine.filter((entry) =>
    sameNotice(deprecated?.[installed], deprecated[entry.version])
  );
  if (sameLine.length > 0) return { fix: pick(sameLine).version, elsewhere: null };
  const result = { fix: null, elsewhere: safe.at(-1)?.version ?? null };
  if (deprecatedLine.length > 0) {
    const { version } = pick(deprecatedLine);
    result.deprecatedFix = { version, notice: deprecated[version] };
  }
  return result;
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

/**
 * Whether `version` is a new major of a package whose installed versions were `earlier`: of none of
 * their lines. A package the tree did not have is no upgrade; a pre-release tells nothing.
 */
function isNewMajor(earlier, version) {
  return (
    earlier.length > 0 &&
    [version, ...earlier].every(parts) &&
    earlier.every((from) => isMajorUpgrade(from, version))
  );
}

/** The versions of each package of a lockfile's `pairs` (registryPairs): name → versions. */
function versionsByName(pairs) {
  const versions = new Map();
  for (const { name, version } of pairs.values()) {
    versions.set(name, [...(versions.get(name) ?? []), version]);
  }
  return versions;
}

/**
 * The packages `npm update` must leave as they are, by the names the tree installs them under, for
 * the tree to hold no new major that has not waited: `after` and `before` are the lockfile's
 * packages with and without the update, `recent` the registry names of those majors. Each one, and
 * whatever moved to a version that refuses the versions `before` had, up to direct ones.
 */
function namesToHold({ before, after, recent, satisfies }) {
  const earlier = versionsByName(registryPairs(before));
  const held = new Set();
  const queue = Object.entries(after)
    .filter(([location, entry]) => location && recent.has(registryName(location, entry)))
    .map(([location, entry]) => ({
      name: packageName(location),
      registry: registryName(location, entry)
    }));
  while (queue.length > 0) {
    const { name, registry } = queue.pop();
    if (held.has(name)) continue;
    held.add(name);
    for (const [location, entry] of Object.entries(after)) {
      const range = entry.dependencies?.[name] ?? entry.peerDependencies?.[name];
      if (!location || !range || before[location]?.version === entry.version) continue;
      if ((earlier.get(registry) ?? []).some((version) => satisfies(version, range))) continue;
      queue.push({ name: packageName(location), registry: registryName(location, entry) });
    }
  }
  return [...held].sort();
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

/** A package's version as DEPS_ACCEPT_DEPRECATED names it: "name@version". */
const pairKey = ({ name, version }) => `${name}@${version}`;

/**
 * The copies of the lockfile's packages (`tree`) that come from npm's registry: location → their
 * registry name (registryName()) and version.
 */
function registryPairs(tree) {
  return new Map(
    Object.entries(tree)
      .filter(([location, entry]) => location !== "" && !entry.link)
      .filter(([, entry]) => /^https:\/\/registry\.npmjs\.org\//.test(entry.resolved ?? ""))
      .map(([location, entry]) => [
        location,
        { name: registryName(location, entry), version: entry.version }
      ])
  );
}

/**
 * The deprecated versions the update brought into the lockfile (`after`, the lockfile's packages,
 * against `before`, <ref>'s; `deprecations`: "name@version" → npm's `deprecated`): a registry
 * name and version that `before` has nowhere (a copy only moved is none). One fails the check
 * (`failing`) unless `before` had a version of that package under the same notice (sameNotice():
 * npm installs it only when its dependents' ranges leave nothing else), or `accepted`
 * ("name@version" set by hand) lets it in (`accepted`). `unused`: the accepted ones that name no
 * deprecated version the update brought.
 */
function deprecatedArrivals({ before, after, deprecations, accepted = new Set() }) {
  const basePairs = [...registryPairs(before).values()];
  const known = new Set(basePairs.map(pairKey));
  const arrived = new Map();
  for (const pair of registryPairs(after).values()) {
    const key = pairKey(pair);
    if (!known.has(key) && deprecations.get(key)) arrived.set(key, pair);
  }
  const failing = [];
  const acceptedByHand = [];
  for (const [key, { name, version }] of [...arrived].sort(([a], [b]) => a.localeCompare(b))) {
    const notice = deprecations.get(key);
    const already = basePairs.some(
      (pair) => pair.name === name && sameNotice(deprecations.get(pairKey(pair)), notice)
    );
    if (already) continue;
    (accepted.has(key) ? acceptedByHand : failing).push({ name, version, notice });
  }
  const unused = [...accepted].filter((key) => !arrived.has(key)).sort();
  return { failing, accepted: acceptedByHand, unused };
}

/** DEPS_ACCEPT_DEPRECATED's "name@version name@version" (scoped names too), as a set. */
function parseAccepted(text) {
  const accepted = new Set();
  for (const token of (text ?? "").split(/[\s,]+/).filter(Boolean)) {
    const at = token.lastIndexOf("@");
    if (at <= 0 || at === token.length - 1) {
      throw new Error(`DEPS_ACCEPT_DEPRECATED: ${token} is not name@version.`);
    }
    accepted.add(token);
  }
  return accepted;
}

/**
 * The location Node.js resolves `name` to from the package at `from` (a lockfile location, "" for
 * the app): its own node_modules first, then each enclosing one's. Null when the tree has none.
 */
function resolveFrom(tree, from, name) {
  const location = from === "" ? `node_modules/${name}` : `${from}/node_modules/${name}`;
  if (tree[location]) return location;
  if (from === "") return null;
  const at = from.lastIndexOf("/node_modules/");
  return resolveFrom(tree, at === -1 ? "" : from.slice(0, at), name);
}

/**
 * The packages of the lockfile (`tree`) that use the copy at `location`: they declare it in their
 * `dependencies` or `optionalDependencies` (the app, "the app", in any section) and resolve to
 * that copy. Each by its registry name.
 */
function usersOf(tree, location) {
  const installed = packageName(location);
  const users = [];
  for (const [from, entry] of Object.entries(tree)) {
    if (entry.link) continue;
    const sections =
      from === ""
        ? ["dependencies", "devDependencies", "optionalDependencies"]
        : ["dependencies", "optionalDependencies"];
    if (!sections.some((section) => entry[section]?.[installed] !== undefined)) continue;
    if (resolveFrom(tree, from, installed) !== location) continue;
    if (from === "") users.push("the app");
    else users.push(entry.name ?? (from.includes("node_modules/") ? packageName(from) : from));
  }
  return users;
}

/** The users To replace names, the others counted ("+3"). */
const MAX_USERS = 5;

/**
 * The deprecated packages of the lockfile (`tree`; `deprecations`: "name@version" → npm's
 * `deprecated`; `latest`: registry name → its `latest` tag), one entry each: its deprecated
 * versions installed (newest first), who uses them (usersOf(), the app first), the version to
 * install instead (supportedVersion(), once `deprecations` tells that version is not deprecated)
 * and each distinct notice.
 */
function toReplaceList({ tree, deprecations, latest }) {
  const packages = new Map();
  for (const [location, pair] of registryPairs(tree)) {
    if (!deprecations.get(pairKey(pair))) continue;
    const found = packages.get(pair.name) ?? { versions: new Set(), locations: [] };
    found.versions.add(pair.version);
    found.locations.push(location);
    packages.set(pair.name, found);
  }
  const newestFirst = (a, b) => (parts(a) && parts(b) ? compareVersions(b, a) : b.localeCompare(a));
  const appFirst = (a, b) => (a === "the app" ? -1 : b === "the app" ? 1 : a.localeCompare(b));
  return [...packages]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, { versions, locations }]) => {
      const installed = [...versions].sort(newestFirst);
      const users = [...new Set(locations.flatMap((location) => usersOf(tree, location)))].sort(
        appFirst
      );
      const shown =
        users.length > MAX_USERS
          ? [...users.slice(0, MAX_USERS), `+${users.length - MAX_USERS}`]
          : users;
      const deprecation = (version) => deprecations.get(pairKey({ name, version }));
      return {
        name,
        installed,
        usedBy: shown.join(", ") || "—",
        supported: supportedVersion({
          latest: latest.get(name),
          installed,
          supported: (version) =>
            deprecations.has(pairKey({ name, version })) && !deprecation(version)
        }),
        notices: [...new Set(installed.map(deprecation))]
      };
    });
}

/**
 * The pull request's tables (Markdown): `changes` ({ name, from, to, kind }), `notApplied`
 * ({ name, version, reason }) and `toReplace` (toReplaceList()'s), each sorted by name. A
 * deprecation's notice is a third party's text: in a code span (noticeText()), never rendered.
 */
function reportTables({ changes, notApplied, toReplace = [] }) {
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
  lines.push("", "### To replace", "");
  if (toReplace.length === 0) {
    lines.push("Nothing.");
  } else {
    lines.push(
      "| Package | Installed | Used by | Supported version | Author's notice |",
      "| --- | --- | --- | --- | --- |"
    );
    for (const entry of [...toReplace].sort(byName)) {
      const notices = entry.notices.map((notice) => `\`${noticeText(notice)}\``).join(" ");
      lines.push(
        `| ${cell(entry.name)} | ${cell(entry.installed.join(", "))} | ${cell(entry.usedBy)} | ` +
          `${cell(entry.supported ?? "none")} | ${cell(notices)} |`
      );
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
  return {
    notApplied: [],
    security: [],
    approvedScripts: [],
    droppedOverrides: {},
    toReplace: [],
    acceptedDeprecated: [],
    ...(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {})
  };
}

function writeState(file, state) {
  fs.writeFileSync(file, JSON.stringify(state, null, 2) + "\n");
}

/** `npm view <spec> [fields] --json`'s output (npm's registry, configuration and credentials). */
function npmViewText(spec, fields = []) {
  return execFileSync("npm", ["view", spec, ...fields, "--json"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "inherit"]
  });
}

/** `npm view <spec> [fields] --json`, parsed. */
function npmView(spec, fields = []) {
  const out = npmViewText(spec, fields);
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
 * tag (all three always set, so npm prints them as one object), and the deprecated versions
 * (version → npm's `deprecated`). The packument gives `deprecated` for `latest` only: each
 * stable version's comes from a range's view, which npm's cache serves from the same packument.
 */
function registryInfo(name) {
  const info = npmView(name, ["time", "dist-tags", "versions"]);
  return {
    time: info.time ?? {},
    versions: info.versions ?? [],
    latest: info["dist-tags"]?.latest,
    deprecated: parseDeprecations(npmViewText(`${name}@>=0.0.0`, ["name", "version", "deprecated"]))
  };
}

/**
 * To replace's entry for a deprecated version that the lockfile does not hold (expo-doctor), from
 * registryInfo()'s data; null when `version` is not deprecated.
 */
function replacementOf({ name, version, usedBy, latest, deprecated }) {
  if (!deprecated[version]) return null;
  return {
    name,
    installed: [version],
    usedBy,
    supported: supportedVersion({
      latest,
      installed: [version],
      supported: (candidate) => !deprecated[candidate]
    }),
    notices: [deprecated[version]]
  };
}

/** A version's whole manifest: npm prints a lone field's value unwrapped, so no field is asked. */
function manifestOf(name, version) {
  return npmView(`${name}@${version}`);
}

function commandExpo({ cut, state }) {
  const manifest = readJson("package.json");
  const current = manifest.dependencies.expo;
  const { time, versions, latest, deprecated } = registryInfo("expo");
  const picked = pickVersion({ current, time, versions, latest, cut, deprecated });
  for (const entry of picked.notApplied) state.notApplied.push({ name: "expo", ...entry });
  if (picked.version !== current) {
    manifest.dependencies.expo = picked.version;
    writePackageJson(manifest);
    console.log(`expo ${current} → ${picked.version} (${picked.kind})`);
    if (picked.kind === "major") {
      console.log("A new Expo SDK: follow its upgrade guide (native config, plugins).");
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
  const lifted = liftedNames(manifest.overrides);
  const conflict = (name, version) =>
    peerConflict({
      name,
      version,
      peers: manifestAt(name, version).peerDependencies,
      tree,
      planned,
      satisfies,
      lifted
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
    const { time, versions, latest, deprecated } = registryInfo(name);
    if (HELD[name]) {
      const newest = candidates({ current: spec, time, versions, latest, cut, deprecated }).find(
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
      deprecated,
      blockedBy: (version) => conflict(name, version)
    });
    found.set(name, { time, versions, latest, deprecated, picked });
    plan(name, picked.version);
  }

  // Packages published together: the newest version every one of them may take.
  for (const group of SAME_VERSION) {
    const members = group.filter((name) => found.has(name));
    if (members.length < 2) continue;
    const allowed = members.map((name) => {
      const { time, versions: served, latest, deprecated } = found.get(name);
      const { spec } = direct.get(name);
      const versions = candidates({
        current: spec,
        time,
        versions: served,
        latest,
        cut,
        deprecated
      })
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
    const { time, versions, latest, deprecated } = registryInfo("expo-doctor");
    const picked = pickVersion({ current: doctor, time, versions, latest, cut, deprecated });
    for (const entry of picked.notApplied) state.notApplied.push({ name: "expo-doctor", ...entry });
    // Run by npx, out of the lockfile: verify-ages does not see it.
    const replacement = replacementOf({
      name: "expo-doctor",
      version: picked.version,
      usedBy: "the app's doctor scripts",
      latest,
      deprecated
    });
    if (replacement) state.toReplace.push(replacement);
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
  let eligible = transitiveNames({ tree, direct, times, cut });
  const lockfile = fs.readFileSync(path.join(ROOT, "package-lock.json"));
  const base = registryPairs(tree);
  console.log(`${eligible.length} of ${names.length} packages of the tree may move.`);
  for (let attempt = 0; attempt < 50; attempt++) {
    const result = spawnSync(
      "npm",
      ["update", "--no-audit", "--no-fund", `--before=${cut.minor.toISOString()}`, ...eligible],
      { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 }
    );
    process.stdout.write(result.stdout);
    if (result.status === 0) {
      // npm has one cutoff for all: the new majors it let in after 7 days wait 14. The update is
      // done again without them, nor what needs them.
      const after = readJson("package-lock.json").packages;
      const recent = new Set(
        recentVersions({ base, lock: registryPairs(after), times, security: new Map(), cut })
          .filter(({ published }) => published !== null)
          .map(({ name }) => name)
      );
      const held = namesToHold({ before: tree, after, recent, satisfies: semverSatisfies() });
      const left = eligible.filter((name) => !held.includes(name));
      // What is left came with a direct dependency: verify-ages tells.
      if (left.length === eligible.length) return;
      console.log(`Left as they are, for new majors less than 14 days old: ${held.join(", ")}.`);
      eligible = left;
      fs.writeFileSync(path.join(ROOT, "package-lock.json"), lockfile);
      continue;
    }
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
    const { time, versions, latest, deprecated } = registryInfo(name);
    const section = manifest.dependencies?.[name]
      ? "dependencies"
      : manifest.devDependencies?.[name]
        ? "devDependencies"
        : null;
    for (const installed of vulnerable) {
      const { fix, elsewhere, deprecatedFix } = pickSecurityFix({
        installed,
        vulnerableRanges: ranges,
        time,
        versions,
        latest,
        cut,
        deprecated,
        satisfies
      });
      if (!fix) {
        const major = `a new major its dependents do not accept`;
        let reason = `${ids.join(", ")}: no fixed version`;
        if (deprecatedFix) {
          reason =
            `${ids.join(", ")}: fixed in ${deprecatedFix.version} only, which is ` +
            deprecatedReason(deprecatedFix.notice) +
            (elsewhere ? `; also fixed in ${elsewhere}, ${major}` : "");
        } else if (elsewhere) {
          reason = `${ids.join(", ")}: fixed in ${elsewhere} only, ${major}`;
        }
        state.notApplied.push({ name, version: installed, reason });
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

/** The packages of a lockfile (`packages`) that have an install script, as `name@version`. */
const installScripts = (packages) =>
  Object.entries(packages)
    .filter(([location, entry]) => location !== "" && entry.hasInstallScript)
    .map(([location, entry]) => `${packageName(location)}@${entry.version}`)
    .sort();

/**
 * The install scripts to approve: each of the lockfile's (`wanted`), but those of a package whose
 * script `base` (<ref>'s lockfile's) already had and package.json left unapproved (`approved`), at
 * its new version too: a script left so on purpose (dependencies.test.ts's UNAPPROVED_SCRIPTS,
 * which fails until the new version's script is compared). A package new to the tree, or a new
 * version of an approved one, is approved, for the report to name.
 */
function scriptsToApprove({ wanted, base, approved }) {
  const nameOf = (key) => key.slice(0, key.lastIndexOf("@"));
  const approvedNames = new Set([...approved].map(nameOf));
  const left = new Set(base.map(nameOf).filter((name) => !approvedNames.has(name)));
  return wanted.filter(
    (key) => approved.has(key) || (!base.includes(key) && !left.has(nameOf(key)))
  );
}

function commandAllowScripts({ state, ref }) {
  if (!ref) throw new Error("allow-scripts: which git ref to compare with?");
  const manifest = readJson("package.json");
  const wanted = installScripts(readJson("package-lock.json").packages);
  const base = installScripts(JSON.parse(gitShow(ref, "package-lock.json")).packages);
  const before = new Set(Object.keys(manifest.allowScripts ?? {}));
  const approve = scriptsToApprove({ wanted, base, approved: before });
  manifest.allowScripts = Object.fromEntries(approve.map((key) => [key, true]));
  state.approvedScripts = approve.filter((key) => !before.has(key));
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
 * `base`'s (the same) and were published after the cutoff, a new major's its own (`times`: registry
 * name → npm's `time`), but the security fixes (`security`: name → the versions installed as one);
 * and those whose publication is unknown (`published` null), which nothing proves old enough. The
 * update must have brought none.
 */
function recentVersions({ base, lock, times, security, cut }) {
  const recent = [];
  const earlier = versionsByName(base);
  for (const [location, { name, version }] of lock) {
    if (base.get(location)?.version === version) continue;
    if (security.get(name)?.has(version)) continue;
    const published = times.get(name)?.[version] ?? null;
    const limit = isNewMajor(earlier.get(name) ?? [], version) ? cut.major : cut.minor;
    if (published !== null && new Date(published) < limit) continue;
    recent.push({ name, version, published });
  }
  return recent;
}

/** Each name and version once. */
const uniquePairs = (pairs) => [...new Map(pairs.map((pair) => [pairKey(pair), pair])).values()];

async function commandVerifyAges({ cut, state, ref }) {
  if (!ref) throw new Error("verify-ages: which git ref to compare with?");
  const accepted = parseAccepted(process.env.DEPS_ACCEPT_DEPRECATED);
  const tree = readJson("package-lock.json").packages;
  const before = JSON.parse(gitShow(ref, "package-lock.json")).packages;
  const base = registryPairs(before);
  const lock = registryPairs(tree);
  const changed = new Set(
    [...lock].filter(([l, e]) => base.get(l)?.version !== e.version).map(([, e]) => e.name)
  );
  const run = promisify(execFile);
  const view = async ({ name, version }, fields) => {
    try {
      const { stdout } = await run("npm", ["view", `${name}@${version}`, ...fields, "--json"], {
        cwd: ROOT,
        maxBuffer: 1 << 28
      });
      return parseVersionView(stdout, version);
    } catch (error) {
      const reason = String(error.stderr || error.message)
        .trim()
        .split("\n")[0];
      throw new Error(`npm view ${name}@${version}: ${reason}`);
    }
  };
  const DEPRECATED = ["name", "version", "deprecated"];

  // Every version of the lockfile, changed or not: its package's time, its own deprecation (the
  // registry's, never the lockfile's, written at its install) and the `latest` tag.
  const pairs = uniquePairs([...lock.values()]);
  const views = await mapLimit(pairs, 16, (pair) =>
    view(pair, ["name", "version", "time", "deprecated", "dist-tags.latest"])
  );
  const times = new Map();
  const latest = new Map();
  const deprecations = new Map();
  pairs.forEach((pair, i) => {
    times.set(pair.name, views[i].time);
    latest.set(pair.name, views[i].latest);
    deprecations.set(pairKey(pair), views[i].deprecated);
  });
  // <ref>'s versions of a package a deprecated version arrived for: their notices. One that
  // cannot be read any more (unpublished) has no notice to share.
  const basePairs = [...base.values()];
  const baseKeys = new Set(basePairs.map(pairKey));
  const arrivedNames = new Set(
    pairs
      .filter((pair) => !baseKeys.has(pairKey(pair)) && deprecations.get(pairKey(pair)))
      .map((pair) => pair.name)
  );
  const earlier = uniquePairs(
    basePairs.filter((pair) => arrivedNames.has(pair.name) && !deprecations.has(pairKey(pair)))
  );
  await mapLimit(earlier, 16, async (pair) => {
    try {
      deprecations.set(pairKey(pair), (await view(pair, DEPRECATED)).deprecated);
    } catch {
      // Left unknown: never the same notice.
    }
  });
  // The `latest` of each deprecated package: whether it is not deprecated too.
  const deprecatedNames = new Set(
    pairs.filter((pair) => deprecations.get(pairKey(pair))).map((pair) => pair.name)
  );
  const tops = [...deprecatedNames]
    .map((name) => ({ name, version: latest.get(name) }))
    .filter((pair) => parts(pair.version) && !deprecations.has(pairKey(pair)));
  await mapLimit(tops, 16, async (pair) => {
    deprecations.set(pairKey(pair), (await view(pair, DEPRECATED)).deprecated);
  });

  const security = new Map();
  for (const entry of state.security) {
    security.set(entry.name, new Set([...(security.get(entry.name) ?? []), entry.to]));
  }
  const recent = recentVersions({ base, lock, times, security, cut });
  const arrivals = deprecatedArrivals({ before, after: tree, deprecations, accepted });
  for (const key of arrivals.unused) {
    console.warn(`DEPS_ACCEPT_DEPRECATED: ${key} is no deprecated version the update brought.`);
  }
  for (const { name, version, notice } of arrivals.accepted) {
    console.log(`${name} ${version}: deprecated, accepted by hand: ${noticeText(notice)}`);
  }
  state.acceptedDeprecated = arrivals.accepted;
  const toReplace = toReplaceList({ tree, deprecations, latest });
  // The entries of the packages out of the lockfile (expo-doctor) stay.
  const lockNames = new Set(pairs.map((pair) => pair.name));
  state.toReplace = [
    ...state.toReplace.filter((entry) => !lockNames.has(entry.name)),
    ...toReplace
  ];
  console.log(`${changed.size} packages changed version; ${recent.length} not proven old enough.`);
  console.log(
    `${toReplace.length} deprecated packages in the lockfile (To replace)` +
      (toReplace.length > 0 ? `: ${toReplace.map((entry) => entry.name).join(", ")}.` : ".")
  );
  const errors = [];
  if (recent.length > 0) {
    for (const entry of recent) {
      console.error(`${entry.name} ${entry.version}: published ${entry.published ?? "when?"}`);
    }
    errors.push("Versions published after the cutoff, or of unknown date, and no security fix.");
  }
  if (arrivals.failing.length > 0) {
    for (const { name, version, notice } of arrivals.failing) {
      console.error(`${name} ${version}: deprecated: ${noticeText(notice)}`);
    }
    errors.push(
      "Deprecated versions the update brought: replace what depends on them, or accept each by " +
        'hand, noted in the report: DEPS_ACCEPT_DEPRECATED="name@version name@version".'
    );
  }
  if (errors.length > 0) throw new Error(errors.join("\n"));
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
  const tables = reportTables({
    changes,
    notApplied: state.notApplied,
    toReplace: state.toReplace
  });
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
  if (state.acceptedDeprecated.length > 0) {
    const accepted = state.acceptedDeprecated.map(
      (entry) => `${entry.name} ${entry.version} (\`${noticeText(entry.notice)}\`)`
    );
    notes.push(`Deprecated versions accepted by hand: ${accepted.join("; ")}.`);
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
  liftedNames,
  packageName,
  registryName,
  commonVersion,
  followedVersion,
  pickActionTag,
  pickNode,
  pickSecurityFix,
  noticeText,
  parseDeprecations,
  parseVersionView,
  supportedVersion,
  overrideKey,
  semverLine,
  transitiveNames,
  namesToHold,
  recentVersions,
  registryPairs,
  deprecatedArrivals,
  parseAccepted,
  resolveFrom,
  usersOf,
  toReplaceList,
  notargetPackage,
  parseAudit,
  scriptsToApprove,
  moveAction,
  actionsOf,
  reportTables
};
