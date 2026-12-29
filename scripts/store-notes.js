// The stores' "What's new" of a version, which the production release sends with it for review
// (scripts/store-release.js): written by Claude, at release time, from the version's release notes
// (release-notes/<version>/<language>.md, scripts/release-notes.js), one text per language, within
// each store's rules, then checked here before any store sees it:
// - Google Play: at most 500 characters per language (Play Console Help, "Prepare and roll out a
//   release"), only what the Android app changes;
// - App Store: at most 4000 characters ("What's New in This Version", App Store Connect Help,
//   "Platform version information"), only what the iPhone and iPad app changes, and no other mobile
//   platform's name (App Review Guidelines 2.3.10).
// Both are plain text: the stores render no Markdown.
// This module builds the request and reads the answer; scripts/store-release.js sends it.
const { NOTE_LANGUAGES } = require("./release-notes");

/** Each store: its name, the app it lists, its longest text, the other platforms' names. */
const STORES = {
  "google-play": {
    name: "Google Play",
    app: "the Android app",
    maxLength: 500,
    otherPlatforms: ["iOS", "iPadOS", "iPhone", "iPad", "App Store", "TestFlight", "Apple"]
  },
  "app-store": {
    name: "the App Store",
    app: "the iPhone and iPad app",
    maxLength: 4000,
    otherPlatforms: ["Android", "Google", "Play Store", "F-Droid", "Huawei", "AppGallery"]
  }
};

/** The note languages' names, as the request names them. */
const LANGUAGE_NAMES = {
  fr: "French",
  en: "English",
  de: "German",
  it: "Italian",
  es: "Spanish",
  pt: "Portuguese",
  fi: "Finnish"
};

/** The longest answer, thinking included: the texts of 7 languages take a few thousand tokens. */
const MAX_TOKENS = 16_000;

/** What the stores would show as written: Markdown's marks. */
const MARKDOWN = /\*\*|__|`|^\s*#|\]\(/m;

/** Characters the stores may refuse or show badly: control characters but the line break, emoji. */
const CONTROL = /[\u0000-\u0009\u000B-\u001F\u007F]/;
const EMOJI = /\p{Emoji_Presentation}|\uFE0F/u;

/** A store's other platforms' names, as whole words, in any case. */
function otherPlatformsPattern(store) {
  const names = STORES[store].otherPlatforms.map((name) =>
    name.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")
  );
  return new RegExp(`\\b(?:${names.join("|")})\\b`, "i");
}

/** A text's length as the stores count it: in Unicode characters (code points). */
function storeLength(text) {
  return [...text].length;
}

/** What is wrong with `text` as `store`'s notes: an empty list when nothing is. */
function storeNoteFaults(store, text) {
  const { maxLength } = STORES[store];
  const faults = [];
  if (text.trim() === "") faults.push("empty");
  const length = storeLength(text);
  if (length > maxLength) faults.push(`${length} characters, at most ${maxLength}`);
  if (MARKDOWN.test(text)) faults.push("Markdown, which the store shows as written");
  if (CONTROL.test(text)) faults.push("a control character");
  if (EMOJI.test(text)) faults.push("an emoji");
  const named = otherPlatformsPattern(store).exec(text);
  if (named) faults.push(`names "${named[0]}", another platform's`);
  return faults;
}

/** The longest text the request asks for: below the store's limit, which the check enforces. */
function targetLength(store) {
  return Math.floor(STORES[store].maxLength * 0.9);
}

/** The instructions of the request for `store`. */
function systemPrompt(store) {
  const { name, app, maxLength, otherPlatforms } = STORES[store];
  const condense =
    store === "google-play"
      ? " When the notes say more than fits, keep the changes that matter most to most users, " +
        "each in one short sentence, and leave out the others, their section too when it is left " +
        "empty."
      : "";
  return [
    `You write the "What's new" text that ${name} shows for a new version of sattle.me, an app ` +
      "for merchants to accept Bitcoin and Lightning payments. You write it from the release " +
      "notes the app itself shows for that version: Markdown, one per language. You answer with " +
      "one text per language, each written from that language's notes, in that language.",
    "",
    "Each text:",
    "- says only what the notes say, in their words where they fit: no change, detail, number " +
      "nor promise that is not in them, and every language says the same things;",
    `- keeps only what changes in ${app}: it leaves out a change that concerns only another ` +
      "platform or the web app, and does not say where else a change applies; when no change " +
      `concerns ${app}, it is one short sentence saying that this version brings improvements ` +
      "and fixes;",
    `- never names ${otherPlatforms.join(", ")}, in any case or spelling, not even inside ` +
      "another name: it rewords the sentence or leaves that part out;",
    "- is plain text, which the store shows as written: no Markdown (no asterisks, #, backticks " +
      "nor links) and no emoji. The notes' section titles, as the notes word them but without " +
      'their emoji, each on its own line, then one line per change starting with "• ", and a ' +
      "blank line between sections;",
    `- is at most ${targetLength(store)} characters, every character counted, spaces and line ` +
      `breaks included (${name} refuses more than ${maxLength}).${condense}`,
    "- speaks to the app's users, plainly: no price of the app, promotion, ranking nor call to " +
      "action, and no technical term the notes do not use."
  ].join("\n");
}

/** The message of the request: the notes of `version`, and the faults of a refused answer. */
function userPrompt(version, notes, faults) {
  const parts = [`The release notes of version ${version}, one per language:`];
  for (const language of NOTE_LANGUAGES) {
    // Without the markers of the feature previews (src/lib/release-notes/markdown.ts).
    const text = notes[language].replace(/( *<!-- preview:[a-z0-9-]+ -->)+$/gm, "");
    parts.push(`<notes language="${language}">\n${text}\n</notes>`);
  }
  if (faults.length > 0) {
    parts.push(
      "A first answer was refused for these faults. Write every text again, without them:\n" +
        faults.map((fault) => `- ${fault}`).join("\n")
    );
  }
  return parts.join("\n\n");
}

/** The answer's shape: one text per note language, nothing else. */
const ANSWER_SCHEMA = {
  type: "object",
  properties: Object.fromEntries(
    NOTE_LANGUAGES.map((language) => [
      language,
      { type: "string", description: `The text in ${LANGUAGE_NAMES[language]}.` }
    ])
  ),
  required: [...NOTE_LANGUAGES],
  additionalProperties: false
};

/**
 * The Messages API request that has `model` write `store`'s notes of `version` from its release
 * notes `notes` (by language). `faults`: those of a refused answer, which it is told to avoid. A
 * request Claude declines is run again on the model Anthropic recommends for its kind
 * (`fallbacks`, beta header `server-side-fallback-2026-07-01`).
 */
function storeNotesRequest({ store, version, notes, model, faults = [] }) {
  if (!STORES[store]) throw new Error(`No store "${store}".`);
  for (const language of NOTE_LANGUAGES) {
    if (typeof notes?.[language] !== "string" || notes[language].trim() === "") {
      throw new Error(`release-notes/${version}/${language}.md: missing.`);
    }
  }
  return {
    model,
    max_tokens: MAX_TOKENS,
    fallbacks: "default",
    system: systemPrompt(store),
    messages: [{ role: "user", content: userPrompt(version, notes, faults) }],
    output_config: { format: { type: "json_schema", schema: ANSWER_SCHEMA } }
  };
}

/**
 * The notes (by language) of a Messages API answer to storeNotesRequest, each one checked
 * (storeNoteFaults): `{ notes }`, or `{ faults }` when the answer is not complete, not the
 * expected JSON, or a text is faulty. The answer is untrusted: nothing of it is used unchecked.
 */
function readStoreNotesAnswer(store, message) {
  const stop = message?.stop_reason;
  if (stop === "refusal") return { faults: ["the request was declined"] };
  if (stop === "max_tokens") return { faults: ["the answer was cut off at its longest"] };
  if (stop !== "end_turn") return { faults: [`the answer stopped for "${String(stop)}"`] };
  const content = Array.isArray(message.content) ? message.content : [];
  // A model that declined leaves a `fallback` block before the answer of the one that went on.
  const lastFallback = content.map((block) => block?.type).lastIndexOf("fallback");
  const text = content
    .slice(lastFallback + 1)
    .filter((block) => block?.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("");
  let answer;
  try {
    answer = JSON.parse(text);
  } catch {
    return { faults: ["the answer is not JSON"] };
  }
  if (answer === null || typeof answer !== "object" || Array.isArray(answer)) {
    return { faults: ["the answer is not one text per language"] };
  }
  const keys = Object.keys(answer).sort();
  if (keys.join() !== [...NOTE_LANGUAGES].sort().join()) {
    return { faults: [`the answer's languages are ${keys.join(", ") || "none"}`] };
  }
  const notes = {};
  const faults = [];
  for (const language of NOTE_LANGUAGES) {
    if (typeof answer[language] !== "string") {
      faults.push(`${language}: not a text`);
      continue;
    }
    notes[language] = answer[language].replace(/\r\n/g, "\n").trim();
    for (const fault of storeNoteFaults(store, notes[language])) {
      faults.push(`${language}: ${fault}`);
    }
  }
  return faults.length > 0 ? { faults } : { notes };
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
  ANSWER_SCHEMA,
  STORES,
  noteLanguageOf,
  readStoreNotesAnswer,
  storeLength,
  storeNoteFaults,
  storeNotesRequest,
  targetLength
};
