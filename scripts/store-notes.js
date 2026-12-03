// The stores' "What's new" of a version: release-notes/<version>/google-play/<language>.txt and
// release-notes/<version>/app-store/<language>.txt, one plain-text file per language of the app's
// release notes (scripts/release-notes.js). The production release sends them with the version, for
// review (scripts/store-release.js). Written from the version's notes with each store's rules:
// - Google Play: at most 500 characters per language (Play Console Help, "Prepare and roll out a
//   release"), only what the Android app changes;
// - App Store: at most 4000 characters ("What's New in This Version", App Store Connect Help,
//   "Platform version information"), only what the iPhone and iPad app changes, and no other mobile
//   platform's name (App Review Guidelines 2.3.10).
// Both are plain text: the stores render no Markdown.
const fs = require("node:fs");
const path = require("node:path");

const { NOTES_DIR, NOTE_LANGUAGES } = require("./release-notes");

/**
 * Each store: its folder in a version's notes, its longest text, and what its text never names (the
 * other platforms').
 */
const STORES = {
  "google-play": {
    maxLength: 500,
    forbidden: /\b(?:iOS|iPadOS|iPhone|iPad|App Store|TestFlight|Apple)\b/i
  },
  "app-store": {
    maxLength: 4000,
    forbidden: /\b(?:Android|Google|Play Store|Google Play|F-Droid|Huawei|AppGallery)\b/i
  }
};

/** The first version released with its stores' notes: every later one has them too. */
const STORE_NOTES_FROM = "3.0.1";

/** What the stores would show as written: Markdown's marks. */
const MARKDOWN = /\*\*|__|`|^\s*#|\]\(/m;

/** A text's length as the stores count it: in Unicode characters (code points). */
function storeLength(text) {
  return [...text].length;
}

/** What is wrong with `text` as `store`'s notes: an empty list when nothing is. */
function storeNoteFaults(store, text) {
  const { maxLength, forbidden } = STORES[store];
  const faults = [];
  if (text.trim() === "") faults.push("empty");
  const length = storeLength(text);
  if (length > maxLength) faults.push(`${length} characters, at most ${maxLength}`);
  if (MARKDOWN.test(text)) faults.push("Markdown, which the store shows as written");
  const named = forbidden.exec(text);
  if (named) faults.push(`names "${named[0]}", another platform's`);
  return faults;
}

/**
 * The notes of `version` for `store`, by language. Throws when the folder is missing, a language's
 * file is missing or faulty (storeNoteFaults), or another file is there.
 */
function readStoreNotes(version, store, dir = NOTES_DIR) {
  if (!STORES[store]) throw new Error(`No store "${store}".`);
  const folder = path.join(dir, version, store);
  const label = `release-notes/${version}/${store}`;
  if (!fs.existsSync(folder)) throw new Error(`${label}: missing.`);
  const files = fs.readdirSync(folder).sort();
  const expected = NOTE_LANGUAGES.map((language) => `${language}.txt`).sort();
  const missing = expected.filter((file) => !files.includes(file));
  const extra = files.filter((file) => !expected.includes(file));
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(
      `${label}: ` +
        [
          missing.length > 0 ? `missing ${missing.join(", ")}` : null,
          extra.length > 0 ? `unexpected ${extra.join(", ")}` : null
        ]
          .filter(Boolean)
          .join("; ")
    );
  }
  const notes = {};
  for (const language of NOTE_LANGUAGES) {
    const text = fs
      .readFileSync(path.join(folder, `${language}.txt`), "utf8")
      .replace(/\r\n/g, "\n")
      .trim();
    const faults = storeNoteFaults(store, text);
    if (faults.length > 0) throw new Error(`${label}/${language}.txt: ${faults.join("; ")}.`);
    notes[language] = text;
  }
  return notes;
}

/**
 * The language of the notes for a store's locale (BCP 47: "fr-FR", "en-US", "pt-BR"…): its
 * primary language when the notes have it, otherwise null.
 */
function noteLanguageOf(locale) {
  const primary = String(locale).split(/[-_]/)[0].toLowerCase();
  return NOTE_LANGUAGES.includes(primary) ? primary : null;
}

module.exports = {
  STORES,
  STORE_NOTES_FROM,
  noteLanguageOf,
  readStoreNotes,
  storeLength,
  storeNoteFaults
};
