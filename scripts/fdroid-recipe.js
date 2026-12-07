// The F-Droid recipe of the app (fdroid/: its metadata and the source libraries it names), with
// the production values it builds with written in: F-Droid builds from this recipe, and the
// release's F-Droid jobs build from it the same APKs, which we sign (reproducible builds:
// .github/workflows/release-production.yml). The repository holds it with a placeholder for each
// value (`@NAME@`): the passkeys' RP ID is never written in it (AGENTS.md).
//
//   node scripts/fdroid-recipe.js <output directory> [<fdroiddata's file for the app>]
//
// Reads the values from the environment (the EAS environment production's, as
// scripts/eas-public-env.js reads them, and the F-Droid signing certificate's SHA-256), writes
// <output directory>/metadata/ and srclibs/, as fdroiddata lays them out, then two outputs of the
// recipe alone, to $GITHUB_OUTPUT (stdout without it): its versionCodes as `version-codes` (JSON),
// and the name each build's APK has on the GitHub release, by versionCode, as `apk-names` (JSON,
// `apkNames`: the last segment of the build's `binary`). With fdroiddata's file for the app (its
// metadata/ch.swissbitcoinpay.checkout.yml), the metadata written is the whole file fdroiddata is
// to hold: that file's builds older than the recipe's, as they are, then the recipe's
// (fdroid/README.md). Fails when a required value is missing, when one holds a character that could
// change the recipe's commands, when a placeholder is left, when a build's `binary` is not one of
// our APKs on this repository's release, or when the F-Droid signing certificate is not among the
// Android app's certificates the passkeys' association file lists (PASSKEY_ANDROID_CERT_SHA256,
// scripts/passkey-association.js): its APKs could use no passkey. Needs Node.js only: no package.
//
// The file is written in the layout `fdroid rewritemeta` writes, which fdroiddata's CI requires
// (fdroidserver's metadata.write_yaml, ruamel.yaml's emitter): the recipe in the repository has it
// already, but for the lines that hold a value, one line each there, which this script folds as
// that emitter does once the values are in (scripts/fdroid-check-recipe.sh checks the result with
// fdroidserver itself).
const fs = require("node:fs");
const path = require("node:path");

const SOURCE = path.join(__dirname, "..", "fdroid");
const APP_ID = "ch.swissbitcoinpay.checkout";

/**
 * A value stands between single quotes in a shell command, or in a quoted YAML scalar: no quote,
 * space, `#`, `$`, backslash nor line break.
 */
const SAFE_VALUE = /^[A-Za-z0-9._@+/=:-]*$/;

/** The recipe's values: whether each must be set, and what it must look like. */
const RECIPE_VARIABLES = [
  { name: "EXPO_PUBLIC_BREEZ_API_KEY", required: true, pattern: SAFE_VALUE },
  { name: "EXPO_PUBLIC_OPEN_FOOD_FACTS_EMAIL", required: false, pattern: SAFE_VALUE },
  { name: "PASSKEY_RP_ID", required: true, pattern: SAFE_VALUE },
  // AllowedAPKSigningKeys: the SHA-256 of the certificate the F-Droid APKs are signed with.
  { name: "FDROID_SIGNING_CERT_SHA256", required: true, pattern: /^[0-9a-f]{64}$/ }
];

/** The width fdroidserver's YAML emitter folds plain scalars at (ruamel.yaml's `best_width`). */
const WIDTH = 80;

/**
 * A plain scalar YAML would read as something else than a string (ruamel.yaml's resolver, YAML
 * 1.2: a number, a boolean, null), which the emitter writes between single quotes.
 */
const NOT_A_STRING =
  /^(?:[-+]?(?:0b[01_]+|0o?[0-7_]+|[0-9_]+|0x[0-9a-fA-F_]+)|[-+]?(?:[0-9][0-9_]*)(?:\.[0-9_]*)?(?:[eE][-+]?[0-9]+)?|\.[0-9_]+(?:[eE][-+][0-9]+)?|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN)|true|True|TRUE|false|False|FALSE|null|Null|NULL|~)$/;

/**
 * `line`, a mapping's key or a sequence's item with a plain scalar on one line (`    key: words`,
 * `      - words`), as `fdroid rewritemeta` writes it (ruamel.yaml's Emitter.write_plain): at a
 * single space, the line breaks once it is past WIDTH; a word longer than WIDTH starts a line of
 * its own (the line before keeps its trailing space); a line goes on two spaces past its key's or
 * its dash's indentation. A scalar YAML would read as something else than a string is single
 * quoted instead, on its line.
 */
function fold(line) {
  const match = /^( *)(- |[A-Za-z][A-Za-z0-9-]*: )(\S.*)$/.exec(line);
  if (!match) throw new Error(`Not a line this script folds: ${line}`);
  const [, indentation, lead, scalar] = match;
  // Single spaces only, and nothing YAML would read otherwise than a plain scalar's text.
  if (/ {2}|\s$|: | #|^[-?:,[\]{}#&*!|>'"%@`]/.test(scalar)) {
    throw new Error(`Not a plain scalar this script folds: ${scalar}`);
  }
  if (NOT_A_STRING.test(scalar)) return `${indentation}${lead}'${scalar}'`;
  const indent = indentation.length + 2;
  const newLine = `\n${" ".repeat(indent)}`;
  let out = `${indentation}${lead}`;
  let column = out.length;
  scalar.split(" ").forEach((word, index) => {
    if (index > 0) {
      if (column > WIDTH) {
        out += newLine;
        column = indent;
      } else {
        out += " ";
        column += 1;
      }
    }
    if (word.length > WIDTH && column > indent) {
      out += newLine;
      column = indent;
    }
    out += word;
    column += word.length;
  });
  return out;
}

/** A recipe line's double-quoted scalar unquoted: the repository's quotes keep it valid YAML. */
function unquote(line) {
  return line.replace(/^( *(?:- |[A-Za-z][A-Za-z0-9-]*: ))"([^"\\]*)"$/, "$1$2");
}

/**
 * `text` with each `@NAME@` of RECIPE_VARIABLES replaced by its value in `values`, each line that
 * held one folded as `fdroid rewritemeta` writes it (`fold`).
 */
function render(text, values) {
  const valueOf = {};
  for (const { name, required, pattern } of RECIPE_VARIABLES) {
    const value = (values[name] ?? "").trim();
    if (value === "") {
      if (required) throw new Error(`${name} is not set.`);
    } else if (!pattern.test(value)) {
      throw new Error(`${name} holds a value a recipe cannot take.`);
    }
    valueOf[name] = value;
  }
  const rendered = text
    .split("\n")
    .map((line) => {
      let written = line;
      for (const name of Object.keys(valueOf))
        written = written.split(`@${name}@`).join(valueOf[name]);
      return written === line ? line : fold(unquote(written));
    })
    .join("\n");
  const left = /@[A-Z][A-Z0-9_]*@/.exec(rendered);
  if (left) throw new Error(`The recipe still holds ${left[0]}.`);
  return rendered;
}

/**
 * A metadata file (rewritemeta's layout) cut around its builds: what comes before the first
 * build, each build's text (from its `  - ` line, without the empty line after it), and what comes
 * after the last one (from the empty line after it).
 */
function splitBuilds(file) {
  const start = file.indexOf("\nBuilds:\n");
  if (start === -1) throw new Error("The metadata has no Builds.");
  const head = file.slice(0, start + "\nBuilds:\n".length);
  const rest = file.slice(head.length);
  // The builds end at the first line that is not indented after them.
  const end = /\n\n(?=\S)/.exec(rest);
  const section = end ? rest.slice(0, end.index) : rest.replace(/\n+$/, "");
  const tail = end ? rest.slice(end.index) : "\n";
  const builds = section.split(/\n\n(?= {2}- )/);
  for (const build of builds) {
    if (!/^ {2}- \S/.test(build) || !/^(?: {2}- | {4})versionCode: \d+$/m.test(build)) {
      throw new Error("A build of the metadata is not in rewritemeta's layout.");
    }
  }
  return { head, builds, tail };
}

/** A build's versionCode. */
function versionCodeOf(build) {
  return Number(/^(?: {2}- | {4})versionCode: (\d+)$/m.exec(build)[1]);
}

/**
 * The file fdroiddata is to hold for the app: `current`'s builds (fdroiddata's file) whose
 * versionCode is lower than every build of `recipe`, as they are, then `recipe`'s builds; the
 * rest is `recipe`'s.
 */
function fdroiddataFile(recipe, current) {
  const ours = splitBuilds(recipe);
  const lowest = Math.min(...ours.builds.map(versionCodeOf));
  const kept = splitBuilds(current).builds.filter((build) => versionCodeOf(build) < lowest);
  return `${ours.head}${[...kept, ...ours.builds].join("\n\n")}${ours.tail}`;
}

/**
 * Throws unless the F-Droid signing certificate (`FDROID_SIGNING_CERT_SHA256`, lowercase hex) is one
 * of `PASSKEY_ANDROID_CERT_SHA256` (AA:BB:… fingerprints, comma-separated), the certificates whose
 * apps the RP ID's host lets use its passkeys (assetlinks.json): Android refuses the passkeys of an
 * app signed otherwise.
 */
function checkPasskeyCertificate(values) {
  const certificate = (values.FDROID_SIGNING_CERT_SHA256 ?? "").trim();
  if (!/^[0-9a-f]{64}$/.test(certificate)) {
    throw new Error("FDROID_SIGNING_CERT_SHA256 is not a SHA-256 certificate fingerprint.");
  }
  const fingerprint = certificate.toUpperCase().match(/../g).join(":");
  const listed = (values.PASSKEY_ANDROID_CERT_SHA256 ?? "")
    .split(",")
    .map((entry) => entry.trim().toUpperCase());
  if (!listed.includes(fingerprint)) {
    throw new Error(
      "The F-Droid signing certificate is not in PASSKEY_ANDROID_CERT_SHA256: its APKs could use no passkey."
    );
  }
}

/** The versionCodes of a recipe's builds, in its order. */
function versionCodes(recipe) {
  return [...recipe.matchAll(/^ {4}versionCode: (\d+)$/gm)].map((match) => match[1]);
}

/**
 * Where each build's `binary` must point: this repository's GitHub release of the version's tag,
 * where the release workflow attaches our signed APKs (fdroid-publish).
 */
const BINARY_PREFIX = "https://github.com/SwissBitcoinPay/app/releases/download/v%v/";

/** A file name a GitHub release asset can have as it is, which a shell takes as one word. */
const APK_NAME = /^[A-Za-z0-9._-]+\.apk$/;

/**
 * The name each build's APK has on the GitHub release, by versionCode: the last segment of the
 * build's `binary` URL (its folded lines joined again), with `%v` and `%c` replaced as fdroidserver
 * replaces them (build.py: the versionName and the versionCode), the file F-Droid downloads to
 * compare with its own build. Throws when a build has no `binary`, when one points elsewhere than
 * BINARY_PREFIX, when a name is not a plain APK file name, or when two builds have the same name.
 */
function apkNames(recipe) {
  const names = {};
  for (const build of splitBuilds(recipe).builds) {
    const code = String(versionCodeOf(build));
    const versionName = /^(?: {2}- | {4})versionName: (\S+)$/m.exec(build)?.[1];
    const binary = /^ {4}binary: ?(.*)((?:\n {6}\S.*)*)$/m.exec(build);
    if (!binary || versionName === undefined) {
      throw new Error(`The recipe's build ${code} has no binary or no versionName.`);
    }
    const url = [binary[1], ...binary[2].split("\n").map((line) => line.trim())]
      .filter((part) => part !== "")
      .join(" ");
    if (!url.startsWith(BINARY_PREFIX)) {
      throw new Error(`The binary of the recipe's build ${code} is not on ${BINARY_PREFIX}.`);
    }
    const name = url
      .slice(BINARY_PREFIX.length)
      .split("%v")
      .join(versionName)
      .split("%c")
      .join(code);
    if (!APK_NAME.test(name)) {
      throw new Error(`The binary of the recipe's build ${code} is not an APK file name: ${name}`);
    }
    if (Object.values(names).includes(name)) {
      throw new Error(`Two builds of the recipe name their APK ${name}.`);
    }
    names[code] = name;
  }
  return names;
}

/** The recipe's metadata (`source`'s), rendered with `values`. */
function renderedRecipe(values, source = SOURCE) {
  return render(fs.readFileSync(path.join(source, "metadata", `${APP_ID}.yml`), "utf8"), values);
}

/**
 * Writes the rendered recipe and its source libraries into `output`; returns its versionCodes.
 * With `current` (fdroiddata's file for the app), the metadata written is the whole file
 * fdroiddata is to hold (`fdroiddataFile`).
 */
function writeRecipe(output, values, source = SOURCE, current = undefined) {
  for (const dir of ["metadata", "srclibs"]) {
    fs.mkdirSync(path.join(output, dir), { recursive: true });
    for (const file of fs.readdirSync(path.join(source, dir))) {
      if (!file.endsWith(".yml")) continue;
      const text = render(fs.readFileSync(path.join(source, dir, file), "utf8"), values);
      const written =
        dir === "metadata" && current !== undefined ? fdroiddataFile(text, current) : text;
      fs.writeFileSync(path.join(output, dir, file), written);
    }
  }
  return versionCodes(renderedRecipe(values, source));
}

if (require.main === module) {
  try {
    const [output, currentFile] = process.argv.slice(2);
    if (!output || process.argv.length > 4) {
      throw new Error(
        "Usage: node scripts/fdroid-recipe.js <output directory> [<fdroiddata's file for the app>]"
      );
    }
    checkPasskeyCertificate(process.env);
    const current = currentFile === undefined ? undefined : fs.readFileSync(currentFile, "utf8");
    const codes = writeRecipe(path.resolve(output), process.env, SOURCE, current);
    if (codes.length === 0) throw new Error("The recipe has no build.");
    // Of the recipe alone: fdroiddata's older builds name no binary on this release.
    const names = apkNames(renderedRecipe(process.env));
    const lines =
      `version-codes=${JSON.stringify(codes)}\n` + `apk-names=${JSON.stringify(names)}\n`;
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, lines);
    else process.stdout.write(lines);
    console.error(`F-Droid recipe written to ${output}: ${codes.join(", ")}.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

module.exports = {
  RECIPE_VARIABLES,
  apkNames,
  checkPasskeyCertificate,
  fdroiddataFile,
  fold,
  render,
  splitBuilds,
  versionCodes,
  writeRecipe
};
