// The staging native fingerprint (fingerprint.config.js), the staging builds' runtime version, one
// per platform: a change to a platform's fingerprint starts a staging build of that platform,
// billed per build. It holds only what an update cannot carry, never the app's own TypeScript.
// Computed here as the deploy's fingerprint job computes it, for each platform.

// Node's types are not loaded (tsconfig `types` only lists jest): only what this test needs.
declare const __dirname: string;
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const { execFileSync } = jest.requireActual<{
  execFileSync(
    file: string,
    args: string[],
    options: {
      cwd: string;
      env: Record<string, string | undefined>;
      encoding: "utf8";
      maxBuffer: number;
    }
  ): string;
}>("child_process");

const ROOT = join(__dirname, "..", "..");

// Expo's fingerprint over this project and its modules (config, autolinking, every hashed file):
// about a second per platform here, more on a loaded CI runner. Its budget is the work it does;
// what it checks does not depend on time.
jest.setTimeout(60_000);

type Source = {
  type: string;
  filePath?: string;
  id?: string;
  name?: string;
  contents?: string;
};
type Fingerprint = { sources: Source[] };
type EasJson = { build: { base: unknown; staging: unknown } };

/**
 * Where the card items and files are, which the app and the iOS extension both read: the device's
 * profiles among them (which slot is the account's, where its relays are).
 */
const CARD_SHARED_STORAGE = [
  "src/features/rescue/traces.ts",
  "src/lib/card/app-group-name.ts",
  "src/lib/card/app-group.ts",
  "src/lib/card/card-files.ts",
  "src/lib/card/card-keychain.ts",
  "src/lib/card/extension-dir.ts",
  "src/lib/card/extension-records.ts",
  "src/lib/profiles/account-slot.ts",
  "src/lib/profiles/registry-format.ts",
  "src/lib/profiles/registry-store.ts",
  "src/lib/profiles/slots.ts",
  "src/lib/relays/store.ts"
];

/**
 * The staging fingerprint of `platform`, in a Node process of its own, as the deploy computes it:
 * Expo loads app.config.ts and the plugins with its own loader, not in Jest's module registry.
 */
function stagingFingerprint(platform: "android" | "ios"): Fingerprint {
  const script =
    'require("expo/fingerprint").createFingerprintAsync(process.cwd(), { platforms: [process.argv[1]], silent: true })' +
    ".then((f) => process.stdout.write(JSON.stringify(f)))";
  const output = execFileSync(process.execPath, ["-e", script, platform], {
    cwd: ROOT,
    env: { ...process.env, APP_VARIANT: "staging" },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024
  });
  return JSON.parse(output) as Fingerprint;
}

describe.each(["android", "ios"] as const)("the %s staging native fingerprint", (platform) => {
  let sources: Source[] = [];
  beforeAll(() => {
    ({ sources } = stagingFingerprint(platform));
  });
  const byId = (id: string) => sources.find((source) => source.id === id);
  const paths = () => sources.flatMap(({ filePath }) => filePath ?? []);

  it("holds none of the app's TypeScript but where the card items and files are", () => {
    const appFiles = sources
      .filter(
        ({ type, filePath }) => ["file", "dir"].includes(type) && filePath?.startsWith("src/")
      )
      .map(({ filePath }) => filePath)
      .sort();
    expect(appFiles).toEqual(CARD_SHARED_STORAGE);
  });

  it("holds eas.json's staging build profile only", () => {
    expect(paths()).not.toContain("eas.json");
    const { build } = jest.requireActual<EasJson>("../../eas.json");
    expect(byId("easJson:staging")?.contents).toBe(
      JSON.stringify({ base: build.base, staging: build.staging })
    );
  });

  it("holds the resolved Expo config without the app's version nor build numbers", () => {
    const config = JSON.parse(byId("expoConfig")?.contents ?? "null") as object;
    expect(config).toHaveProperty("android.package");
    expect(config).toHaveProperty("ios.bundleIdentifier");
    expect(config).not.toHaveProperty("version");
    expect(config).not.toHaveProperty("android.versionCode");
    expect(config).not.toHaveProperty("ios.buildNumber");
  });

  it("holds the staging native build number, a positive integer", () => {
    expect(byId("stagingNativeBuild")?.contents).toMatch(/^[1-9][0-9]*$/);
  });

  it("holds the native files, the app's native modules and the native packages' versions", () => {
    expect(paths()).toEqual(
      expect.arrayContaining([
        "scripts/extension-engine.js",
        "assets/images/splash-logo-android.xml",
        "assets/images/splash-logo-android-dark.xml"
      ])
    );
    expect(sources).toContainEqual(
      expect.objectContaining({ type: "dir", filePath: "plugins/card-notification-extension" })
    );
    expect(sources).toContainEqual(
      expect.objectContaining({
        type: "dir",
        filePath: expect.stringMatching(new RegExp(`^modules/[^/]+/${platform}$`))
      })
    );
    for (const name of ["expo", "react-native"]) {
      expect(sources).toContainEqual(expect.objectContaining({ type: "package", name }));
    }
  });
});
