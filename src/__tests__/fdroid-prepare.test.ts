// scripts/fdroid-prepare.js: what it removes from the dependencies before the F-Droid build, on the
// files the pinned versions ship (node_modules), so that an upgrade that moves them fails here.

// Node's types are not loaded (tsconfig `types` only lists jest): only what this test needs.
declare const __dirname: string;
type SourceChanges = {
  removed: { file: string; sha256: string }[];
  rewritten: { file: string; sha256: string; text: string }[];
  edits: { file: string; from: string; to: string }[];
};
type PrepareScript = {
  EXPO_APPLICATION: SourceChanges;
  EXPO_NOTIFICATIONS: SourceChanges;
  STUB_MODULES: string[];
  googleCodeLeft(dir: string): string[];
  googleLibrariesLeft(dir: string): string[];
  patchBreezGradle(text: string): string;
  patchNotificationsModuleConfig(text: string): string;
  patchPackageJson(text: string): string;
  patchReactNativeGradleSettings(text: string): string;
  patchSources(dir: string, changes: SourceChanges, label: string): void;
  patchUpdatesManifest(text: string): string;
  removeLocalMavenRepos(modules: string): void;
  replaceOnce(text: string, from: string, to: string, label: string): string;
};
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const fs = jest.requireActual<{
  mkdtempSync(prefix: string): string;
  mkdirSync(dir: string, options: { recursive: true }): void;
  readFileSync(file: string, encoding: "utf8"): string;
  readdirSync(dir: string, options: { recursive: true }): string[];
  writeFileSync(file: string, content: string): void;
  appendFileSync(file: string, content: string): void;
  rmSync(path: string, options: { recursive: true; force: true }): void;
  existsSync(path: string): boolean;
  cpSync(from: string, to: string, options: { recursive: true }): void;
}>("fs");
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>("os");
const script = jest.requireActual<PrepareScript>("../../scripts/fdroid-prepare.js");

const ROOT = join(__dirname, "..", "..");
const read = (...segments: string[]) => fs.readFileSync(join(ROOT, ...segments), "utf8");

/** Lines naming one of Google's proprietary Android libraries. */
const GOOGLE = /com\.google\.android\.gms|com\.google\.firebase|play-services|installreferrer/;

/** Runs `check` on a copy of node_modules/<name>, removed afterwards. */
function withCopyOf(name: string, check: (dir: string) => void) {
  const dir = fs.mkdtempSync(join(tmpdir(), "fdroid-prepare-"));
  try {
    fs.cpSync(join(ROOT, "node_modules", name), join(dir, name), { recursive: true });
    check(join(dir, name));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** expo-notifications in `dir` as the F-Droid build has it. */
function prepareNotifications(dir: string) {
  script.patchSources(dir, script.EXPO_NOTIFICATIONS, "expo-notifications");
  const config = join(dir, "expo-module.config.json");
  fs.writeFileSync(config, script.patchNotificationsModuleConfig(fs.readFileSync(config, "utf8")));
}

/** The names of the native modules a package's JS loads (`requireNativeModule('…')`). */
function nativeModulesLoaded(dir: string, loader: string): string[] {
  const names = new Set<string>();
  for (const file of fs.readdirSync(join(dir, "build"), { recursive: true })) {
    if (!file.endsWith(".js")) continue;
    const text = fs.readFileSync(join(dir, "build", file), "utf8");
    for (const [, name] of text.matchAll(new RegExp(`\\b${loader}\\(['"](\\w+)['"]\\)`, "g"))) {
      names.add(name);
    }
  }
  return [...names].sort();
}

/**
 * The names of the Android modules a package registers (expo-module.config.json), each read from
 * its class's `Name("…")`.
 */
function nativeModulesRegistered(dir: string): string[] {
  const config = JSON.parse(fs.readFileSync(join(dir, "expo-module.config.json"), "utf8")) as {
    android: { modules: string[] };
  };
  return config.android.modules
    .map((name) => {
      const base = join(dir, "android", "src", "main", "java", ...name.split("."));
      const file = [`${base}.kt`, `${base}.java`].find((path) => fs.existsSync(path));
      if (!file) throw new Error(`${name} has no source.`);
      return /\bName\("(\w+)"\)/.exec(fs.readFileSync(file, "utf8"))?.[1];
    })
    .filter((name): name is string => name !== undefined)
    .sort();
}

describe("the F-Droid build's preparation", () => {
  it("removes Google Play services' passkey provider from the Breez SDK, and only it", () => {
    const shipped = read(
      "node_modules/@breeztech/breez-sdk-spark-react-native/android/build.gradle"
    );
    const patched = script.patchBreezGradle(shipped);
    expect(patched).not.toMatch(GOOGLE);
    expect(patched).toContain('implementation "androidx.credentials:credentials:1.3.0"');
    expect(shipped.split("\n").length - patched.split("\n").length).toBe(1);
  });

  // The Foojay toolchain resolver only downloads a JDK the build lacks (the recipe installs JDK 17),
  // and fetching it from the Gradle Plugin Portal fails the build whenever the portal does not answer.
  it("removes the Foojay toolchain resolver from React Native's Gradle plugin, and only it", () => {
    const shipped = read("node_modules/@react-native/gradle-plugin/settings.gradle.kts");
    expect(shipped).toMatch(/foojay/);
    const patched = script.patchReactNativeGradleSettings(shipped);
    expect(patched).not.toMatch(/foojay/);
    expect(shipped.split("\n").length - patched.split("\n").length).toBe(1);
    expect(patched).toContain('include(\n    ":react-native-gradle-plugin",');
    expect(() => script.patchReactNativeGradleSettings(patched)).toThrow(
      /React Native's Gradle plugin/
    );
  });

  it("finds no other Foojay toolchain resolver in the Gradle settings it builds with", () => {
    const settings = (dir: string): string[] =>
      fs
        .readdirSync(dir, { recursive: true })
        .filter((file) => /(^|\/)settings\.gradle(\.kts)?$/.test(file))
        .map((file) => join(dir, file));
    const named = settings(join(ROOT, "node_modules")).filter((file) =>
      /foojay/.test(fs.readFileSync(file, "utf8"))
    );
    expect(named).toEqual([
      join(ROOT, "node_modules", "@react-native", "gradle-plugin", "settings.gradle.kts")
    ]);
  });

  // F-Droid's scanner refuses an APK with any class under Google's packages, a stub's too: the
  // build leaves Firebase Cloud Messaging's code out of expo-notifications, applied here to the
  // pinned version's own files.
  it("removes Firebase Cloud Messaging from expo-notifications, and only it", () => {
    withCopyOf("expo-notifications", (dir) => {
      const before = nativeModulesRegistered(dir);
      prepareNotifications(dir);
      expect(script.googleCodeLeft(join(dir, "android"))).toEqual([]);
      for (const { file } of script.EXPO_NOTIFICATIONS.removed) {
        expect(fs.existsSync(join(dir, file))).toBe(false);
      }
      const gradle = fs.readFileSync(join(dir, "android", "build.gradle"), "utf8");
      expect(gradle).not.toMatch(GOOGLE);
      expect(gradle).toContain("me.leolin:ShortcutBadger");
      const manifest = fs.readFileSync(
        join(dir, "android", "src", "main", "AndroidManifest.xml"),
        "utf8"
      );
      expect(manifest).not.toContain("<service");
      expect(manifest).toContain('android:name=".service.NotificationsService"');
      expect(manifest).toContain('android:name=".service.NotificationForwarderActivity"');
      // Only the topics' module goes, which the JS loads as optional.
      expect(before.filter((name) => !nativeModulesRegistered(dir).includes(name))).toEqual([
        "ExpoTopicSubscriptionModule"
      ]);
      expect(nativeModulesLoaded(dir, "requireOptionalNativeModule")).toEqual([
        "ExpoTopicSubscriptionModule"
      ]);
    });
  });

  // Importing expo-notifications loads each of these modules, and throws if one is missing; the
  // local notifications (permission, channels, scheduling, presentation, handler) keep their code.
  it("keeps every module expo-notifications' JS loads, under its name", () => {
    withCopyOf("expo-notifications", (dir) => {
      const loaded = nativeModulesLoaded(dir, "requireNativeModule");
      expect(loaded).toEqual(
        expect.arrayContaining([
          "ExpoBackgroundNotificationTasksModule",
          "ExpoNotificationChannelManager",
          "ExpoNotificationPermissionsModule",
          "ExpoNotificationPresenter",
          "ExpoNotificationScheduler",
          "ExpoNotificationsHandlerModule",
          "ExpoPushTokenManager"
        ])
      );
      prepareNotifications(dir);
      const registered = nativeModulesRegistered(dir);
      for (const name of loaded)
        expect({ name, registered: registered.includes(name) }).toEqual({ name, registered: true });
      // No push service: no device token, nothing to unregister.
      const tokens = fs.readFileSync(
        join(dir, script.EXPO_NOTIFICATIONS.rewritten[0].file),
        "utf8"
      );
      expect(tokens).toContain('Name("ExpoPushTokenManager")');
      expect(tokens).toMatch(
        /AsyncFunction\("getDevicePushTokenAsync"\) \{ promise: Promise ->\n {6}promise\.reject\(REGISTRATION_FAIL_CODE, /
      );
      expect(tokens).toContain(
        'AsyncFunction("unregisterForNotificationsAsync") { promise: Promise ->\n      promise.resolve(null)'
      );
      // A notification's action buttons still run the background tasks registered for them.
      const sources = join(
        dir,
        "android",
        "src",
        "main",
        "java",
        "expo",
        "modules",
        "notifications"
      );
      const consumer = fs.readFileSync(
        join(sources, "notifications", "background", "BackgroundRemoteNotificationTaskConsumer.kt"),
        "utf8"
      );
      for (const fn of [
        "addBackgroundTaskConsumer",
        "removeBackgroundTaskConsumer",
        "runTaskManagerTasks"
      ]) {
        expect(consumer).toContain(`    fun ${fn}(`);
      }
      expect(
        fs.readFileSync(join(sources, "service", "delegates", "ExpoHandlingDelegate.kt"), "utf8")
      ).toContain("      BackgroundRemoteNotificationTaskConsumer.runTaskManagerTasks(\n");
    });
  });

  // As on a device without the Play Store (ApplicationInstallReferrerUnavailableException).
  it("removes Google Play's Install Referrer from expo-application", () => {
    withCopyOf("expo-application", (dir) => {
      script.patchSources(dir, script.EXPO_APPLICATION, "expo-application");
      expect(script.googleCodeLeft(join(dir, "android"))).toEqual([]);
      expect(fs.readFileSync(join(dir, "android", "build.gradle"), "utf8")).not.toMatch(GOOGLE);
      const sources = join(dir, "android", "src", "main", "java", "expo", "modules", "application");
      expect(fs.readFileSync(join(sources, "ApplicationModule.kt"), "utf8")).toContain(
        "  @JS\n  suspend fun getInstallReferrerAsync(): String = throw ApplicationInstallReferrerUnavailableException()\n"
      );
      expect(fs.readFileSync(join(sources, "ApplicationExceptions.kt"), "utf8")).toContain(
        "internal class ApplicationInstallReferrerUnavailableException :"
      );
    });
  });

  it("finds Google's code an Android source still names, wherever it is", () => {
    const dir = fs.mkdtempSync(join(tmpdir(), "fdroid-prepare-"));
    try {
      fs.mkdirSync(join(dir, "src", "main", "java", "a"), { recursive: true });
      const files = {
        "build.gradle": "implementation 'com.google.android.gms:play-services-base:18.0.0'\n",
        "src/main/AndroidManifest.xml":
          '<action android:name="com.google.firebase.MESSAGING_EVENT" />\n',
        "src/main/java/a/A.kt": "class A {\n  // A message from Firebase\n}\n",
        "src/main/java/a/B.java": "import com.android.installreferrer.api.ReferrerDetails;\n",
        "src/main/java/a/C.kt": "val content: RemoteNotificationContent? = null\n",
        "src/main/java/a/D.kt": "class D : TopicSubscriptionModule()\n",
        "src/main/java/a/Kept.kt": "class Kept {\n  fun getInstallReferrerAsync() = Unit\n}\n",
        "README.md": "Firebase\n"
      };
      for (const [file, text] of Object.entries(files)) fs.writeFileSync(join(dir, file), text);
      const left = script
        .googleCodeLeft(dir)
        .map((line) => line.replace(/^.*?([\w.]+:\d+): .*$/, "$1"));
      expect(left.sort()).toEqual([
        "A.kt:2",
        "AndroidManifest.xml:1",
        "B.java:1",
        "C.kt:1",
        "D.kt:1",
        "build.gradle:1"
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // An upgrade that changes a file the build removes or rewrites, or moves a text it edits, fails
  // before any file is removed: never a build with Google code left in, nor half a change.
  it("refuses a module whose files are not the pinned version's", () => {
    withCopyOf("expo-notifications", (dir) => {
      const [removed] = script.EXPO_NOTIFICATIONS.removed;
      fs.appendFileSync(join(dir, removed.file), "\n");
      expect(() =>
        script.patchSources(dir, script.EXPO_NOTIFICATIONS, "expo-notifications")
      ).toThrow(/not the file of the pinned version/);
      for (const { file } of script.EXPO_NOTIFICATIONS.removed) {
        expect(fs.existsSync(join(dir, file))).toBe(true);
      }
    });
    withCopyOf("expo-application", (dir) => {
      const [first] = script.EXPO_APPLICATION.edits;
      fs.writeFileSync(join(dir, first.file), "dependencies {}\n");
      expect(() => script.patchSources(dir, script.EXPO_APPLICATION, "expo-application")).toThrow(
        /expo-application: android\/build\.gradle: the expected text is not there exactly once/
      );
    });
    withCopyOf("expo-notifications", (dir) => {
      prepareNotifications(dir);
      expect(() => prepareNotifications(dir)).toThrow(/not the file of the pinned version/);
    });
  });

  // Two builds of a commit must give the same APK (reproducible builds): its expo-updates manifest
  // takes the commit's time and an id derived from it, the same at every build.
  it("makes expo-updates' embedded manifest the same for every build of a commit", () => {
    const patched = script.patchUpdatesManifest(
      read("node_modules/expo-updates/utils/build/createManifestForBuildAsync.js")
    );
    expect(patched).not.toMatch(/randomUUID|new Date\(\)/);
    // The manifest's id and time, as the patched script computes them.
    const start = patched.indexOf("    const sourceDateEpoch");
    const end = patched.indexOf("        assets: []", start);
    const compute = new Function(
      "process",
      "_crypto",
      `${patched.slice(start, end)} }; return manifest;`
    ) as (process: unknown, crypto: unknown) => { id: string; commitTime: number };
    const crypto = () => ({ default: jest.requireActual("crypto") });
    const manifest = (epoch?: string) => compute({ env: { SOURCE_DATE_EPOCH: epoch } }, crypto);
    expect(manifest("1796032842")).toEqual(manifest("1796032842"));
    expect(manifest("1796032842").commitTime).toBe(1796032842000);
    expect(manifest("1796032842").id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(manifest("1796032843").id).not.toBe(manifest("1796032842").id);
    expect(() => manifest(undefined)).toThrow(/SOURCE_DATE_EPOCH is required/);
    expect(() => manifest("now")).toThrow(/SOURCE_DATE_EPOCH is required/);
  });

  it("builds every Expo module from its sources, leaving the stubs of Google's libraries out", () => {
    const pkg = JSON.parse(script.patchPackageJson(read("package.json"))) as {
      expo: { autolinking: { android: { exclude: string[]; buildFromSource: string[] } } };
    };
    expect(pkg.expo.autolinking.android).toEqual({
      exclude: ["expo-camera", "firebase-messaging-stub", "install-referrer-stub"],
      buildFromSource: [".*"]
    });
    // Linked as local modules by their folder's name (modules/), which `exclude` names.
    for (const stub of script.STUB_MODULES) {
      expect(fs.existsSync(join(ROOT, "modules", stub, "expo-module.config.json"))).toBe(true);
    }
    expect(() => script.patchPackageJson(JSON.stringify(pkg))).toThrow(/not as expected/);
  });

  it("removes the module of Firebase's topics from expo-notifications' modules, and only it", () => {
    const shipped = read("node_modules/expo-notifications/expo-module.config.json");
    const modules = (text: string) =>
      (JSON.parse(text) as { android: { modules: string[] } }).android.modules;
    const patched = script.patchNotificationsModuleConfig(shipped);
    expect(modules(shipped).filter((name) => !modules(patched).includes(name))).toEqual([
      "expo.modules.notifications.topics.TopicSubscriptionModule"
    ]);
    expect(modules(patched)).toHaveLength(modules(shipped).length - 1);
    expect(() => script.patchNotificationsModuleConfig(patched)).toThrow(/not as expected/);
  });

  it("refuses a file whose text moved, rather than build with Google code left in", () => {
    expect(() => script.patchBreezGradle("dependencies {}\n")).toThrow(/Breez SDK/);
    const twice = 'a\n  implementation "x"\n  implementation "x"\n';
    expect(() => script.replaceOnce(twice, '  implementation "x"\n', "", "twice")).toThrow(
      /exactly once/
    );
  });

  it("finds every Google library an Android build file still names", () => {
    const dir = fs.mkdtempSync(join(tmpdir(), "fdroid-prepare-"));
    try {
      fs.mkdirSync(join(dir, "kept", "android"), { recursive: true });
      fs.writeFileSync(
        join(dir, "kept", "android", "build.gradle"),
        "implementation 'androidx.core:core:1.17.0'\n"
      );
      fs.mkdirSync(join(dir, "@scope", "left", "android"), { recursive: true });
      fs.writeFileSync(
        join(dir, "@scope", "left", "android", "build.gradle"),
        "implementation 'androidx.core:core:1.17.0'\nimplementation 'com.google.mlkit:barcode-scanning:17.3.0'\n"
      );
      const left = script.googleLibrariesLeft(dir);
      expect(left).toHaveLength(1);
      expect(left[0]).toMatch(/left[/\\]android[/\\]build\.gradle:2: .*com\.google\.mlkit/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("removes the AARs Expo's modules ship, scoped or not, past node_modules' own files", () => {
    const dir = fs.mkdtempSync(join(tmpdir(), "fdroid-prepare-"));
    try {
      fs.writeFileSync(join(dir, ".package-lock.json"), "{}\n");
      for (const name of ["expo", join("@scope", "module")]) {
        fs.mkdirSync(join(dir, name, "local-maven-repo", "host"), { recursive: true });
        fs.mkdirSync(join(dir, name, "android"), { recursive: true });
      }
      fs.writeFileSync(join(dir, "@scope", ".DS_Store"), "");
      script.removeLocalMavenRepos(dir);
      for (const name of ["expo", join("@scope", "module")]) {
        expect(fs.existsSync(join(dir, name, "local-maven-repo"))).toBe(false);
        expect(fs.existsSync(join(dir, name, "android"))).toBe(true);
      }
      expect(fs.existsSync(join(dir, ".package-lock.json"))).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
