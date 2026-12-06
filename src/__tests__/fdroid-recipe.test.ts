// The F-Droid recipe (fdroid/): F-Droid builds the app from it, and the release builds from it the
// same APKs, which we sign (scripts/fdroid-recipe.js). What it must agree with (the app's version,
// its ABIs, the pinned sources, the toolchain, the layout fdroiddata's CI requires) is checked
// here, read as text: no YAML parser is a dependency of the project.
import { FDROID_ABIS, getBuildNumber } from "../../app.config";
import { version, dependencies } from "../../package.json";
import rewritemeta from "./fixtures/fdroid/rewritemeta-values.json";

declare const __dirname: string;
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const fs = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
  readdirSync(dir: string): string[];
  existsSync(path: string): boolean;
  mkdtempSync(prefix: string): string;
  writeFileSync(file: string, content: string): void;
  rmSync(path: string, options: { recursive: true; force: true }): void;
}>("fs");
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>("os");
const { execFileSync } = jest.requireActual<{
  execFileSync(
    file: string,
    args: string[],
    options: {
      encoding: "utf8";
      env?: Record<string, string | undefined>;
      stdio?: ("ignore" | "pipe")[];
    }
  ): string;
}>("child_process");
declare const process: { execPath: string; env: Record<string, string | undefined> };
type Values = Record<string, string | undefined>;
const recipeScript = jest.requireActual<{
  RECIPE_VARIABLES: { name: string; required: boolean }[];
  apkNames(recipe: string): Record<string, string>;
  render(text: string, values: Values): string;
  fold(line: string): string;
  fdroiddataFile(recipe: string, current: string): string;
  splitBuilds(file: string): { head: string; builds: string[]; tail: string };
  checkPasskeyCertificate(values: Values): void;
  versionCodes(recipe: string): string[];
  writeRecipe(output: string, values: Values, source?: string, current?: string): string[];
}>("../../scripts/fdroid-recipe.js");
const prepare = jest.requireActual<{
  BREEZ_SDK_SOURCE: { tag: string; commit: string };
}>("../../scripts/fdroid-prepare.js");

const ROOT = join(__dirname, "..", "..");
const read = (...segments: string[]) => fs.readFileSync(join(ROOT, ...segments), "utf8");
const recipe = read("fdroid", "metadata", "ch.swissbitcoinpay.checkout.yml");
const fdroiddataExcerpt = read("src", "__tests__", "fixtures", "fdroid", "fdroiddata-excerpt.yml");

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

/** The commands of a build's list `name` (`sudo`, `build`…), each folded line joined again. */
function commands(build: string, name: string): string[] {
  const start = build.indexOf(`\n    ${name}:\n`);
  if (start === -1) return [];
  const lines = build.slice(start + `\n    ${name}:\n`.length).split("\n");
  const list: string[] = [];
  for (const line of lines) {
    if (line.startsWith("      - ")) list.push(line.slice(8));
    else if (line.startsWith("        ")) list[list.length - 1] += ` ${line.trim()}`;
    else break;
  }
  return list;
}

/** A field of the app (`Name: value`, its folded lines joined again), or undefined. */
function appField(text: string, name: string): string | undefined {
  const match = new RegExp(`^${name}: ?(.*)((?:\\n {2}\\S.*)*)$`, "m").exec(text);
  if (!match) return undefined;
  return [match[1], ...match[2].split("\n").map((line) => line.trim())]
    .filter((part) => part !== "")
    .join(" ");
}

const VALUES = {
  EXPO_PUBLIC_BREEZ_API_KEY: "key+/=_-.123",
  EXPO_PUBLIC_OPEN_FOOD_FACTS_EMAIL: "apps@example.com",
  PASSKEY_RP_ID: "pay.example.com",
  FDROID_SIGNING_CERT_SHA256: "0123456789abcdef".repeat(4)
};

/** Where the release workflow attaches our signed APKs: the GitHub release of the version's tag. */
const RELEASE_DOWNLOAD = "https://github.com/SwissBitcoinPay/app/releases/download/v%v/";

/** The name of an ABI's APK on the GitHub release. */
const apkName = (abi: string) => `ch.swissbitcoinpay.checkout_${abi}.apk`;

/** Each build's versionCode, as text, and its ABI (app.config.ts, FDROID_ABIS). */
const BUILD_ABIS = Object.entries(FDROID_ABIS).map(([abi, digit]) => ({
  abi,
  code: String(getBuildNumber(version) * 10 + digit)
}));

/** The values the builds export (the signing certificate's is the recipe's, not the build's). */
const EXPORTED = [
  "EXPO_PUBLIC_BREEZ_API_KEY",
  "EXPO_PUBLIC_OPEN_FOOD_FACTS_EMAIL",
  "PASSKEY_RP_ID"
];

/**
 * The F-Droid build's Debian packages: the recipe's sudo commands, as given to F-Droid. Trixie's
 * first (gcc, the C library's headers, protoc and its well-known types), then bookworm's JDK 17,
 * then forky, which only Node.js and npm come from (fdroid/README.md).
 */
const SUDO =
  "    sudo:\n" +
  '      - echo "deb https://deb.debian.org/debian bookworm main" > /etc/apt/sources.list.d/bookworm.list\n' +
  "      - apt-get update\n" +
  "      - apt-get install -y --no-install-recommends gcc libc6-dev libprotobuf-dev protobuf-compiler\n" +
  "      - apt-get install -y --no-install-recommends -t bookworm openjdk-17-jdk-headless\n" +
  '      - echo "deb https://deb.debian.org/debian forky main" > /etc/apt/sources.list.d/forky.list\n' +
  "      - apt-get update\n" +
  "      - apt-get install -y --no-install-recommends -t forky nodejs npm\n";

/** The lines of a rendered recipe that hold a value, each with its folded lines. */
function valueBlocks(text: string): string[] {
  const lines = text.split("\n");
  const blocks: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^ {6}- export APP_VARIANT=production |^AllowedAPKSigningKeys: /.test(lines[i])) continue;
    const continuation = lines[i].startsWith(" ") ? "        " : "  ";
    const block = [lines[i]];
    while (i + 1 < lines.length && lines[i + 1].startsWith(continuation)) block.push(lines[++i]);
    blocks.push(block.join("\n"));
  }
  return blocks;
}

describe("the F-Droid recipe", () => {
  // One APK per ABI (app.config.ts, FDROID_ABIS), each with its own versionCode, and its own name
  // on the GitHub release (`binary`: fdroidserver's metadata.py writes it between `output` and
  // `srclibs`; a word past 80 columns starts a line of its own).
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
      expect(build).toContain(
        "\n    output: android/app/build/outputs/apk/release/app-release-unsigned.apk\n" +
          `    binary: \n      ${RELEASE_DOWNLOAD}${apkName(abi)}\n` +
          "    srclibs:\n"
      );
      expect(build.match(/^ {4}binary:/gm)).toHaveLength(1);
    }
  });

  it("builds every ABI the same way", () => {
    // Each entry without what makes it its ABI's.
    const [first, ...others] = builds.map((build) =>
      build
        .replace(/versionCode: \d+/, "versionCode:")
        .replace(/FDROID_ABI=[\w-]+/g, "FDROID_ABI=")
        .replace(/\$\$breez-spark-sdk\$\$ [\w-]+/, "$$$$breez-spark-sdk$$$$")
        .replace(
          /ch\.swissbitcoinpay\.checkout_[\w-]+\.apk\n/,
          "ch.swissbitcoinpay.checkout_.apk\n"
        )
    );
    expect(others).toHaveLength(builds.length - 1);
    for (const other of others) expect(other).toBe(first);
  });

  // Each build exports the same values in its prebuild (Expo's prebuild) and its build (the bundle),
  // on one line each, which scripts/fdroid-recipe.js folds once the values are in.
  it("exports the production values, by placeholder, before Expo's prebuild and the bundle", () => {
    for (const build of builds) {
      const exports = build.match(/^ {6}- export APP_VARIANT=production .*$/gm) ?? [];
      expect(exports).toHaveLength(2);
      expect(exports[0]).toBe(exports[1]);
      expect(commands(build, "prebuild")[0]).toBe(exports[0]?.slice(8));
      for (const name of EXPORTED) expect(exports[0]).toContain(` ${name}='@${name}@'`);
      expect(exports[0]).toContain(" APP_DISTRIBUTION=fdroid ");
      expect(exports[0]).toContain(" EXPO_PUBLIC_SKIP_POSTINSTALL=1 ");
      // The Wix plugin's release is the commit's (scripts/wix-plugin-release.json), the same
      // wherever and whenever it is built: the recipe names none, which F-Droid's copy would keep.
      expect(exports[0]).not.toContain("WIX_PLUGIN");
      expect(exports[0]).toContain(" EXPO_PUBLIC_GIT_COMMIT=$(git rev-parse HEAD) ");
    }
  });

  // Every tool from Debian (F-Droid accepts no binary downloaded by the recipe): Node.js and npm
  // from forky, whose versions package.json's devEngines accepts (dependencies.test.ts).
  it("installs its tools from Debian only, with the sudo commands given to F-Droid", () => {
    for (const build of builds) {
      expect(build).toContain(`\n${SUDO}    output: `);
      for (const flag of ["sudo", "prebuild", "build"]) {
        for (const command of commands(build, flag)) {
          expect(command).not.toMatch(/\b(curl|wget|sha256sum|unzip|tar)\b/);
        }
      }
    }
    expect(recipe).not.toMatch(/nodejs\.org|protobuf\/releases/);
  });

  it("pins its sources and its toolchain", () => {
    const [build] = builds;
    expect(build).toContain(`- breez-spark-sdk@${prepare.BREEZ_SDK_SOURCE.commit}\n`);
    expect(prepare.BREEZ_SDK_SOURCE.tag).toBe(
      dependencies["@breeztech/breez-sdk-spark-react-native"]
    );
    // NDK r27d is 27.3.13750724, the one scripts/fdroid-build-breez.sh requires, which requires
    // the protoc of Debian trixie that the recipe installs.
    expect(field(build, "ndk")).toBe("r27d");
    const breez = read("scripts", "fdroid-build-breez.sh");
    expect(breez).toContain('NDK_REVISION="27.3.13750724"');
    expect(breez).toContain('PROTOC_VERSION="3.21.12"');
    expect(breez).toContain('[ "$(protoc --version)" = "libprotoc $PROTOC_VERSION" ]');
    expect(breez).not.toMatch(/30\.2/);
  });

  // fdroidserver's `fdroid lint` warns about `(cd … && …)`: a directory is changed with
  // pushd and popd, each command an entry of its own.
  it("changes directory with pushd and popd, not in a subshell", () => {
    for (const build of builds) {
      const steps = commands(build, "build");
      const pushd = steps.indexOf("pushd $$breez-spark-sdk$$");
      expect(steps.slice(pushd, pushd + 3)).toEqual([
        "pushd $$breez-spark-sdk$$",
        "cargo install cargo-ndk --version 3.5.4 --locked",
        "popd"
      ]);
      for (const flag of ["sudo", "prebuild", "build"]) {
        for (const command of commands(build, flag)) {
          expect(command).not.toMatch(/(?<!\$)\(\s*cd\s|^\s*cd\s+\S+\s*(?:&&|;)/);
        }
      }
    }
  });

  // F-Droid's scanner fails the build on a path of scanignore that does not exist, or that it
  // would not have flagged: each one is a file `npm ci` installs.
  it("ignores, in F-Droid's scan, only files the dependencies install", () => {
    for (const build of builds) {
      const ignored = commands(build, "scanignore");
      expect(ignored.length).toBeGreaterThan(0);
      for (const path of ignored) {
        expect({ path, exists: fs.existsSync(join(ROOT, path)) }).toEqual({ path, exists: true });
      }
    }
  });

  // F-Droid publishes our signed APK of a build when its own build of it is the same: it downloads
  // it from the GitHub release the release workflow publishes (fdroid-publish), under the name of
  // the build's `binary` (the app's `Binaries` for a build without one), and accepts our
  // certificate only.
  it("names our signed APKs and our certificate", () => {
    expect(appField(recipe, "Binaries")).toBe(
      "https://github.com/SwissBitcoinPay/app/releases/download/v%v/ch.swissbitcoinpay.checkout_%c.apk"
    );
    expect(recipe).toContain('\nAllowedAPKSigningKeys: "@FDROID_SIGNING_CERT_SHA256@"\n');
    expect(recipeScript.versionCodes(recipe)).toEqual(BUILD_ABIS.map(({ code }) => code));
    expect(recipeScript.apkNames(recipeScript.render(recipe, VALUES))).toEqual(
      Object.fromEntries(BUILD_ABIS.map(({ abi, code }) => [code, apkName(abi)]))
    );
  });

  // F-Droid finds a new version by itself (fdroidserver's checkupdates, UpdateCheckMode Tags): at
  // each release tag, it reads this file as the tag has it (UpdateCheckData: the first match of
  // each expression, group 1), makes the versionCodes of the VercodeOperation from it, and copies
  // its last builds, in order, for the new codes, sorted (fdroid/README.md).
  it("tells F-Droid each new version and its versionCodes, from this file at the release tag", () => {
    const [file, codeExpression, versionFile, versionExpression] = appField(
      recipe,
      "UpdateCheckData"
    )!.split("|");
    expect(file).toBe("fdroid/metadata/ch.swissbitcoinpay.checkout.yml");
    // ".": the versionName from the same file.
    expect(versionFile).toBe(".");
    const code = new RegExp(codeExpression).exec(recipe)?.[1];
    expect(new RegExp(versionExpression).exec(recipe)?.[1]).toBe(version);

    const operations = [...recipe.matchAll(/^ {2}- '(%c(?: \+ \d+)?)'$/gm)].map(
      (match) => match[1]
    );
    expect(recipe).toContain(
      `\nVercodeOperation:\n${operations.map((op) => `  - '${op}'\n`).join("")}`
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

    expect(appField(recipe, "AutoUpdateMode")).toBe("Version");
    const [mode, pattern] = appField(recipe, "UpdateCheckMode")!.split(" ");
    expect(mode).toBe("Tags");
    expect(new RegExp(pattern).test(`v${version}`)).toBe(true);
    expect(new RegExp(pattern).test(`v${version}-rc.1`)).toBe(false);
    expect(appField(recipe, "CurrentVersion")).toBe(version);
    expect(appField(recipe, "CurrentVersionCode")).toBe(codes[codes.length - 1]);
  });

  // fdroiddata holds rustup's already: its copy here is for the release's build (fdroid/README.md).
  it("has each source library it uses", () => {
    const named = [...builds[0].matchAll(/^ {6}- ([\w-]+)@/gm)].map((match) => match[1]);
    const own = fs
      .readdirSync(join(ROOT, "fdroid", "srclibs"))
      .map((file) => file.replace(/\.yml$/, ""));
    expect(named.sort()).toEqual(own.sort());
  });

  // fdroiddata's CI runs `fdroid rewritemeta` and fails on any change: the file is kept in the
  // layout it writes. Every plain scalar of the recipe, its folded lines joined again, folds back
  // to its very lines (trailing spaces included), as the emitter of fdroidserver folds it
  // (`fold`, checked against that emitter's output below). Numbers are written as they are.
  it("is in the layout fdroid rewritemeta writes", () => {
    const lines = recipe.split("\n");
    let checked = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.includes("@")) continue; // the lines that hold a value, folded once it is in
      const item = /^( *)- (?![A-Za-z][\w-]*:(?: |$))(.*)$/.exec(line);
      const key = /^( *)([A-Za-z][\w-]*): (.*)$/.exec(line);
      if (!item && !key) continue;
      const indentation = item ? item[1] : line.slice(0, line.length - line.trimStart().length);
      let scalar = item ? item[2] : key![3];
      const block = [line];
      while (
        i + 1 < lines.length &&
        lines[i + 1].startsWith(`${indentation}  `) &&
        !/^ *(?:- |[A-Za-z][\w-]*:(?: |$))/.test(lines[i + 1])
      ) {
        const next = lines[++i];
        scalar += scalar === "" || scalar.endsWith(" ") ? next.trim() : ` ${next.trim()}`;
        block.push(next);
      }
      if (/^['"]/.test(scalar) || /^\d+$/.test(scalar)) continue;
      const lead = item ? `${indentation}- ` : line.slice(0, line.indexOf(":") + 2);
      expect(recipeScript.fold(`${lead}${scalar.trim()}`)).toBe(block.join("\n"));
      checked += 1;
    }
    expect(checked).toBeGreaterThan(100);
    expect(recipe.endsWith("\n")).toBe(true);
    expect(recipe).not.toMatch(/\t|\r/);
  });
});

describe("the F-Droid recipe's values", () => {
  it("writes each value in, and leaves no placeholder", () => {
    const rendered = recipeScript.render(recipe, VALUES);
    expect(rendered).not.toMatch(/@[A-Z_]+@/);
    expect(rendered).toContain("PASSKEY_RP_ID='pay.example.com'");
    expect(rendered.split(VALUES.EXPO_PUBLIC_BREEZ_API_KEY)).toHaveLength(builds.length * 2 + 1);
    // Only the lines that held a placeholder change.
    const unchanged = (text: string) =>
      text
        .split("\n")
        .filter((line) => !/export APP_VARIANT|^AllowedAPKSigningKeys|^ {8}/.test(line));
    expect(unchanged(rendered)).toEqual(unchanged(recipe));
  });

  // fdroidserver's own `fdroid rewritemeta` (master at e9dcaa11, ruamel.yaml 0.18.10, as
  // fdroiddata's CI runs it) on the recipe rendered with these values wrote these lines
  // (fixtures/fdroid/rewritemeta-values.json): long and short keys, a word past 80 columns on a
  // line of its own, an empty value, certificates YAML would read as numbers. The checks of the
  // whole file with that tool run in CI (scripts/fdroid-check-recipe.sh).
  it.each(rewritemeta.map((set, index) => [index, set] as const))(
    "folds the lines that hold a value as fdroid rewritemeta does (set %i)",
    (_, { values, written }) => {
      expect(valueBlocks(recipeScript.render(recipe, values))).toEqual(written);
    }
  );

  it("folds a plain scalar as fdroidserver's emitter does", () => {
    const long = "w".repeat(81);
    expect(recipeScript.fold(`Key: ${long}`)).toBe(`Key: \n  ${long}`);
    expect(recipeScript.fold(`      - ${long} b`)).toBe(`      - ${long}\n        b`);
    // Past column 80 at a space: the next word starts a line.
    const words = `${"a".repeat(70)} ${"b".repeat(9)} c d`;
    expect(recipeScript.fold(`      - ${words}`)).toBe(
      `      - ${"a".repeat(70)} ${"b".repeat(9)}\n        c d`
    );
    // At column 80 exactly, the line goes on.
    expect(recipeScript.fold(`      - ${"a".repeat(72)} b`)).toBe(`      - ${"a".repeat(72)} b`);
    expect(recipeScript.fold(`Key: ${"1".repeat(64)}`)).toBe(`Key: '${"1".repeat(64)}'`);
    expect(recipeScript.fold("Key: 12e45")).toBe("Key: '12e45'");
    expect(recipeScript.fold("Key: 0b0101")).toBe("Key: '0b0101'");
    expect(recipeScript.fold("Key: 0b0101x")).toBe("Key: 0b0101x");
    for (const line of ["Key: a  b", "Key: a: b", "Key: a #b", "Key: 'a'", "Key: @a", "Key:"]) {
      expect(() => recipeScript.fold(line)).toThrow(/Not a/);
    }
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
    expect(() => recipeScript.render("      - export X='@OTHER_VALUE@'\n", VALUES)).toThrow(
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

// The release workflow attaches each signed APK under the name its build's `binary` reads
// (fdroid-publish, from fdroid-recipe's output apk-names): the last segment of that URL, as
// fdroidserver fills it in.
describe("the APKs' names on the GitHub release", () => {
  const rendered = recipeScript.render(recipe, VALUES);
  const [first, second] = BUILD_ABIS;
  const firstUrl = `${RELEASE_DOWNLOAD}${apkName(first.abi)}`;
  /** The rendered recipe with its first build's `binary` URL replaced by `url`. */
  const withFirstBinary = (url: string) => {
    expect(rendered.split(firstUrl)).toHaveLength(2);
    return rendered.replace(firstUrl, url);
  };

  it("replaces the version and the versionCode in a name, as fdroidserver does", () => {
    const names = recipeScript.apkNames(
      withFirstBinary(`${RELEASE_DOWNLOAD}ch.swissbitcoinpay.checkout_%v-%c-%v.apk`)
    );
    expect(names[first.code]).toBe(
      `ch.swissbitcoinpay.checkout_${version}-${first.code}-${version}.apk`
    );
    expect(names[second.code]).toBe(apkName(second.abi));
    // A short URL stays on its key's line: read there too.
    const oneLine = rendered.replace(`    binary: \n      ${firstUrl}`, `    binary: ${firstUrl}`);
    expect(oneLine).not.toBe(rendered);
    expect(recipeScript.apkNames(oneLine)[first.code]).toBe(apkName(first.abi));
  });

  it("refuses a build without binary", () => {
    const without = rendered.replace(`    binary: \n      ${firstUrl}\n`, "");
    expect(without).not.toBe(rendered);
    expect(() => recipeScript.apkNames(without)).toThrow(`build ${first.code} has no binary`);
  });

  it("refuses a binary anywhere else than this repository's release of the tag", () => {
    for (const url of [
      `https://example.com/SwissBitcoinPay/app/releases/download/v%v/${apkName(first.abi)}`,
      `http://github.com/SwissBitcoinPay/app/releases/download/v%v/${apkName(first.abi)}`,
      `https://github.com/other/app/releases/download/v%v/${apkName(first.abi)}`,
      `https://github.com/SwissBitcoinPay/app/releases/download/%v/${apkName(first.abi)}`,
      `https://github.com/SwissBitcoinPay/app/releases/latest/download/${apkName(first.abi)}`
    ]) {
      expect(() => recipeScript.apkNames(withFirstBinary(url))).toThrow(
        `binary of the recipe's build ${first.code} is not on`
      );
    }
  });

  it("refuses a name that is not a plain APK file name", () => {
    for (const name of [
      `abi/${apkName(first.abi)}`,
      `ch.swissbitcoinpay.checkout ${first.abi}.apk`,
      `ch.swissbitcoinpay.checkout_${first.abi}`,
      `ch.swissbitcoinpay.checkout_$(id).apk`,
      ""
    ]) {
      expect(() => recipeScript.apkNames(withFirstBinary(`${RELEASE_DOWNLOAD}${name}`))).toThrow(
        "is not an APK file name"
      );
    }
  });

  it("refuses two builds of the same name", () => {
    expect(() =>
      recipeScript.apkNames(withFirstBinary(`${RELEASE_DOWNLOAD}${apkName(second.abi)}`))
    ).toThrow(`Two builds of the recipe name their APK ${apkName(second.abi)}`);
  });

  // The release workflow reads both outputs of the script (fdroid-recipe): of the recipe alone,
  // never of the whole file for fdroiddata, whose older builds have no binary.
  it("hands the versionCodes and the names on to the release workflow", () => {
    const dir = fs.mkdtempSync(join(tmpdir(), "fdroid-recipe-"));
    try {
      const current = join(dir, "fdroiddata-current.yml");
      fs.writeFileSync(current, fdroiddataExcerpt);
      const env = {
        PATH: process.env.PATH,
        ...VALUES,
        PASSKEY_ANDROID_CERT_SHA256: VALUES.FDROID_SIGNING_CERT_SHA256.toUpperCase()
          .match(/../g)!
          .join(":")
      };
      for (const args of [[join(dir, "alone")], [join(dir, "fdroiddata"), current]]) {
        const out = execFileSync(
          process.execPath,
          [join(ROOT, "scripts", "fdroid-recipe.js"), ...args],
          { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }
        );
        expect(out).toBe(
          `version-codes=${JSON.stringify(BUILD_ABIS.map(({ code }) => code))}\n` +
            `apk-names=${JSON.stringify(recipeScript.apkNames(rendered))}\n`
        );
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// The file of fdroiddata's merge request for a version: fdroiddata's past builds of the app (the v2
// app's), as fdroiddata holds them, then the recipe's (fdroid/README.md). The excerpt is three of
// its builds, as fdroiddata's file has them (fixtures/fdroid/fdroiddata-excerpt.yml).
describe("the whole file for fdroiddata", () => {
  const rendered = recipeScript.render(recipe, VALUES);
  const ours = recipeScript.splitBuilds(rendered);
  const theirs = recipeScript.splitBuilds(fdroiddataExcerpt);

  it("keeps fdroiddata's older builds as they are, then the recipe's", () => {
    const whole = recipeScript.fdroiddataFile(rendered, fdroiddataExcerpt);
    expect(theirs.builds).toHaveLength(3);
    expect(whole).toBe(
      `${ours.head}${[...theirs.builds, ...ours.builds].join("\n\n")}${ours.tail}`
    );
    expect(recipeScript.splitBuilds(whole).builds).toHaveLength(3 + builds.length);
    // The app's fields are the recipe's.
    expect(whole.startsWith(rendered.slice(0, rendered.indexOf("\nBuilds:\n")))).toBe(true);
    expect(whole.endsWith(ours.tail)).toBe(true);
    expect(appField(whole, "CurrentVersion")).toBe(version);
  });

  it("leaves out fdroiddata's builds of this version or a later one", () => {
    const current = recipeScript.fdroiddataFile(rendered, fdroiddataExcerpt);
    expect(recipeScript.fdroiddataFile(rendered, current)).toBe(current);
  });

  it("writes it with the source libraries, as fdroiddata lays them out", () => {
    const dir = fs.mkdtempSync(join(tmpdir(), "fdroid-recipe-"));
    try {
      recipeScript.writeRecipe(dir, VALUES, join(ROOT, "fdroid"), fdroiddataExcerpt);
      expect(
        fs.readFileSync(join(dir, "metadata", "ch.swissbitcoinpay.checkout.yml"), "utf8")
      ).toBe(recipeScript.fdroiddataFile(rendered, fdroiddataExcerpt));
      expect(fs.readdirSync(join(dir, "srclibs")).sort()).toEqual(
        fs.readdirSync(join(ROOT, "fdroid", "srclibs")).sort()
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses a file that is not in rewritemeta's layout", () => {
    expect(() => recipeScript.splitBuilds("AutoName: x\n")).toThrow(/no Builds/);
    expect(() =>
      recipeScript.splitBuilds("AutoName: x\nBuilds:\n  - versionName: 1\n\n  - versionCode: 2\n")
    ).toThrow(/not in rewritemeta's layout/);
  });
});

// scripts/fdroid-build-apk.sh builds the recipe without its Binaries field nor any build's binary
// (F-Droid compares its build to our APK, not the other way round: no reference APK is downloaded
// by our builds) and, for a rehearsal only, at a given commit.
describe("the F-Droid build's copy of the recipe", () => {
  const script = read("scripts", "fdroid-build-apk.sh");
  const program = /awk -v commit="\$COMMIT" '\n([\s\S]*?)\n' "\$RECIPE/.exec(script)?.[1];
  const copy = (text: string, commit: string) => {
    const dir = fs.mkdtempSync(join(tmpdir(), "fdroid-build-"));
    try {
      fs.writeFileSync(join(dir, "recipe.yml"), text);
      return execFileSync("awk", ["-v", `commit=${commit}`, program!, join(dir, "recipe.yml")], {
        encoding: "utf8"
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  it("leaves the whole Binaries field and each build's binary out, and nothing else", () => {
    expect(program).toBeDefined();
    const rendered = recipeScript.render(recipe, VALUES);
    const written = copy(rendered, "");
    expect(written).not.toMatch(/Binaries|binary:|releases\/download/);
    const binaries = /^Binaries: \n {2}\S+\n/m.exec(rendered)![0];
    const binary = /^ {4}binary: \n {6}\S+\n/gm;
    expect(rendered.match(binary)).toHaveLength(builds.length);
    expect(written).toBe(rendered.replace(binaries, "").replace(binary, ""));
    // A build's binary on its key's line goes too, and the field after it stays.
    const oneLine = rendered.replace(/^( {4}binary:) \n {6}(\S+)$/gm, "$1 $2");
    expect(oneLine).not.toBe(rendered);
    expect(copy(oneLine, "")).toBe(written);
    expect(script).toContain(
      "if grep -qE '^Binaries|^ +binary:' \"$home_vagrant/metadata/$APP_ID.yml\"; then"
    );
  });

  it("builds at a given commit only when one is given", () => {
    const commit = "0123456789abcdef0123456789abcdef01234567";
    const written = copy(recipeScript.render(recipe, VALUES), commit);
    expect(written.match(/^ {4}commit: .*$/gm)).toEqual(builds.map(() => `    commit: ${commit}`));
    expect(script).toMatch(/\[\[ "\$COMMIT" =~ \^\[0-9a-f\]\{40\}\$ \]\]/);
  });
});
