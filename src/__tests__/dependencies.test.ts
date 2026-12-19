// The dependency rules of AGENTS.md ("Commands") that `npm ls --all` cannot see: a version range
// that peers accept, but that the project's rules do not.
import packageJson from "../../package.json";

// Node's types are not loaded (tsconfig `types` only lists jest): only what this test needs.
declare const __dirname: string;
const { readFileSync, readdirSync } = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
  readdirSync(path: string): string[];
}>("fs");
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const { createRequire } = jest.requireActual<{
  createRequire(file: string): { resolve(request: string): string };
}>("module");

const ROOT = join(__dirname, "..", "..");

type Manifest = { version: string; peerDependencies?: Record<string, string> };

function readManifest(file: string): Manifest {
  return JSON.parse(readFileSync(file, "utf8")) as Manifest;
}

/** "19.2" of "19.2.3" or "^19.2.0". */
function minorLine(version: string): string | undefined {
  return /(\d+\.\d+)\.\d+/.exec(version)?.[1];
}

describe("dependencies", () => {
  // The web build and the React Native build of the Breez SDK are upgraded together, each pinned
  // exactly: Breez upgrades are deliberate, reviewed changes.
  it("pins both builds of the Breez SDK to one exact version", () => {
    const { dependencies } = packageJson as { dependencies: Record<string, string> };
    const native = dependencies["@breeztech/breez-sdk-spark-react-native"];
    expect(native).toMatch(/^\d+\.\d+\.\d+$/);
    expect(dependencies["@breeztech/breez-sdk-spark"]).toBe(native);
  });

  // The v2 app's values are read with the very library that wrote them (react-native-keychain
  // 10.0.0, the v2 app's: src/lib/legacy-v2/store.ts): another version could read another layout.
  // The v2 wallet's transfer signs with @scure (src/lib/legacy-v2/wallet.ts), of the author of
  // @noble, on @noble's own version: two copies of the curves would never meet in one key.
  it("pins the v2 app's reader and the Bitcoin libraries exactly, on one @noble version", () => {
    const { dependencies } = packageJson as { dependencies: Record<string, string> };
    expect(dependencies["react-native-keychain"]).toBe("10.0.0");
    for (const name of ["@scure/bip32", "@scure/btc-signer", "@noble/curves", "@noble/hashes"]) {
      expect(dependencies[name]).toMatch(/^\d+\.\d+\.\d+$/);
    }
    for (const name of ["@scure/bip32", "@scure/btc-signer"]) {
      const manifest = readManifest(
        join(ROOT, "node_modules", name, "package.json")
      ) as Manifest & {
        dependencies?: Record<string, string>;
      };
      expect(manifest.dependencies?.["@noble/curves"]).toBe(dependencies["@noble/curves"]);
      expect(manifest.dependencies?.["@noble/hashes"]).toBe(dependencies["@noble/hashes"]);
    }
  });

  // test-renderer follows React's minor line (1.2.x: react-reconciler ~0.33.0, React 19.2). Its
  // reconciler's peer range (^19.2.0) also accepts a later React: nothing else tells that
  // test-renderer has to move with React.
  it("renders the tests with the reconciler of React's own minor version", () => {
    const testRenderer = join(ROOT, "node_modules", "test-renderer", "package.json");
    const reconciler = readManifest(
      createRequire(testRenderer).resolve("react-reconciler/package.json")
    );
    const react = readManifest(join(ROOT, "node_modules", "react", "package.json"));
    const reconcilerReact = reconciler.peerDependencies?.react ?? "";
    expect(minorLine(reconcilerReact)).toBeDefined();
    expect(minorLine(reconcilerReact)).toBe(minorLine(react.version));
  });

  // Reanimated 4.5.1, the SDK's version, dropped a settled animated value before React had it: on
  // Android, once the app came back from a system sheet ("Share"), React put the value it
  // rendered first back, and the invoice's QR, faded in from opacity 0, vanished
  // (software-mansion/react-native-reanimated#9574, #9635; fixed by #9527 in 4.5.3, on the native
  // side). Up to 4.5.5, a layout transition's last frame was dropped when it settled in the frame
  // it came: one of no length never moved its view, and a panel (Sheet, sheet-layout.ts) kept an
  // earlier frame, its content out of the screen (#10171, in 4.6.0). Expo's version check skips
  // Reanimated and its Worklets (`expo.install.exclude`) only while the SDK's versions are older:
  // once they are not, both go back to the SDK's versions, unexcluded.
  it("keeps Reanimated's fixes, excluded from Expo's check only while needed", () => {
    const excluded =
      (packageJson as { expo: { install?: { exclude?: string[] } } }).expo.install?.exclude ?? [];
    for (const [name, fixed] of [
      ["react-native-reanimated", FIXED_REANIMATED],
      ["react-native-worklets", installedVersion("react-native-worklets")]
    ] as const) {
      expect(compareVersions(installedVersion(name), fixed)).toBeGreaterThanOrEqual(0);
      if (compareVersions(bundledVersion(name), fixed) < 0) {
        expect(excluded).toContain(name);
      } else {
        expect(excluded).not.toContain(name);
      }
    }
  });

  // The web app reads barcodes with expo-camera's `barcode-detector`, whose ZXing reader loads the
  // app's own .wasm (src/features/catalog/barcode-engine.web.ts) instead of jsDelivr's: the very
  // file of the ZXing version that package was built with, else the reader fails to load. One copy
  // of the package (expo-camera's is the app's), each pinned exactly: upgraded together.
  it("serves the web app the very ZXing .wasm its barcode reader was built with", () => {
    const { dependencies } = packageJson as { dependencies: Record<string, string> };
    expect(dependencies["barcode-detector"]).toMatch(/^\d+\.\d+\.\d+$/);
    expect(dependencies["zxing-wasm"]).toMatch(/^\d+\.\d+\.\d+$/);
    expect(installedVersion("barcode-detector")).toBe(dependencies["barcode-detector"]);
    expect(installedVersion("zxing-wasm")).toBe(dependencies["zxing-wasm"]);
    // expo-camera resolves the app's copy: one ZXing module, made with the app's .wasm.
    const fromCamera = createRequire(join(ROOT, "node_modules", "expo-camera", "package.json"));
    const fromApp = createRequire(join(ROOT, "package.json"));
    expect(fromCamera.resolve("barcode-detector")).toBe(fromApp.resolve("barcode-detector"));

    const reader = jest.requireActual<{ ZXING_WASM_VERSION: string; ZXING_WASM_SHA256: string }>(
      "barcode-detector/ponyfill"
    );
    expect(reader.ZXING_WASM_VERSION).toBe(dependencies["zxing-wasm"]);
    const { createHash } = jest.requireActual<{
      createHash(algorithm: string): {
        update(data: Uint8Array): { digest(encoding: "hex"): string };
      };
    }>("crypto");
    const { readFileSync: readBytes } = jest.requireActual<{
      readFileSync(file: string): Uint8Array;
    }>("fs");
    const wasm = readBytes(
      join(ROOT, "node_modules", "zxing-wasm", "dist", "reader", "zxing_reader.wasm")
    );
    expect(createHash("sha256").update(wasm).digest("hex")).toBe(reader.ZXING_WASM_SHA256);
  });

  // Expo SDK 57's expo-modules-core accepts Worklets up to 0.10 only (an optional peer: it
  // compiles its worklets integration with them), Reanimated 4.7 needs 0.13. Its integration
  // compiles with 0.13 (checked against Worklets 0.13.0, which Expo SDK 58 ships with
  // Reanimated 4.7.1): the override lifts that range, only while it does not accept the version.
  it("lifts expo-modules-core's Worklets range only while it refuses the installed version", () => {
    const range =
      readManifest(join(ROOT, "node_modules", "expo-modules-core", "package.json"))
        .peerDependencies?.["react-native-worklets"] ?? "*";
    const overrides = (packageJson as { overrides?: Record<string, string> }).overrides ?? {};
    if (satisfies(installedVersion("react-native-worklets"), range)) {
      expect(overrides).not.toHaveProperty("react-native-worklets");
    } else {
      expect(overrides["react-native-worklets"]).toBe("$react-native-worklets");
    }
  });

  // A deprecated package of the tree is replaced by a newer version that some dependents' ranges
  // refuse: a direct dependency, given to the whole tree by an override (`"name": "$name"`, which
  // the weekly update moves on). ESLint 9 is out of support, and Expo's lint config and plugins
  // accept up to 9 only. Every glob below 14 is deprecated, and Jest asks for 13 and 10, its
  // coverage's test-exclude for 10 and 7 (with inflight). jsdom below 27.4 depends on the
  // deprecated whatwg-encoding, and jest-expo's environment asks for 26. Each override goes once no
  // range of the tree refuses the version.
  it("lifts the tree's ranges on the replaced packages only while one refuses their version", () => {
    const { devDependencies, overrides = {} } = packageJson as {
      devDependencies: Record<string, string>;
      overrides?: Record<string, string>;
    };
    const packages = Object.entries(lockfile().packages).filter(([location]) => location !== "");
    for (const name of LIFTED) {
      const installed = installedVersion(name);
      const refused = packages.filter(([, entry]) =>
        [entry.dependencies, entry.optionalDependencies, entry.peerDependencies].some(
          (ranges) => ranges?.[name] !== undefined && !satisfies(installed, ranges[name])
        )
      );
      if (refused.length > 0) {
        expect([name, overrides[name]]).toEqual([name, `$${name}`]);
        expect([name, devDependencies[name]]).toEqual([name, installed]);
        const copies = packages
          .filter(([location, entry]) => (entry.name ?? packageName(location)) === name)
          .map(([location]) => location);
        expect([name, copies]).toEqual([name, [`node_modules/${name}`]]);
      } else {
        expect([name, overrides[name]]).toEqual([name, undefined]);
        // Only there for the override: no code of the project uses it.
        if (name === "glob") expect([name, devDependencies[name]]).toEqual([name, undefined]);
      }
    }
  });

  // The glob the override gives the tree is the one Jest walks the disk with, by `glob.sync` only:
  // its runtime for a module's siblings, its reporters and test-exclude for the coverage's files.
  it("gives Jest a glob whose sync walk finds the project's files", () => {
    const { glob } = jest.requireActual<{
      glob: { sync(pattern: string, options: Record<string, unknown>): string[] };
    }>("glob");
    const pattern = join(ROOT, "src", "__tests__", "dependencies.test.*");
    expect(glob.sync(pattern, { windowsPathsNoEscape: true })).toEqual([
      join(ROOT, "src", "__tests__", "dependencies.test.ts")
    ]);
    expect(
      glob.sync("dependencies.*.ts", { cwd: join(ROOT, "src", "__tests__"), nodir: true })
    ).toEqual(["dependencies.test.ts"]);
  });

  // One Node everywhere: .nvmrc for the GitHub jobs (setup-node) and nvm, eas.json for EAS Build,
  // each EAS workflow's `defaults.tools.node` for its other jobs (fingerprint, update, submit: they
  // run on the image's own Node otherwise, and eas.json's `node` does not reach them).
  it("runs on the Node version of .nvmrc, in GitHub's jobs and EAS's jobs", () => {
    const node = nvmrc();
    expect(node).toMatch(/^\d+\.\d+\.\d+$/);
    const eas = JSON.parse(readFileSync(join(ROOT, "eas.json"), "utf8")) as {
      build: { base: { node?: string } };
    };
    expect(eas.build.base.node).toBe(node);
    const workflows = readdirSync(join(ROOT, ".eas", "workflows")).filter((file) =>
      file.endsWith(".yml")
    );
    expect(workflows).toEqual(
      expect.arrayContaining(["deploy-staging.yml", "release-production.yml"])
    );
    for (const file of workflows) {
      const workflow = readFileSync(join(ROOT, ".eas", "workflows", file), "utf8");
      // Read as text: no YAML parser is a dependency of the project.
      expect([file, /^defaults:\n {2}tools:\n {4}node: "([^"\n]*)"$/m.exec(workflow)?.[1]]).toEqual(
        [file, node]
      );
    }
    // Every GitHub job that runs Node sets it up from .nvmrc: none names a version of its own, none
    // runs the runner's own Node.
    let setups = 0;
    for (const file of readdirSync(join(ROOT, ".github", "workflows"))) {
      for (const [id, job] of workflowJobs(file)) {
        const steps = job.split(/\n {6}- /).slice(1);
        const setup = steps.filter((step) => step.includes("uses: actions/setup-node@"));
        setups += setup.length;
        for (const step of setup) {
          expect([file, id, /^ {10}node-version-file: \.nvmrc$/m.test(step)]).toEqual([
            file,
            id,
            true
          ]);
          expect([file, id, step.includes("node-version:")]).toEqual([file, id, false]);
        }
        const runsNode = steps.some((step) =>
          /(?:^|[\s;&|(])(?:node|npm|npx) /m.test(step.replace(/^.*\buses: .*$/m, ""))
        );
        if (runsNode) expect([file, id, setup.length]).toEqual([file, id, 1]);
      }
    }
    expect(setups).toBeGreaterThan(0);
  });

  // expo-doctor checks the packages' versions with `expo install --check`, which reads the versions
  // Expo's servers recommend that day before the list the installed `expo` ships: a publication of
  // Expo's would fail every pull request, even one that changes no package. EXPO_OFFLINE, which
  // expo-doctor passes on to it, keeps the installed list only, which the lockfile changes. The
  // CI's `doctor` reads that one, and a check that cannot reach Expo's API warns there instead of
  // failing; `doctor:latest`, run on demand, reads the servers', network errors included. Both run
  // the same exact expo-doctor.
  it("checks the packages in CI against the installed expo's list, Expo's servers' on demand", () => {
    const { scripts } = packageJson as { scripts: Record<string, string> };
    const doctor = scriptParts(scripts.doctor);
    expect(doctor.env).toEqual({ EXPO_OFFLINE: "1", EXPO_DOCTOR_WARN_ON_NETWORK_ERRORS: "1" });
    expect(doctor.command).toMatch(/^npx expo-doctor@\d+\.\d+\.\d+$/);
    expect(scriptParts(scripts["doctor:latest"])).toEqual({ env: {}, command: doctor.command });

    const ci = new Map(workflowJobs("ci.yml"));
    expect(ci.get("checks")).toMatch(/^ {6}- run: npm run doctor$/m);
    // No workflow runs expo-doctor otherwise: the servers' list would decide a check's result.
    for (const file of readdirSync(join(ROOT, ".github", "workflows"))) {
      for (const [id, job] of workflowJobs(file)) {
        expect([file, id, /\bexpo-doctor\b|\bdoctor:latest\b/.test(job)]).toEqual([
          file,
          id,
          false
        ]);
      }
    }
  });

  // npm checks devEngines before it installs or runs a script, and stops on another Node
  // (EBADDEVENGINES): Node 24 only, .nvmrc's.
  it("lets npm run on the Node of .nvmrc, Node 24 only", () => {
    const { runtime } = devEngines();
    expect(runtime).toMatchObject({ name: "node", onFail: "error" });
    expect([nvmrc(), satisfies(nvmrc(), runtime.version)]).toEqual([nvmrc(), true]);
    for (const version of ["22.22.2", "23.11.1", "24.22.1", "25.0.0", "26.0.0"]) {
      expect([version, satisfies(version, runtime.version)]).toEqual([version, false]);
    }
  });

  // The npm of .nvmrc's Node (setup-node, EAS Build: neither has a field for npm), or npm 12, which
  // is npm 11 with other defaults for git dependencies and install scripts: .npmrc and
  // allowScripts set them as npm 11 has them, both install the same node_modules. 11.19.1 is the
  // first npm 11 that reads them.
  it("lets npm 11 and npm 12 install, and refuses another npm", () => {
    const npm = devEngines().packageManager;
    expect(npm).toMatchObject({ name: "npm", onFail: "error" });
    // A new .nvmrc names here the npm its Node ships with (nodejs.org/dist/index.json).
    const bundled = NPM_OF_NODE[nvmrc()];
    expect([nvmrc(), bundled]).toEqual([nvmrc(), expect.stringMatching(/^\d+\.\d+\.\d+$/)]);
    for (const version of ["11.19.1", bundled, "12.2.2"]) {
      expect([version, satisfies(version, npm.version)]).toEqual([version, true]);
    }
    for (const version of ["10.9.7", "11.19.0", "12.0.0", "13.0.0"]) {
      expect([version, satisfies(version, npm.version)]).toEqual([version, false]);
    }
  });

  // npm 12 fetches no git dependency by default (`allow-git`: none, EALLOWGIT), npm 11 all of them:
  // .npmrc sets npm 11's default for both. Each one is fetched by its commit, and is a known one: a
  // new git dependency is a reviewed change.
  it("installs the lockfile's git dependencies with npm 12 too, each by its commit", () => {
    const fromGit = Object.values(lockfile().packages)
      .map((entry) => entry.resolved)
      .filter((resolved): resolved is string => resolved?.startsWith("git+") ?? false);
    const repositories = fromGit.map((resolved) => {
      const match =
        /^git\+(?:ssh:\/\/git@|https:\/\/)github\.com\/([\w.-]+\/[\w.-]+?)\.git#[0-9a-f]{40}$/.exec(
          resolved
        );
      expect([resolved, match !== null]).toEqual([resolved, true]);
      return match?.[1];
    });
    expect(repositories.sort()).toEqual(GIT_DEPENDENCIES);
    const npmrc = readFileSync(join(ROOT, ".npmrc"), "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"));
    if (fromGit.length > 0) expect(npmrc).toContain("allow-git=all");
  });

  // npm 12 runs a dependency's install script only when package.json's allowScripts approves it;
  // npm 11 runs it anyway, with a notice. Each one approved at its version, and nothing else, but
  // those left unapproved (UNAPPROVED_SCRIPTS), whose run changes nothing: both npms install the
  // same node_modules, and a new script, or a new version of one, is a reviewed change.
  it("approves each install script of the lockfile, at its version", () => {
    const withScripts = Object.entries(lockfile().packages)
      .filter(([path, entry]) => path !== "" && entry.hasInstallScript)
      .map(
        ([path, entry]) => `${path.slice(path.lastIndexOf("node_modules/") + 13)}@${entry.version}`
      );
    expect(withScripts.length).toBeGreaterThan(0);
    for (const [key, scripts] of Object.entries(UNAPPROVED_SCRIPTS)) {
      expect(withScripts).toContain(key);
      const name = key.slice(0, key.lastIndexOf("@"));
      const shipped = (
        JSON.parse(readFileSync(join(ROOT, "node_modules", name, "package.json"), "utf8")) as {
          scripts?: Record<string, string>;
        }
      ).scripts;
      const install = Object.fromEntries(
        ["preinstall", "install", "postinstall"].flatMap((hook) =>
          shipped?.[hook] === undefined ? [] : [[hook, shipped[hook]]]
        )
      );
      expect({ key, install }).toEqual({ key, install: scripts });
    }
    const { allowScripts } = packageJson as unknown as { allowScripts: Record<string, unknown> };
    expect(allowScripts).toEqual(
      Object.fromEntries(
        withScripts.filter((key) => !(key in UNAPPROVED_SCRIPTS)).map((key) => [key, true])
      )
    );
  });

  // The iOS extension's engine reads URLs with whatwg-url-minimum (src/lib/engine/runtime/), the
  // very package Expo installs as the app's URL (expo/src/winter/url.ts): one copy, pinned, so that
  // a URL (a payee's verify URL, payee-proof.ts) reads the same in the app and the extension.
  it("pins the engine's URL to the one Expo gives the app, a single copy", () => {
    const { dependencies } = packageJson as { dependencies: Record<string, string> };
    const pinned = dependencies["whatwg-url-minimum"];
    expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
    const fromApp = createRequire(join(ROOT, "package.json")).resolve(
      "whatwg-url-minimum/package.json"
    );
    const fromExpo = createRequire(
      createRequire(join(ROOT, "package.json")).resolve("expo/package.json")
    ).resolve("whatwg-url-minimum/package.json");
    expect(fromExpo).toBe(fromApp);
    expect(readManifest(fromApp).version).toBe(pinned);
  });
});

type Engine = { name: string; version: string; onFail?: string };

/** The npm each official Node of .nvmrc ships with (nodejs.org/dist/index.json). */
const NPM_OF_NODE: Record<string, string> = { "24.24.0": "11.21.3" };

/** The lockfile's git dependencies (GitHub's owner/repository), sorted. */
const GIT_DEPENDENCIES = ["breez/uniffi-bindgen-react-native"];

/**
 * The lockfile's install scripts left unapproved (allowScripts), by package at its version, each
 * with the scripts it ships: npm 12 skips them, npm 11 runs them to no effect.
 * - Stripe Terminal's React Native SDK: its postinstall removes `node_modules/@types/minimatch` in
 *   its own folder, where the installed package has no node_modules.
 */
const UNAPPROVED_SCRIPTS: Record<string, Record<string, string>> = {
  "@stripe/stripe-terminal-react-native@6.0.0": {
    postinstall: "rm -rf node_modules/@types/minimatch  # Auto-runs after yarn/npm install"
  }
};

/**
 * Each job of a GitHub workflow (`.github/workflows/<file>`) as `[id, its text]`, comment lines
 * left out. Read as text: no YAML parser is a dependency of the project.
 */
function workflowJobs(file: string): [string, string][] {
  const workflow = readFileSync(join(ROOT, ".github", "workflows", file), "utf8")
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");
  return workflow
    .slice(workflow.indexOf("\njobs:\n"))
    .split(/\n(?= {2}[a-z][\w-]*:\n)/)
    .slice(1)
    .map((job) => [job.slice(2, job.indexOf(":")), job]);
}

/** A package.json script's leading `NAME=value` assignments, and the command after them. */
function scriptParts(script = ""): { env: Record<string, string>; command: string } {
  const env: Record<string, string> = {};
  let command = script.trim();
  let match: RegExpExecArray | null;
  while ((match = /^([A-Z_][A-Z0-9_]*)=(\S*)\s+/.exec(command)) !== null) {
    env[match[1]] = match[2];
    command = command.slice(match[0].length);
  }
  return { env, command };
}

/** The Node version of .nvmrc. */
function nvmrc(): string {
  return readFileSync(join(ROOT, ".nvmrc"), "utf8").trim();
}

/** The packages given to the whole tree by an override while a range refuses their version. */
const LIFTED = ["eslint", "glob", "jsdom"];

type LockEntry = {
  name?: string;
  version?: string;
  resolved?: string;
  hasInstallScript?: boolean;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

/** The package name of a lockfile location ("node_modules/a/node_modules/@b/c" → "@b/c"). */
function packageName(location: string): string {
  return location.slice(location.lastIndexOf("node_modules/") + "node_modules/".length);
}

function lockfile(): { packages: Record<string, LockEntry> } {
  return JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")) as {
    packages: Record<string, LockEntry>;
  };
}

/** package.json's devEngines: what npm checks before it installs or runs a script. */
function devEngines(): { runtime: Engine; packageManager: Engine } {
  return (packageJson as unknown as { devEngines: { runtime: Engine; packageManager: Engine } })
    .devEngines;
}

/**
 * The first Reanimated that keeps a settled value until React has it (#9527) and applies a
 * layout transition's last frame (#10171).
 */
const FIXED_REANIMATED = "4.6.0";

/** The version of `name` in node_modules. */
function installedVersion(name: string): string {
  return readManifest(join(ROOT, "node_modules", name, "package.json")).version;
}

/** The SDK's version of `name`: at least what `expo install` picks (a range's lower bound). */
function bundledVersion(name: string): string {
  const bundled = JSON.parse(
    readFileSync(join(ROOT, "node_modules", "expo", "bundledNativeModules.json"), "utf8")
  ) as Record<string, string>;
  return lowerBound(bundled[name]);
}

/** Whether `version` is in `range` (npm's semver, as npm reads peer ranges). */
function satisfies(version: string, range: string): boolean {
  const semver = jest.requireActual<{ satisfies(version: string, range: string): boolean }>(
    "semver"
  );
  return semver.satisfies(version, range);
}

/** "4.6.0" of "4.6.0", "~4.6.0" or "^4.6.0"; anything else is not a range this test reads. */
function lowerBound(range: string): string {
  const match = /^[~^]?(\d+\.\d+\.\d+)$/.exec(range);
  if (!match) throw new Error(`Not a version range this test reads: ${range}`);
  return match[1];
}

/** Negative when `a` comes before `b` ("4.5.1" before "4.5.3"), 0 when equal. */
function compareVersions(a: string, b: string): number {
  const parts = (version: string) => {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
    if (!match) throw new Error(`Not an exact version: ${version}`);
    return match.slice(1).map(Number);
  };
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}
