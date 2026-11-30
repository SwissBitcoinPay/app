// The F-Droid recipe of the app (fdroid/: its metadata and the source libraries it names), with
// the production values it builds with written in: F-Droid builds from this recipe, and the
// release's F-Droid jobs build from it the same APKs, which we sign (reproducible builds:
// .github/workflows/release-production.yml). The repository holds it with a placeholder for each
// value (`@NAME@`): the passkeys' RP ID is never written in it (AGENTS.md).
//
//   node scripts/fdroid-recipe.js <output directory>
//
// Reads the values from the environment (the EAS environment production's, as
// scripts/eas-public-env.js reads them, and the F-Droid signing certificate's SHA-256), writes
// <output directory>/metadata/ and srclibs/, as fdroiddata lays them out, and the recipe's
// versionCodes as `version-codes` (JSON) to $GITHUB_OUTPUT (stdout without it). Fails when a
// required value is missing, when one holds a character that could change the recipe's commands,
// or when a placeholder is left. Needs Node.js only: no package.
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

/** `text` with each `@NAME@` of RECIPE_VARIABLES replaced by its value in `values`. */
function render(text, values) {
  let rendered = text;
  for (const { name, required, pattern } of RECIPE_VARIABLES) {
    const value = (values[name] ?? "").trim();
    if (value === "") {
      if (required) throw new Error(`${name} is not set.`);
    } else if (!pattern.test(value)) {
      throw new Error(`${name} holds a value a recipe cannot take.`);
    }
    rendered = rendered.split(`@${name}@`).join(value);
  }
  const left = /@[A-Z][A-Z0-9_]*@/.exec(rendered);
  if (left) throw new Error(`The recipe still holds ${left[0]}.`);
  return rendered;
}

/** The versionCodes of a recipe's builds, in its order. */
function versionCodes(recipe) {
  return [...recipe.matchAll(/^ {4}versionCode: (\d+)$/gm)].map((match) => match[1]);
}

/** Writes the rendered recipe and its source libraries into `output`; returns its versionCodes. */
function writeRecipe(output, values, source = SOURCE) {
  for (const dir of ["metadata", "srclibs"]) {
    fs.mkdirSync(path.join(output, dir), { recursive: true });
    for (const file of fs.readdirSync(path.join(source, dir))) {
      if (!file.endsWith(".yml")) continue;
      const text = fs.readFileSync(path.join(source, dir, file), "utf8");
      fs.writeFileSync(path.join(output, dir, file), render(text, values));
    }
  }
  return versionCodes(fs.readFileSync(path.join(output, "metadata", `${APP_ID}.yml`), "utf8"));
}

if (require.main === module) {
  try {
    const output = process.argv[2];
    if (!output) throw new Error("Usage: node scripts/fdroid-recipe.js <output directory>");
    const codes = writeRecipe(path.resolve(output), process.env);
    if (codes.length === 0) throw new Error("The recipe has no build.");
    const line = `version-codes=${JSON.stringify(codes)}\n`;
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, line);
    else process.stdout.write(line);
    console.error(`F-Droid recipe written to ${output}: ${codes.join(", ")}.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

module.exports = { RECIPE_VARIABLES, render, versionCodes, writeRecipe };
