// Prepares a checkout for the F-Droid build of the Android app (APP_DISTRIBUTION=fdroid,
// app.config.ts): F-Droid builds every app from source, with no proprietary code. Run once, after
// the dependencies are installed without their downloaded binaries and before `expo prebuild`:
//
//   EXPO_PUBLIC_SKIP_POSTINSTALL=1 npm ci
//   node scripts/fdroid-prepare.js
//   scripts/fdroid-build-breez.sh <checkout of breez/spark-sdk> <abi>...
//
// What it changes, in node_modules and package.json only, never in git:
// - Breez SDK's passkeys: no `credentials-play-services-auth` (Google Play services), through which
//   Android 13 and below reach a passkey provider; from Android 14, Credential Manager reaches the
//   providers itself (the F-Droid build's lowest version, app.config.ts);
// - expo-notifications: its Firebase Cloud Messaging code removed (the push service, its token,
//   its topics), the local notifications' code kept: the Android app receives no push;
// - expo-application: Google Play's Install Referrer removed, getInstallReferrerAsync rejects as
//   without the Play Store: the app never asks where it was installed from;
// - the stubs of those two libraries (modules/*-stub), which the stores' builds compile the
//   modules against (plugins/google-stubs), left out: F-Droid's APK scanner refuses any class
//   under Google's packages, even a stub's;
// - every Expo module built from its sources, not from the AAR it ships (`local-maven-repo`);
// - expo-camera's Android code removed: the apps' camera is VisionCamera's, expo-camera is the web
//   app's only (package.json `expo.autolinking`);
// - expo-updates' embedded manifest the same for every build of a commit (reproducible builds);
// - React Native's Gradle plugin without the Foojay toolchain resolver, which only downloads a JDK
//   that the build lacks: the recipe installs JDK 17, the toolchain it asks for;
// then it fails if any Android build file of node_modules still names a Google library, or if the
// Android sources of expo-notifications or expo-application still name Firebase, Google Play
// services or the Install Referrer. Every change expects the text it changes exactly as the pinned
// versions ship it (a file it removes or rewrites, by its SHA-256): an upgrade that moves it fails
// here, never builds with Google code left in.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const MODULES = path.join(ROOT, "node_modules");

/**
 * The sources of the Breez SDK's native library (scripts/fdroid-build-breez.sh): breez/spark-sdk
 * at the tag of the installed package's version, by its commit (the F-Droid recipe's srclib
 * `breez-spark-sdk`), so that a moved tag builds nothing else.
 */
const BREEZ_SDK_SOURCE = { tag: "0.28.4", commit: "a273276885f94cdc52366b9c85993648cd1d7445" };

/** Coordinates of Google's proprietary Android libraries, as a build file names them. */
const GOOGLE_LIBRARIES =
  /com\.google\.android\.gms|com\.google\.firebase|com\.google\.mlkit|com\.google\.android\.play|play-services|com\.android\.installreferrer/;

/** The stubs of Google's libraries (modules/), which the stores' builds only compile against. */
const STUB_MODULES = ["firebase-messaging-stub", "install-referrer-stub"];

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

/**
 * React Native's Gradle plugin's settings.gradle.kts without the Foojay toolchain resolver
 * (`foojay-resolver-convention`). The plugin's builds ask for a JDK 17 toolchain (`jvmToolchain`),
 * which Gradle finds installed (the recipe's openjdk-17-jdk-headless); the resolver only downloads
 * one when none is, a JDK built elsewhere. Gradle would still fetch the resolver itself from the
 * Gradle Plugin Portal at the start of every build, which then fails whenever the portal does not
 * answer. Without it, a build that lacks JDK 17 fails instead of downloading one.
 */
function patchReactNativeGradleSettings(text) {
  return replaceOnce(
    text,
    'plugins { id("org.gradle.toolchains.foojay-resolver-convention").version("1.0.0") }\n',
    "",
    "React Native's Gradle plugin's settings.gradle.kts"
  );
}

/** `items`, each a line, as one text. */
const lines = (...items) => items.map((line) => `${line}\n`).join("");

/** expo-application's getInstallReferrerAsync, as the pinned version ships it. */
const REFERRER_BLOCK = lines(
  "  @JS",
  "  suspend fun getInstallReferrerAsync(): String = suspendCancellableCoroutine { continuation ->",
  "    val referrerClient = InstallReferrerClient.newBuilder(androidContext).build()",
  "",
  "    val listener = object : InstallReferrerStateListener {",
  "      override fun onInstallReferrerSetupFinished(responseCode: Int) {",
  "        if (!continuation.isActive) {",
  "          return",
  "        }",
  "",
  "        when (responseCode) {",
  "          InstallReferrerClient.InstallReferrerResponse.OK -> {",
  "            // Connection established and response received",
  "            try {",
  "              val installReferrer: String? = referrerClient.installReferrer.installReferrer",
  "              continuation.resume(installReferrer.toString())",
  "            } catch (e: RemoteException) {",
  "              continuation.resumeWithException(ApplicationInstallReferrerRemoteException(e))",
  "            }",
  "          }",
  "",
  "          InstallReferrerClient.InstallReferrerResponse.FEATURE_NOT_SUPPORTED -> {",
  "            // API not available in the current Play Store app",
  "            continuation.resumeWithException(ApplicationInstallReferrerUnavailableException())",
  "          }",
  "",
  "          else -> {",
  "            // Includes SERVICE_UNAVAILABLE, when the connection could not be established",
  "            continuation.resumeWithException(ApplicationInstallReferrerException(responseCode))",
  "          }",
  "        }",
  "        referrerClient.endConnection()",
  "      }",
  "",
  "      override fun onInstallReferrerServiceDisconnected() {",
  "        if (!continuation.isActive) {",
  "          return",
  "        }",
  "        continuation.resumeWithException(ApplicationInstallReferrerServiceDisconnectedException())",
  "      }",
  "    }",
  "",
  "    referrerClient.startConnection(listener)",
  "  }"
);

/** A module's sources' path, under its package. */
const NOTIFICATIONS_SOURCES = "android/src/main/java/expo/modules/notifications";

/**
 * expo-notifications without Firebase Cloud Messaging, through which it receives push messages:
 * the files that exist for it only, removed (`removed`, by their SHA-256), the module that gave
 * the push token rewritten (`rewritten`) and the code that used them changed (`edits`, each found
 * exactly once). Every module its JS loads without option (`requireNativeModule`) stays, under its
 * name: ExpoPushTokenManager has no token to give, ExpoTopicSubscriptionModule, which its JS loads
 * as optional, goes. Background tasks still run for a notification's action buttons
 * (ExpoHandlingDelegate), their registry in their consumer's class.
 */
const EXPO_NOTIFICATIONS = {
  removed: [
    {
      file: `${NOTIFICATIONS_SOURCES}/service/ExpoFirebaseMessagingService.kt`,
      sha256: "61d266837fac8925c192990b0019bcc4d6b80aea7715517877fbd40621b545d4"
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/service/interfaces/FirebaseMessagingDelegate.kt`,
      sha256: "096bd1145af48cd2a202d594e41f49eac1ac100d4e0a3897e3f50902f171101b"
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/service/delegates/FirebaseMessagingDelegate.kt`,
      sha256: "51d866114bd62a329c05d45eeb6a18a532849056bec1068ef0101d319a769f32"
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/RemoteMessageSerializer.java`,
      sha256: "c392fd78a70742363b13329913410fafebe5695ebe0d786f11002df31d0ba7d6"
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/model/RemoteNotificationContent.kt`,
      sha256: "62db41b350c846f238f370ed04459acce34ccaecd14973116a41fa7fd77be58d"
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/model/triggers/FirebaseNotificationTrigger.kt`,
      sha256: "103abdca750225136f999534a862c6757ae46a1bceac7ecf9b39db432c1840f1"
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/tokens/interfaces/FirebaseTokenListener.kt`,
      sha256: "3f50e57d74ed4b64b737e1e68bee13baaaded7995f702cbd7f74d7cea3a44cbf"
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/topics/TopicSubscriptionModule.kt`,
      sha256: "7d231e755ca031f8bbf5fae7d179cb7407a51c35aa33b066da14627a67675d9d"
    }
  ],
  rewritten: [
    {
      file: `${NOTIFICATIONS_SOURCES}/tokens/PushTokenModule.kt`,
      sha256: "102a9274962904a40090e945f2dfc22bc3f63abf5f1fc8f6dc9c8ba5fc2998f2",
      text: lines(
        "package expo.modules.notifications.tokens",
        "",
        "import expo.modules.kotlin.Promise",
        "import expo.modules.kotlin.modules.Module",
        "import expo.modules.kotlin.modules.ModuleDefinition",
        "",
        'private const val REGISTRATION_FAIL_CODE = "E_REGISTRATION_FAILED"',
        "",
        "/**",
        " * The F-Droid build (sattle.me, scripts/fdroid-prepare.js): no push service, so no device push",
        " * token to give. Unregistering has nothing to undo.",
        " */",
        "class PushTokenModule : Module() {",
        "  override fun definition() = ModuleDefinition {",
        '    Name("ExpoPushTokenManager")',
        "",
        '    Events("onDevicePushToken")',
        "",
        '    AsyncFunction("getDevicePushTokenAsync") { promise: Promise ->',
        '      promise.reject(REGISTRATION_FAIL_CODE, "This build has no push service: it has no device push token.", null)',
        "    }",
        "",
        '    AsyncFunction("unregisterForNotificationsAsync") { promise: Promise ->',
        "      promise.resolve(null)",
        "    }",
        "  }",
        "}"
      )
    }
  ],
  edits: [
    {
      file: "android/build.gradle",
      from: lines(
        '  // release notes in https://firebase.google.com/support/release-notes/android - cmd + f "Cloud Messaging version"',
        "  implementation 'com.google.firebase:firebase-messaging:25.0.1'",
        ""
      ),
      to: ""
    },
    {
      file: "android/src/main/AndroidManifest.xml",
      from: lines(
        "    <service",
        '      android:name=".service.ExpoFirebaseMessagingService"',
        '      android:exported="false">',
        '      <intent-filter android:priority="-1">',
        '        <action android:name="com.google.firebase.MESSAGING_EVENT" />',
        "      </intent-filter>",
        "    </service>",
        ""
      ),
      to: ""
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/NotificationSerializer.java`,
      from: lines("import com.google.firebase.messaging.RemoteMessage;", ""),
      to: ""
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/NotificationSerializer.java`,
      from: lines(
        "import expo.modules.notifications.notifications.model.triggers.FirebaseNotificationTrigger;"
      ),
      to: ""
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/NotificationSerializer.java`,
      from: lines(
        "      if (requestTrigger instanceof FirebaseNotificationTrigger trigger) {",
        "        RemoteMessage message = trigger.getRemoteMessage();",
        "        Map<String, String> data = message.getData();",
        '        String dataBody = data.get("body");',
        "        if (isValidJSONString(dataBody)) {",
        "          // If the body is a JSON object string, the notification was sent by the Expo notification service,",
        "          // so we do the expected remapping of fields (we JSON-parse the string into an object in JS)",
        '          content.putString("dataString", dataBody);',
        "        } else {",
        "          // The message was sent directly from Firebase or some other service,",
        "          // and we copy the data as is",
        '          content.putBundle("data", toBundle(data));',
        "        }",
        "      } else if(",
        "        requestTrigger instanceof SchedulableNotificationTrigger ||"
      ),
      to: lines("      if(", "        requestTrigger instanceof SchedulableNotificationTrigger ||")
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/NotificationSerializer.java`,
      from: lines("      // The notification came directly from Firebase or some other service,"),
      to: lines("      // The notification came directly from another service,")
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/debug/DebugLogging.kt`,
      from: lines("import com.google.firebase.messaging.RemoteMessage"),
      to: ""
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/debug/DebugLogging.kt`,
      from: lines(
        "  fun logRemoteMessage(caller: String, message: RemoteMessage) {",
        "    if (!BuildConfig.DEBUG) {",
        "      // Do not log for release/production builds",
        "      return",
        "    }",
        "    val logMessage =",
        '      """',
        "      $caller:",
        "        notification.channelId: ${message.notification?.channelId}",
        "        notification.vibrateTimings: ${message.notification?.vibrateTimings?.contentToString()}",
        "        notification.body: ${message.notification?.body}",
        "        notification.color: ${message.notification?.color}",
        "        notification.sound: ${message.notification?.sound}",
        "        notification.title: ${message.notification?.title}",
        "        notification.collapseKey: ${message.collapseKey}",
        "        data: ${message.data}",
        '      """.trimIndent()',
        "",
        '    Log.i("expo-notifications", logMessage)',
        "  }",
        ""
      ),
      to: ""
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/handling/NotificationsHandler.kt`,
      from: lines(
        "import expo.modules.notifications.notifications.model.RemoteNotificationContent"
      ),
      to: ""
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/handling/NotificationsHandler.kt`,
      from: lines(
        "    val content = notification.notificationRequest.content",
        "    if (content is RemoteNotificationContent && content.isDataOnly) {",
        "      // We do not notify JS about data-only notifications, for consistency with iOS.",
        "      // onDidReceiveNotification is triggered",
        "      // and JS task will run if set up",
        "      return",
        "    }"
      ),
      to: ""
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/service/delegates/ExpoHandlingDelegate.kt`,
      from: lines("import expo.modules.notifications.notifications.NotificationSerializer"),
      to: lines(
        "import expo.modules.notifications.notifications.NotificationSerializer",
        "import expo.modules.notifications.notifications.background.BackgroundRemoteNotificationTaskConsumer"
      )
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/service/delegates/ExpoHandlingDelegate.kt`,
      from: lines("      FirebaseMessagingDelegate.runTaskManagerTasks("),
      to: lines("      BackgroundRemoteNotificationTaskConsumer.runTaskManagerTasks(")
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/background/BackgroundRemoteNotificationTaskConsumer.kt`,
      from: lines(
        "import expo.modules.notifications.service.delegates.FirebaseMessagingDelegate.Companion.addBackgroundTaskConsumer",
        "import expo.modules.notifications.service.delegates.FirebaseMessagingDelegate.Companion.removeBackgroundTaskConsumer"
      ),
      to: lines("import expo.modules.interfaces.taskManager.TaskServiceProviderHelper")
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/background/BackgroundRemoteNotificationTaskConsumer.kt`,
      from: lines(
        " * Represents a task to be run when the app receives a remote push",
        " * notification. Set of current tasks is maintained in [FirebaseMessagingDelegate]."
      ),
      to: lines(
        " * Represents a task to be run when the user acts on a notification while the app is not in",
        " * the foreground. Set of current tasks is maintained in its companion object."
      )
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/background/BackgroundRemoteNotificationTaskConsumer.kt`,
      from: lines(
        "  companion object {",
        '    private const val NOTIFICATION_KEY = "notification"'
      ),
      to: lines(
        "  companion object {",
        '    private const val NOTIFICATION_KEY = "notification"',
        "",
        "    /**",
        "     * A set of background task consumers, notified when the user acts on a notification",
        "     * while the app is not in the foreground (ExpoHandlingDelegate).",
        "     */",
        "    private val sBackgroundTaskConsumers = mutableSetOf<BackgroundRemoteNotificationTaskConsumer>()",
        "",
        "    fun addBackgroundTaskConsumer(taskConsumer: BackgroundRemoteNotificationTaskConsumer) {",
        "      sBackgroundTaskConsumers.add(taskConsumer)",
        "    }",
        "",
        "    fun removeBackgroundTaskConsumer(taskConsumer: BackgroundRemoteNotificationTaskConsumer) {",
        "      sBackgroundTaskConsumers.remove(taskConsumer)",
        "    }",
        "",
        "    fun runTaskManagerTasks(applicationContext: Context, bundle: Bundle) {",
        "      // getTaskServiceImpl() has a side effect: the TaskService constructor restores the",
        "      // registered tasks, which constructs their consumers, before they are listed below.",
        "      TaskServiceProviderHelper.getTaskServiceImpl(applicationContext)",
        "      sBackgroundTaskConsumers.toList().forEach {",
        "        it.executeTask(bundle)",
        "      }",
        "    }"
      )
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/interfaces/INotificationContent.kt`,
      from: lines(
        " * I.e. local notifications [NotificationContent] and remote notifications [RemoteNotificationContent]."
      ),
      to: lines(" * I.e. local notifications [NotificationContent].")
    },
    {
      file: `${NOTIFICATIONS_SOURCES}/notifications/SoundResolver.kt`,
      from: lines(
        " * A shared logic between ContentBuilders ([ArgumentsNotificationContentBuilder]",
        ' * and [RemoteNotificationContent]) for resolving sounds based on the "soundName" property.'
      ),
      to: lines(
        " * A shared logic between ContentBuilders ([ArgumentsNotificationContentBuilder])",
        ' * for resolving sounds based on the "soundName" property.'
      )
    }
  ]
};

/**
 * expo-application without Google Play's Install Referrer: getInstallReferrerAsync rejects as on a
 * device without the Play Store (ApplicationInstallReferrerUnavailableException).
 */
const EXPO_APPLICATION = {
  removed: [],
  rewritten: [],
  edits: [
    {
      file: "android/build.gradle",
      from: lines("  implementation 'com.android.installreferrer:installreferrer:2.2'", ""),
      to: ""
    },
    {
      file: "android/src/main/java/expo/modules/application/ApplicationModule.kt",
      from: lines(
        "import android.os.RemoteException",
        "import android.provider.Settings",
        "import com.android.installreferrer.api.InstallReferrerClient",
        "import com.android.installreferrer.api.InstallReferrerStateListener"
      ),
      to: lines("import android.provider.Settings")
    },
    {
      file: "android/src/main/java/expo/modules/application/ApplicationModule.kt",
      from: lines(
        "import kotlinx.coroutines.suspendCancellableCoroutine",
        "import kotlinx.coroutines.withContext",
        "import kotlin.coroutines.resume",
        "import kotlin.coroutines.resumeWithException"
      ),
      to: lines("import kotlinx.coroutines.withContext")
    },
    {
      file: "android/src/main/java/expo/modules/application/ApplicationModule.kt",
      from: REFERRER_BLOCK,
      to: lines(
        "  // The F-Droid build (sattle.me, scripts/fdroid-prepare.js): no Play Store to ask.",
        "  @JS",
        "  suspend fun getInstallReferrerAsync(): String = throw ApplicationInstallReferrerUnavailableException()"
      )
    }
  ]
};

/**
 * What the Android sources of expo-notifications and expo-application may no longer name once
 * prepared: Google's packages, and the classes of Firebase Cloud Messaging and of the Install
 * Referrer, theirs or the module's own that wrap them.
 */
const GOOGLE_CODE =
  /com\.google\.firebase|com\.google\.android\.gms|com\.android\.installreferrer|firebase|RemoteMessage|RemoteNotificationContent|TopicSubscription|InstallReferrer(?:Client|StateListener|Response)/i;

/** The SHA-256 of `text`, in hex. */
function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

/**
 * Applies `changes` (EXPO_NOTIFICATIONS, EXPO_APPLICATION) to the package in `dir`: each file it
 * removes or rewrites must have its SHA-256, each edit must find its text exactly once. Throws
 * otherwise, naming `label`, before or while it changes files: run it on a fresh install.
 */
function patchSources(dir, changes, label) {
  for (const { file, sha256: expected } of [...changes.removed, ...changes.rewritten]) {
    const full = path.join(dir, file);
    if (!fs.existsSync(full) || sha256(fs.readFileSync(full)) !== expected) {
      throw new Error(`${label}: ${file} is not the file of the pinned version.`);
    }
  }
  for (const { file } of changes.removed) fs.rmSync(path.join(dir, file));
  for (const { file, text } of changes.rewritten) fs.writeFileSync(path.join(dir, file), text);
  for (const { file, from, to } of changes.edits) {
    const full = path.join(dir, file);
    fs.writeFileSync(
      full,
      replaceOnce(fs.readFileSync(full, "utf8"), from, to, `${label}: ${file}`)
    );
  }
}

/**
 * expo-notifications' expo-module.config.json without the module of Firebase's topics, which its
 * JS loads as optional.
 */
function patchNotificationsModuleConfig(text) {
  const config = JSON.parse(text);
  const modules = config.android?.modules;
  const topics = "expo.modules.notifications.topics.TopicSubscriptionModule";
  if (!Array.isArray(modules) || modules.filter((name) => name === topics).length !== 1) {
    throw new Error("expo-notifications' expo-module.config.json is not as expected.");
  }
  config.android.modules = modules.filter((name) => name !== topics);
  return `${JSON.stringify(config, null, 2)}\n`;
}

/**
 * The Android sources (*.kt, *.java, *.gradle, AndroidManifest.xml) under `dir` that still name
 * Google's code (GOOGLE_CODE), with the line.
 */
function googleCodeLeft(dir) {
  const left = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(kt|java|gradle)$|^AndroidManifest\.xml$/.test(entry.name)) {
        fs.readFileSync(full, "utf8")
          .split("\n")
          .forEach((line, index) => {
            if (GOOGLE_CODE.test(line)) {
              left.push(`${path.relative(ROOT, full)}:${index + 1}: ${line.trim()}`);
            }
          });
      }
    }
  };
  walk(dir);
  return left;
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

/**
 * package.json with every Expo module built from its sources on Android, not only those that the
 * stores' builds compile against the stubs, and the stubs left out (modules/*-stub, linked as
 * local modules by their folder's name).
 */
function patchPackageJson(text) {
  const pkg = JSON.parse(text);
  const android = pkg.expo?.autolinking?.android;
  const ofStubs = ["expo-notifications", "expo-application"];
  if (
    JSON.stringify(android?.buildFromSource) !== JSON.stringify(ofStubs) ||
    JSON.stringify(android?.exclude) !== JSON.stringify(["expo-camera"])
  ) {
    throw new Error("package.json: expo.autolinking.android is not as expected.");
  }
  android.exclude = [...android.exclude, ...STUB_MODULES];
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

function main() {
  if (fs.existsSync(PREPARED_MARK)) {
    throw new Error("This checkout is prepared already: install the dependencies again first.");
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

  edit(
    path.join(MODULES, "@react-native", "gradle-plugin", "settings.gradle.kts"),
    patchReactNativeGradleSettings
  );

  const notifications = path.join(MODULES, "expo-notifications");
  patchSources(notifications, EXPO_NOTIFICATIONS, "expo-notifications");
  edit(path.join(notifications, "expo-module.config.json"), patchNotificationsModuleConfig);

  const application = path.join(MODULES, "expo-application");
  patchSources(application, EXPO_APPLICATION, "expo-application");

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
  const code = [notifications, application].flatMap((dir) =>
    googleCodeLeft(path.join(dir, "android"))
  );
  if (code.length > 0) {
    throw new Error(`Google's code is still named:\n${code.join("\n")}`);
  }
  fs.writeFileSync(PREPARED_MARK, "prepared\n");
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
  EXPO_APPLICATION,
  EXPO_NOTIFICATIONS,
  STUB_MODULES,
  googleCodeLeft,
  googleLibrariesLeft,
  patchBreezGradle,
  patchNotificationsModuleConfig,
  patchPackageJson,
  patchReactNativeGradleSettings,
  patchSources,
  patchUpdatesManifest,
  removeLocalMavenRepos,
  replaceOnce
};
