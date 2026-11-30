// Prepares a checkout for the F-Droid build of the Android app (APP_DISTRIBUTION=fdroid,
// app.config.ts): F-Droid builds every app from source, with no proprietary code. Run once, after
// the dependencies are installed without their downloaded binaries and before `expo prebuild`:
//
//   EXPO_PUBLIC_SKIP_POSTINSTALL=1 npm ci
//   node scripts/fdroid-prepare.js --firebase-stub <checkout of firebase-stubs>
//   scripts/fdroid-build-breez.sh <checkout of breez/spark-sdk> <abi>...
//
// What it changes, in node_modules and package.json only, never in git:
// - Breez SDK's passkeys: no `credentials-play-services-auth` (Google Play services), through which
//   Android 13 and below reach a passkey provider; from Android 14, Credential Manager reaches the
//   providers itself (the F-Droid build's lowest version, app.config.ts);
// - expo-notifications: Firebase Cloud Messaging replaced by firebase-stubs (Apache 2.0, the stub
//   F-Droid's recipes give expo-notifications): the Android app receives no push (app.config.ts,
//   expo-notifications), only shows its own notices;
// - expo-application: no Google Play's install referrer, which the app never asks;
// - Expo's modules built from their sources, not from the AARs they ship (`local-maven-repo`);
// - expo-camera's Android code removed: the apps' camera is VisionCamera's, expo-camera is the web
//   app's only (package.json `expo.autolinking`);
// - expo-updates' embedded manifest the same for every build of a commit (reproducible builds);
// then it fails if any Android build file of node_modules still names a Google library. Every change
// expects the text it changes exactly as the pinned versions ship it: an upgrade that moves it
// fails here, never builds with Google code left in.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const MODULES = path.join(ROOT, "node_modules");

/** firebase-stubs' commit, as F-Droid's srclib `firebase-stub` pins it for expo-notifications. */
const FIREBASE_STUB_COMMIT = "ce90a956aacda17a85c60577ee443aeb83d876ef";

/**
 * The sources of the Breez SDK's native library (scripts/fdroid-build-breez.sh): breez/spark-sdk
 * at the tag of the installed package's version, by its commit (the F-Droid recipe's srclib
 * `breez-spark-sdk`), so that a moved tag builds nothing else.
 */
const BREEZ_SDK_SOURCE = { tag: "0.28.4", commit: "a273276885f94cdc52366b9c85993648cd1d7445" };

/** Coordinates of Google's proprietary Android libraries, as a build file names them. */
const GOOGLE_LIBRARIES =
  /com\.google\.android\.gms|com\.google\.firebase|com\.google\.mlkit|com\.google\.android\.play|play-services|com\.android\.installreferrer/;

/** Written once the checkout is prepared: a second run would find nothing to change, and fail. */
const PREPARED_MARK = path.join(MODULES, ".fdroid-prepared");

/** `text` with `from`, found exactly once, replaced by `to`. Throws otherwise, naming `label`. */
function replaceOnce(text, from, to, label) {
  const first = text.indexOf(from);
  if (first === -1 || text.indexOf(from, first + from.length) !== -1) {
    throw new Error(`${label}: the expected text is not there exactly once.`);
  }
  return text.slice(0, first) + to + text.slice(first + from.length);
}

/** Breez SDK's build.gradle without Google Play services' passkey provider. */
function patchBreezGradle(text) {
  return replaceOnce(
    text,
    '  implementation "androidx.credentials:credentials-play-services-auth:1.3.0"\n',
    "",
    "Breez SDK's build.gradle"
  );
}

/** expo-notifications' build.gradle without Firebase Cloud Messaging. */
function patchNotificationsGradle(text) {
  return replaceOnce(
    text,
    '  // release notes in https://firebase.google.com/support/release-notes/android - cmd + f "Cloud Messaging version"\n' +
      "  implementation 'com.google.firebase:firebase-messaging:25.0.1'\n",
    "",
    "expo-notifications' build.gradle"
  );
}

/** expo-application's build.gradle without Google Play's install referrer. */
function patchApplicationGradle(text) {
  return replaceOnce(
    text,
    "  implementation 'com.android.installreferrer:installreferrer:2.2'\n",
    "",
    "expo-application's build.gradle"
  );
}

/**
 * expo-application's module without Google Play's install referrer: `getInstallReferrerAsync`
 * rejects as on a device without the Play Store (FEATURE_NOT_SUPPORTED).
 */
function patchApplicationModule(text) {
  const label = "expo-application's ApplicationModule.kt";
  let patched = replaceOnce(
    text,
    "import com.android.installreferrer.api.InstallReferrerClient\n" +
      "import com.android.installreferrer.api.InstallReferrerStateListener\n",
    "",
    label
  );
  const start =
    "  suspend fun getInstallReferrerAsync(): String = suspendCancellableCoroutine { continuation ->\n";
  const end = "    referrerClient.startConnection(listener)\n  }\n";
  const from = patched.indexOf(start);
  const to = patched.indexOf(end, from);
  if (from === -1 || to === -1 || patched.indexOf(start, from + 1) !== -1) {
    throw new Error(`${label}: getInstallReferrerAsync is not as expected.`);
  }
  patched =
    patched.slice(0, from) +
    "  suspend fun getInstallReferrerAsync(): String =\n" +
    "    throw ApplicationInstallReferrerUnavailableException()\n" +
    patched.slice(to + end.length);
  if (
    /com\.android\.installreferrer|InstallReferrerClient|InstallReferrerStateListener/.test(patched)
  ) {
    throw new Error(`${label}: the install referrer is still used.`);
  }
  return patched;
}

/**
 * expo-updates' embedded manifest (assets/app.manifest) made the same for every build of a commit:
 * it holds a random id and the time of the build, which would make no two builds the same
 * (reproducible builds). The commit's time (SOURCE_DATE_EPOCH, which fdroidserver sets) instead,
 * and an id derived from it in a UUID's form, which expo-updates reads (EmbeddedUpdate.kt). The
 * production app's updates are off (app.config.ts): neither value is used.
 */
function patchUpdatesManifest(text) {
  return replaceOnce(
    text,
    "    const manifest = {\n" +
      "        id: _crypto().default.randomUUID(),\n" +
      "        commitTime: new Date().getTime(),\n",
    "    // The F-Droid build (scripts/fdroid-prepare.js): the same for every build of a commit.\n" +
      "    const sourceDateEpoch = process.env.SOURCE_DATE_EPOCH;\n" +
      "    if (!/^\\d+$/.test(sourceDateEpoch || '')) {\n" +
      "        throw new Error('SOURCE_DATE_EPOCH is required for the F-Droid build.');\n" +
      "    }\n" +
      "    const sourceDigest = _crypto().default.createHash('sha256').update(`expo-updates embedded manifest ${sourceDateEpoch}`).digest('hex');\n" +
      "    const manifest = {\n" +
      "        id: `${sourceDigest.slice(0, 8)}-${sourceDigest.slice(8, 12)}-4${sourceDigest.slice(13, 16)}-8${sourceDigest.slice(17, 20)}-${sourceDigest.slice(20, 32)}`,\n" +
      "        commitTime: Number(sourceDateEpoch) * 1000,\n",
    "expo-updates' createManifestForBuildAsync.js"
  );
}

/** package.json with every Expo module built from its sources on Android. */
function patchPackageJson(text) {
  const pkg = JSON.parse(text);
  const android = (((pkg.expo ??= {}).autolinking ??= {}).android ??= {});
  if (android.buildFromSource !== undefined) {
    throw new Error("package.json: expo.autolinking.android.buildFromSource is already set.");
  }
  android.buildFromSource = [".*"];
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

/**
 * Removes the `local-maven-repo` of every package under `modules` (a node_modules folder): the
 * AARs an Expo module ships, built elsewhere. Only folders are packages: node_modules also holds
 * files (`.package-lock.json`).
 */
function removeLocalMavenRepos(modules) {
  const packages = [];
  for (const entry of fs.readdirSync(modules, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith("@")) {
      for (const scoped of fs.readdirSync(path.join(modules, entry.name), {
        withFileTypes: true
      })) {
        if (scoped.isDirectory()) packages.push(path.join(modules, entry.name, scoped.name));
      }
    } else {
      packages.push(path.join(modules, entry.name));
    }
  }
  for (const dir of packages) {
    fs.rmSync(path.join(dir, "local-maven-repo"), { recursive: true, force: true });
  }
}

/** Every Android build file under `dir`, as paths. */
function androidBuildFiles(dir) {
  const found = [];
  const walk = (current, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        // Packages and their android/ folders sit a few levels down; examples and tests are not built.
        if (depth < 6 && !/^(example|examples|__tests__|test|tests|ios|\.git)$/.test(entry.name)) {
          walk(full, depth + 1);
        }
      } else if (
        /^build\.gradle(\.kts)?$/.test(entry.name) &&
        full.includes(`${path.sep}android`)
      ) {
        found.push(full);
      }
    }
  };
  walk(dir, 0);
  return found;
}

/** The Android build files under `dir` that still name a Google library, with the line. */
function googleLibrariesLeft(dir) {
  const left = [];
  for (const file of androidBuildFiles(dir)) {
    fs.readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, index) => {
        if (GOOGLE_LIBRARIES.test(line)) {
          left.push(`${path.relative(ROOT, file)}:${index + 1}: ${line.trim()}`);
        }
      });
  }
  return left;
}

function edit(file, patch) {
  fs.writeFileSync(file, patch(fs.readFileSync(file, "utf8")));
}

function argument(name) {
  const index = process.argv.indexOf(name);
  const value = index === -1 ? undefined : process.argv[index + 1];
  if (!value) throw new Error(`${name} <path> is required.`);
  return path.resolve(value);
}

function main() {
  const stub = argument("--firebase-stub");
  if (fs.existsSync(PREPARED_MARK)) {
    throw new Error("This checkout is prepared already: install the dependencies again first.");
  }
  const stubCommit = execFileSync("git", ["-C", stub, "rev-parse", "HEAD"], {
    encoding: "utf8"
  }).trim();
  if (stubCommit !== FIREBASE_STUB_COMMIT) {
    throw new Error(`firebase-stubs is at ${stubCommit}, expected ${FIREBASE_STUB_COMMIT}.`);
  }

  const breez = path.join(MODULES, "@breeztech", "breez-sdk-spark-react-native", "android");
  // Its postinstall downloads the SDK's library, built elsewhere: F-Droid builds it from source
  // (scripts/fdroid-build-breez.sh).
  if (fs.existsSync(path.join(breez, "src", "main", "jniLibs"))) {
    throw new Error(
      "Breez SDK's downloaded library is there: install with EXPO_PUBLIC_SKIP_POSTINSTALL=1."
    );
  }
  edit(path.join(breez, "build.gradle"), patchBreezGradle);

  const notifications = path.join(MODULES, "expo-notifications", "android");
  edit(path.join(notifications, "build.gradle"), patchNotificationsGradle);
  fs.cpSync(path.join(stub, "firebase-messaging", "src"), path.join(notifications, "src"), {
    recursive: true,
    errorOnExist: true,
    force: false
  });

  const application = path.join(MODULES, "expo-application", "android");
  edit(path.join(application, "build.gradle"), patchApplicationGradle);
  edit(
    path.join(
      application,
      "src",
      "main",
      "java",
      "expo",
      "modules",
      "application",
      "ApplicationModule.kt"
    ),
    patchApplicationModule
  );

  edit(
    path.join(MODULES, "expo-updates", "utils", "build", "createManifestForBuildAsync.js"),
    patchUpdatesManifest
  );

  edit(path.join(ROOT, "package.json"), patchPackageJson);
  removeLocalMavenRepos(MODULES);

  fs.rmSync(path.join(MODULES, "expo-camera", "android"), { recursive: true, force: true });

  const left = googleLibrariesLeft(MODULES);
  if (left.length > 0) {
    throw new Error(`Google libraries are still named:\n${left.join("\n")}`);
  }
  fs.writeFileSync(PREPARED_MARK, `${FIREBASE_STUB_COMMIT}\n`);
  console.error("The checkout is ready for the F-Droid build.");
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

module.exports = {
  BREEZ_SDK_SOURCE,
  FIREBASE_STUB_COMMIT,
  googleLibrariesLeft,
  patchApplicationGradle,
  patchApplicationModule,
  patchBreezGradle,
  patchNotificationsGradle,
  patchPackageJson,
  patchUpdatesManifest,
  removeLocalMavenRepos,
  replaceOnce
};
