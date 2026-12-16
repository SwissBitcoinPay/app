// "What's new": the release notes of release-notes/ (one folder per version, one Markdown file per
// language), written into src/features/release-notes/notes.generated.ts, which the app bundles.
// The Markdown files are the source: edit them, then run `npm run release-notes`. A test fails while
// the module and the files differ (src/__tests__/release-notes.test.ts), and when a language, a
// folder or a file is not one of the expected ones.
//
// A folder may also hold previews.json: the feature previews of its version (the small animated
// windows of src/features/feature-previews/), a JSON array of their ids, the most important first.
// It follows its folder when `next/` takes the version's name: nothing more to do at a release.
// Written into src/features/feature-previews/releases.generated.ts by the same command.
//
// Swiss Standard German has no file: the app writes German's in Swiss spelling
// (src/features/release-notes/releases.ts).
const fs = require("node:fs");
const path = require("node:path");

const PROJECT_ROOT = path.join(__dirname, "..");

/** Where the notes are written, one folder per version. */
const NOTES_DIR = path.join(PROJECT_ROOT, "release-notes");

/** The module the app imports. */
const MODULE_FILE = path.join(
  PROJECT_ROOT,
  "src",
  "features",
  "release-notes",
  "notes.generated.ts"
);

/** One file per language, as src/i18n/languages.ts names them, Swiss German apart. */
const NOTE_LANGUAGES = ["fr", "en", "de", "it", "es", "pt", "fi"];

/** The module of the feature previews of each version (previews.json). */
const PREVIEWS_MODULE_FILE = path.join(
  PROJECT_ROOT,
  "src",
  "features",
  "feature-previews",
  "releases.generated.ts"
);

/** A folder's feature previews, besides its notes. */
const PREVIEWS_FILE = "previews.json";

/**
 * A feature preview's id: lowercase letters, digits and hyphens, a letter first. IRREVERSIBLE once
 * released: the accounts' records name the previews seen by their ids.
 */
const PREVIEW_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** The folder of the version being made. */
const NEXT = "next";

/** A released version's folder: its number. */
const VERSION = /^\d+\.\d+\.\d+$/;

/** Files of the folder that are not notes (its guide). */
const IGNORED_FILES = new Set(["README.md"]);

/**
 * The notes of `dir`, at their folders' names, then their languages. Throws for a folder that is
 * neither `next` nor a version, a language file missing or empty, or any other file.
 */
function readReleaseNotes(dir = NOTES_DIR) {
  const notes = {};
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && IGNORED_FILES.has(entry.name)) continue;
    if (!entry.isDirectory())
      throw new Error(`release-notes/${entry.name}: not a version's folder`);
    const key = entry.name;
    if (key !== NEXT && !VERSION.test(key)) {
      throw new Error(`release-notes/${key}: a folder is "${NEXT}" or a version (1.2.3)`);
    }
    const files = fs
      .readdirSync(path.join(dir, key))
      .filter((file) => file !== PREVIEWS_FILE)
      .sort();
    const expected = NOTE_LANGUAGES.map((language) => `${language}.md`).sort();
    const missing = expected.filter((file) => !files.includes(file));
    const extra = files.filter((file) => !expected.includes(file));
    if (missing.length > 0 || extra.length > 0) {
      throw new Error(
        `release-notes/${key}: ` +
          [
            missing.length > 0 ? `missing ${missing.join(", ")}` : null,
            extra.length > 0 ? `unexpected ${extra.join(", ")}` : null
          ]
            .filter(Boolean)
            .join("; ")
      );
    }
    notes[key] = {};
    for (const language of NOTE_LANGUAGES) {
      const text = fs.readFileSync(path.join(dir, key, `${language}.md`), "utf8").trim();
      if (text.length === 0) throw new Error(`release-notes/${key}/${language}.md: empty`);
      notes[key][language] = text;
    }
  }
  return notes;
}

/**
 * The feature previews of `dir`'s folders that have a previews.json, at their folders' names: each
 * an array of ids, in the file's order. Throws, naming the file, for a file that is no JSON array of
 * ids (PREVIEW_ID), or an id twice, in one folder or in two. The folders themselves are checked by
 * readReleaseNotes.
 */
function readReleasePreviews(dir = NOTES_DIR) {
  const previews = {};
  const seen = new Map();
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(dir, entry.name, PREVIEWS_FILE);
    if (!fs.existsSync(file)) continue;
    const name = `release-notes/${entry.name}/${PREVIEWS_FILE}`;
    let ids;
    try {
      ids = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      throw new Error(`${name}: not valid JSON`);
    }
    if (!Array.isArray(ids)) throw new Error(`${name}: an array of preview ids`);
    for (const id of ids) {
      if (typeof id !== "string" || !PREVIEW_ID.test(id)) {
        throw new Error(`${name}: ${JSON.stringify(id)} is no preview id (${PREVIEW_ID})`);
      }
      if (seen.has(id)) throw new Error(`${name}: "${id}" is in ${seen.get(id)} already`);
      seen.set(id, name);
    }
    previews[entry.name] = ids;
  }
  return previews;
}

/** The keys of `record` in a stable order: `next`, then the latest version first. */
function releaseOrder(record) {
  const order = (key) => (key === NEXT ? [Infinity] : key.split(".").map(Number));
  return Object.keys(record).sort((a, b) => {
    const [x, y] = [order(a), order(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
    }
    return 0;
  });
}

/** The TypeScript module of `notes`, its keys in a stable order (`next`, then the latest first). */
function releaseNotesModule(notes) {
  const keys = releaseOrder(notes);
  const sorted = {};
  for (const key of keys) {
    sorted[key] = {};
    for (const language of NOTE_LANGUAGES) sorted[key][language] = notes[key][language];
  }
  const type = NOTE_LANGUAGES.map((language) => `"${language}"`).join(" | ");
  return (
    "// Written by `npm run release-notes` (scripts/release-notes.js) from release-notes/: never by\n" +
    "// hand. Edit the Markdown files there, then run it again.\n" +
    `export type NoteLanguage = ${type};\n\n` +
    "export const NOTES: Readonly<Record<string, Readonly<Record<NoteLanguage, string>>>> = " +
    `${JSON.stringify(sorted, null, 2)};\n`
  );
}

/** The TypeScript module of `previews`, in the stable order of the notes'. */
function previewsModule(previews) {
  const sorted = {};
  for (const key of releaseOrder(previews)) sorted[key] = previews[key];
  return (
    "// Written by `npm run release-notes` (scripts/release-notes.js) from the previews.json of\n" +
    "// release-notes/: never by hand. Edit those files, then run it again.\n" +
    "export const PREVIEW_RELEASES: Readonly<Record<string, readonly string[]>> = " +
    `${JSON.stringify(sorted, null, 2)};\n`
  );
}

module.exports = {
  MODULE_FILE,
  NEXT,
  NOTES_DIR,
  NOTE_LANGUAGES,
  PREVIEW_ID,
  PREVIEWS_MODULE_FILE,
  previewsModule,
  readReleaseNotes,
  readReleasePreviews,
  releaseNotesModule
};

if (require.main === module) {
  try {
    fs.writeFileSync(MODULE_FILE, releaseNotesModule(readReleaseNotes()));
    console.log(`Wrote ${path.relative(PROJECT_ROOT, MODULE_FILE)}`);
    fs.writeFileSync(PREVIEWS_MODULE_FILE, previewsModule(readReleasePreviews()));
    console.log(`Wrote ${path.relative(PROJECT_ROOT, PREVIEWS_MODULE_FILE)}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
