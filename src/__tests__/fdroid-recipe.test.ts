// The F-Droid recipe (fdroid/): F-Droid builds the app from it, and the release builds from it the
// same APKs, which we sign (scripts/fdroid-recipe.js). What it must agree with (the app's version,
// its ABIs, the pinned sources, the toolchain) is checked here, read as text: no YAML parser is a
// dependency of the project.
import { FDROID_ABIS, getBuildNumber } from "../../app.config";
import { version, dependencies } from "../../package.json";

declare const __dirname: string;
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const fs = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
  readdirSync(dir: string): string[];
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options: { recursive: true; force: true }): void;
}>("fs");
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>("os");
const recipeScript = jest.requireActual<{
  RECIPE_VARIABLES: { name: string; required: boolean }[];
  render(text: string, values: Record<string, string | undefined>): string;
  checkPasskeyCertificate(values: Record<string, string | undefined>): void;
  versionCodes(recipe: string): string[];
  writeRecipe(output: string, values: Record<string, string | undefined>): string[];
}>("../../scripts/fdroid-recipe.js");
const prepare = jest.requireActual<{
  BREEZ_SDK_SOURCE: { tag: string; commit: string };
}>("../../scripts/fdroid-prepare.js");

const ROOT = join(__dirname, "..", "..");
const read = (...segments: string[]) => fs.readFileSync(join(ROOT, ...segments), "utf8");
const recipe = read("fdroid", "metadata", "ch.swissbitcoinpay.checkout.yml");

/** The recipe's build entries, as text, each from its `- versionName:` line. */
const buildsStart = recipe.indexOf("\nBuilds:\n") + "\nBuilds:\n".length;
/** Up to the next field of the app (a line that is not indented). */
const buildsEnd = recipe.slice(buildsStart).search(/\n[A-Za-z]/);
const builds = recipe
  .slice(buildsStart, buildsEnd === -1 ? undefined : buildsStart + buildsEnd)
  .split(/\n(?= {2}- versionName: )/)
  .map((entry) => entry.trimEnd());

/** A field of a build entry (`    name: value`, the first one after `  - `), or undefined. */
const field = (build: string, name: string) =>
  new RegExp(`^(?: {4}| {2}- )${name}: (.*)$`, "m").exec(build)?.[1];

const VALUES = {
  EXPO_PUBLIC_BREEZ_API_KEY: "key+/=_-.123",
  EXPO_PUBLIC_OPEN_FOOD_FACTS_EMAIL: "apps@example.com",
  PASSKEY_RP_ID: "pay.example.com",
  FDROID_SIGNING_CERT_SHA256: "0123456789abcdef".repeat(4)
};

/** The values the builds export (the signing certificate's is the recipe's, not the build's). */
const EXPORTED = [
  "EXPO_PUBLIC_BREEZ_API_KEY",
  "EXPO_PUBLIC_OPEN_FOOD_FACTS_EMAIL",
  "PASSKEY_RP_ID"
];

describe("the F-Droid recipe", () => {
  // One APK per ABI (app.config.ts, FDROID_ABIS), each with its own versionCode.
  it("builds this version once per ABI, from its release tag", () => {
    expect(builds).toHaveLength(Object.keys(FDROID_ABIS).length);
    for (const [index, [abi, digit]] of Object.entries(FDROID_ABIS).entries()) {
      const build = builds[index];
      expect(field(build, "versionName")).toBe(version);
      expect(field(build, "versionCode")).toBe(String(getBuildNumber(version) * 10 + digit));
      expect(field(build, "commit")).toBe(`v${version}`);
      expect(build.match(/FDROID_ABI=([\w-]+)/g)).toEqual([
        `FDROID_ABI=${abi}`,
        `FDROID_ABI=${abi}`
      ]);
      expect(build).toContain(`scripts/fdroid-build-breez.sh $$breez-spark-sdk$$ ${abi}\n`);
    }
  });

  it("builds every ABI the same way", () => {
    // Each entry without what makes it its ABI's.
    const [first, ...others] = builds.map((build) =>
      build
        .replace(/versionCode: \d+/, "versionCode:")
        .replace(/FDROID_ABI=[\w-]+/g, "FDROID_ABI=")
        .replace(/\$\$breez-spark-sdk\$\$ [\w-]+/, "$$$$breez-spark-sdk$$$$")
    );
    expect(others).toHaveLength(builds.length - 1);
    for (const other of others) expect(other).toBe(first);
  });

  // Each build exports the same values in its prebuild (Expo's prebuild) and its build (the bundle).
  it("exports the production values, by placeholder, before Expo's prebuild and the bundle", () => {
    for (const build of builds) {
      const exports = build.match(/- export APP_VARIANT=production [\s\S]*?(?=\n {6}- )/g) ?? [];
      expect(exports).toHaveLength(2);
      expect(exports[0]).toBe(exports[1]);
      for (const name of EXPORTED) expect(exports[0]).toContain(`${name}='@${name}@'`);
      expect(exports[0]).toContain("APP_DISTRIBUTION=fdroid");
      expect(exports[0]).toContain("EXPO_PUBLIC_SKIP_POSTINSTALL=1");
      // The Wix plugin's release is the commit's (scripts/wix-plugin-release.json), the same
      // wherever and whenever it is built: the recipe names none, which F-Droid's copy would keep.
      expect(exports[0]).not.toContain("WIX_PLUGIN");
      expect(exports[0]).toContain("EXPO_PUBLIC_GIT_COMMIT=$(git rev-parse\n        HEAD)");
    }
  });

  it("pins its sources and its toolchain", () => {
    const [build] = builds;
    expect(build).toContain(`- breez-spark-sdk@${prepare.BREEZ_SDK_SOURCE.commit}\n`);
    expect(prepare.BREEZ_SDK_SOURCE.tag).toBe(
      dependencies["@breeztech/breez-sdk-spark-react-native"]
    );
    // The Node.js of the project (.nvmrc), checked against its published SHA-256.
    const node = read(".nvmrc").trim();
    expect(build).toContain(`https://nodejs.org/dist/v${node}/node-v${node}-linux-x64.tar.xz\n`);
    expect(build).toMatch(/echo "[0-9a-f]{64} node\.tar\.xz"\n {8}\| sha256sum -c -/);
    expect(build).toMatch(/echo "[0-9a-f]{64} protoc\.zip"\n {8}\| sha256sum -c -/);
    // NDK r27d is 27.3.13750724, the one scripts/fdroid-build-breez.sh requires.
    expect(field(build, "ndk")).toBe("r27d");
    expect(read("scripts", "fdroid-build-breez.sh")).toContain('NDK_REVISION="27.3.13750724"');
  });

  // F-Droid publishes our signed APK of a build when its own build of it is the same: it downloads
  // it from the GitHub release the release workflow publishes (fdroid-publish), and accepts our
  // certificate only.
  it("names our signed APKs and our certificate", () => {
    expect(recipe).toContain(
      "\nBinaries: https://github.com/SwissBitcoinPay/app/releases/download/v%v/ch.swissbitcoinpay.checkout_%c.apk\n"
    );
    expect(recipe).toContain('\nAllowedAPKSigningKeys: "@FDROID_SIGNING_CERT_SHA256@"\n');
    expect(recipeScript.versionCodes(recipe)).toEqual(
      Object.values(FDROID_ABIS).map((digit) => String(getBuildNumber(version) * 10 + digit))
    );
  });

  // F-Droid finds a new version by itself (fdroidserver's checkupdates, UpdateCheckMode Tags): at
  // each release tag, it reads this file as the tag has it (UpdateCheckData: the first match of
  // each expression, group 1), makes the versionCodes of the VercodeOperation from it, and copies
  // its last builds, in order, for the new codes, sorted (fdroid/README.md).
  it("tells F-Droid each new version and its versionCodes, from this file at the release tag", () => {
    const fieldOf = (name: string) => new RegExp(`^${name}: (.*)$`, "m").exec(recipe)?.[1];
    const [file, codeExpression, versionFile, versionExpression] =
      fieldOf("UpdateCheckData")!.split("|");
    expect(file).toBe("fdroid/metadata/ch.swissbitcoinpay.checkout.yml");
    // ".": the versionName from the same file.
    expect(versionFile).toBe(".");
    const code = new RegExp(codeExpression).exec(recipe)?.[1];
    expect(new RegExp(versionExpression).exec(recipe)?.[1]).toBe(version);

    const operations = [...recipe.matchAll(/^ {2}- "(%c(?: \+ \d+)?)"$/gm)].map(
      (match) => match[1]
    );
    expect(recipe).toContain(
      `\nVercodeOperation:\n${operations.map((op) => `  - "${op}"\n`).join("")}`
    );
    // fdroidserver's own check of an operation (VERCODE_OPERATION_RE).
    for (const operation of operations) expect(operation).toMatch(/^([ 0-9/*+-]|%c)+$/);
    const codes = operations
      .map((operation) => {
        const [, add] = /^%c(?: \+ (\d+))?$/.exec(operation)!;
        return Number(code) + Number(add ?? 0);
      })
      .sort((a, b) => a - b)
      .map(String);
    expect(codes).toEqual(recipeScript.versionCodes(recipe));

    expect(fieldOf("AutoUpdateMode")).toBe("Version");
    const [mode, pattern] = fieldOf("UpdateCheckMode")!.split(" ");
    expect(mode).toBe("Tags");
    expect(new RegExp(pattern).test(`v${version}`)).toBe(true);
    expect(new RegExp(pattern).test(`v${version}-rc.1`)).toBe(false);
    expect(fieldOf("CurrentVersion")).toBe(version);
    expect(fieldOf("CurrentVersionCode")).toBe(codes[codes.length - 1]);
  });

  // fdroiddata holds rustup's already: its copy here is for the release's build (fdroid/README.md).
  it("has each source library it uses", () => {
    const named = [...builds[0].matchAll(/^ {6}- ([\w-]+)@/gm)].map((match) => match[1]);
    const own = fs
      .readdirSync(join(ROOT, "fdroid", "srclibs"))
      .map((file) => file.replace(/\.yml$/, ""));
    expect(named.sort()).toEqual(own.sort());
  });
});

describe("the F-Droid recipe's values", () => {
  it("writes each value in, and leaves no placeholder", () => {
    const rendered = recipeScript.render(recipe, VALUES);
    expect(rendered).not.toMatch(/@[A-Z_]+@/);
    expect(rendered).toContain("PASSKEY_RP_ID='pay.example.com'");
    expect(rendered.split(VALUES.EXPO_PUBLIC_BREEZ_API_KEY)).toHaveLength(builds.length * 2 + 1);
  });

  it("refuses a missing required value, and leaves an optional one empty", () => {
    expect(() => recipeScript.render(recipe, { ...VALUES, PASSKEY_RP_ID: "" })).toThrow(
      /PASSKEY_RP_ID is not set/
    );
    expect(
      recipeScript.render(recipe, { ...VALUES, EXPO_PUBLIC_OPEN_FOOD_FACTS_EMAIL: undefined })
    ).toContain("EXPO_PUBLIC_OPEN_FOOD_FACTS_EMAIL=''");
  });

  // A value stands between single quotes in a command: it cannot add one of its own.
  it("refuses a value that could change the recipe's commands", () => {
    for (const value of ["a'b", "a b", "a\nb", "a#b", "$(id)", "a`b", "a\\b", 'a"b']) {
      expect(() =>
        recipeScript.render(recipe, { ...VALUES, EXPO_PUBLIC_BREEZ_API_KEY: value })
      ).toThrow(/cannot take/);
    }
  });

  it("refuses a signing certificate that is not a SHA-256", () => {
    for (const value of [
      "0123",
      "0123456789ABCDEF".repeat(4),
      `${VALUES.FDROID_SIGNING_CERT_SHA256}0`
    ]) {
      expect(() =>
        recipeScript.render(recipe, { ...VALUES, FDROID_SIGNING_CERT_SHA256: value })
      ).toThrow(/FDROID_SIGNING_CERT_SHA256 holds a value/);
    }
    expect(() =>
      recipeScript.render(recipe, { ...VALUES, FDROID_SIGNING_CERT_SHA256: "" })
    ).toThrow(/FDROID_SIGNING_CERT_SHA256 is not set/);
  });

  // Android refuses the passkeys of an app whose certificate the RP ID's host does not list
  // (assetlinks.json, scripts/passkey-association.js): F-Droid's APKs could open no wallet.
  it("refuses a signing certificate the passkeys' association file does not list", () => {
    const certificate = VALUES.FDROID_SIGNING_CERT_SHA256;
    const listed = certificate.toUpperCase().match(/../g)?.join(":") ?? "";
    const play = "AB:".repeat(31) + "AB";
    expect(() =>
      recipeScript.checkPasskeyCertificate({
        FDROID_SIGNING_CERT_SHA256: certificate,
        PASSKEY_ANDROID_CERT_SHA256: `${play}, ${listed.toLowerCase()}`
      })
    ).not.toThrow();
    expect(() =>
      recipeScript.checkPasskeyCertificate({
        FDROID_SIGNING_CERT_SHA256: certificate,
        PASSKEY_ANDROID_CERT_SHA256: play
      })
    ).toThrow(/not in PASSKEY_ANDROID_CERT_SHA256/);
    expect(() =>
      recipeScript.checkPasskeyCertificate({ FDROID_SIGNING_CERT_SHA256: certificate })
    ).toThrow(/not in PASSKEY_ANDROID_CERT_SHA256/);
    expect(() =>
      recipeScript.checkPasskeyCertificate({
        FDROID_SIGNING_CERT_SHA256: "",
        PASSKEY_ANDROID_CERT_SHA256: listed
      })
    ).toThrow(/not a SHA-256/);
  });

  it("refuses a placeholder it does not know", () => {
    expect(() => recipeScript.render("export X='@OTHER_VALUE@'\n", VALUES)).toThrow(
      /still holds @OTHER_VALUE@/
    );
  });

  it("writes the metadata and the source libraries as fdroiddata lays them out", () => {
    const dir = fs.mkdtempSync(join(tmpdir(), "fdroid-recipe-"));
    try {
      expect(recipeScript.writeRecipe(dir, VALUES)).toEqual(recipeScript.versionCodes(recipe));
      expect(fs.readdirSync(join(dir, "metadata"))).toEqual(["ch.swissbitcoinpay.checkout.yml"]);
      expect(fs.readdirSync(join(dir, "srclibs")).sort()).toEqual(
        fs.readdirSync(join(ROOT, "fdroid", "srclibs")).sort()
      );
      expect(
        fs.readFileSync(join(dir, "metadata", "ch.swissbitcoinpay.checkout.yml"), "utf8")
      ).toBe(recipeScript.render(recipe, VALUES));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
