import { claudeMessage } from "../../jest/store-apis";
import packageJson from "../../package.json";

type Store = "google-play" | "app-store";
type Request = {
  model: string;
  max_tokens: number;
  fallbacks: unknown;
  system: string;
  messages: { role: string; content: string }[];
  output_config: { format: { type: string; schema: unknown } };
};
type Answer = { notes?: Record<string, string>; faults?: string[] };

// scripts/store-notes.js: the stores' "What's new" of a version, which Claude writes at release.
const notes = jest.requireActual<{
  ANSWER_SCHEMA: {
    type: string;
    properties: Record<string, { type: string }>;
    required: string[];
    additionalProperties: boolean;
  };
  STORES: Record<Store, { name: string; maxLength: number; otherPlatforms: string[] }>;
  noteLanguageOf(locale: string): string | null;
  readStoreNotesAnswer(store: Store, message: unknown): Answer;
  storeLength(text: string): number;
  storeNoteFaults(store: Store, text: string): string[];
  storeNotesRequest(options: {
    store: string;
    version: string;
    notes: Record<string, string> | undefined;
    model: string;
    faults?: string[];
  }): Request;
  targetLength(store: Store): number;
}>("../../scripts/store-notes.js");
const releaseNotes = jest.requireActual<{
  NOTE_LANGUAGES: string[];
  readReleaseNotes(dir?: string): Record<string, Record<string, string>>;
}>("../../scripts/release-notes.js");

const STORES = Object.keys(notes.STORES) as Store[];
const LANGUAGES = releaseNotes.NOTE_LANGUAGES;

/** A note of each language: `text` with the language's code. */
const byLanguage = (text: (language: string) => string) =>
  Object.fromEntries(LANGUAGES.map((language) => [language, text(language)]));

describe("a store's notes", () => {
  it("count characters as the stores do: one per Unicode character", () => {
    expect(notes.storeLength("été")).toBe(3);
    expect(notes.storeLength("•™")).toBe(2);
    expect(notes.storeNoteFaults("google-play", "é".repeat(500))).toEqual([]);
    expect(notes.storeNoteFaults("google-play", "é".repeat(501))).toEqual([
      "501 characters, at most 500"
    ]);
    expect(notes.storeNoteFaults("app-store", "a".repeat(4000))).toEqual([]);
    expect(notes.storeNoteFaults("app-store", "a".repeat(4001))).toEqual([
      "4001 characters, at most 4000"
    ]);
  });

  it("are refused empty, in Markdown, with an emoji or a control character", () => {
    expect(notes.storeNoteFaults("google-play", "  ")).toEqual(["empty"]);
    for (const text of ["**New**", "### New", "A `code`", "A [link](https://example.com)"]) {
      expect(notes.storeNoteFaults("app-store", text)).toEqual([
        "Markdown, which the store shows as written"
      ]);
    }
    for (const text of ["💱 Bitcoin", "Faster 🙂", "Love ❤️"]) {
      expect(notes.storeNoteFaults("app-store", text)).toEqual(["an emoji"]);
    }
    expect(notes.storeNoteFaults("app-store", "A\tB")).toEqual(["a control character"]);
    expect(notes.storeNoteFaults("app-store", "New\n• Faster.\n\nFixed\n• A crash.")).toEqual([]);
  });

  it("never name another platform, in any case", () => {
    expect(notes.storeNoteFaults("google-play", "Now on iPhone")).toEqual([
      'names "iPhone", another platform\'s'
    ]);
    expect(notes.storeNoteFaults("google-play", "Apple's Passwords app")).toEqual([
      'names "Apple", another platform\'s'
    ]);
    expect(notes.storeNoteFaults("app-store", "Google Password Manager")).toEqual([
      'names "Google", another platform\'s'
    ]);
    expect(notes.storeNoteFaults("app-store", "Faster on android")).toEqual([
      'names "android", another platform\'s'
    ]);
    expect(notes.storeNoteFaults("app-store", "Uusi F-Droid-sovellus")).toEqual([
      'names "F-Droid", another platform\'s'
    ]);
    // Whole words only.
    expect(notes.storeNoteFaults("google-play", "Radios and BIOS")).toEqual([]);
    expect(notes.storeNoteFaults("google-play", "On Android, a security key")).toEqual([]);
    expect(notes.storeNoteFaults("app-store", "On iPhone and iPad")).toEqual([]);
  });

  it("are a note language for each store locale that has one", () => {
    expect(notes.noteLanguageOf("fr-FR")).toBe("fr");
    expect(notes.noteLanguageOf("en-US")).toBe("en");
    expect(notes.noteLanguageOf("de-CH")).toBe("de");
    expect(notes.noteLanguageOf("pt-BR")).toBe("pt");
    expect(notes.noteLanguageOf("es-419")).toBe("es");
    expect(notes.noteLanguageOf("fi")).toBe("fi");
    expect(notes.noteLanguageOf("ja")).toBeNull();
    expect(notes.noteLanguageOf("zh-Hans")).toBeNull();
  });
});

describe("the request that has Claude write a store's notes", () => {
  const version = packageJson.version;
  const appNotes = releaseNotes.readReleaseNotes()[version];

  // The release reads these: package.json's version has its notes in every language.
  it("is made from package.json's version's notes", () => {
    for (const store of STORES) {
      expect(() =>
        notes.storeNotesRequest({ store, version, notes: appNotes, model: "test-model" })
      ).not.toThrow();
    }
  });

  it("gives each language's notes, and asks one plain text per language back", () => {
    const request = notes.storeNotesRequest({
      store: "google-play",
      version,
      notes: appNotes,
      model: "test-model"
    });
    expect(request.model).toBe("test-model");
    expect(request.max_tokens).toBeGreaterThanOrEqual(8000);
    expect(request.fallbacks).toBe("default");
    expect(request.output_config.format).toEqual({
      type: "json_schema",
      schema: notes.ANSWER_SCHEMA
    });
    expect(notes.ANSWER_SCHEMA.required.sort()).toEqual([...LANGUAGES].sort());
    expect(Object.keys(notes.ANSWER_SCHEMA.properties).sort()).toEqual([...LANGUAGES].sort());
    expect(notes.ANSWER_SCHEMA.additionalProperties).toBe(false);
    expect(request.messages).toHaveLength(1);
    expect(request.messages[0].role).toBe("user");
    for (const language of LANGUAGES) {
      const shown = appNotes[language]!.replace(/(?: <!-- preview:[a-z-]+ -->)+$/gm, "");
      expect(request.messages[0].content).toContain(
        `<notes language="${language}">\n${shown}\n</notes>`
      );
    }
    // The faults' paragraph, not the word: a version's notes can say "refused" themselves.
    expect(request.messages[0].content).not.toContain("A first answer was refused");
  });

  it("gives the notes without the markers of the feature previews", () => {
    const request = notes.storeNotesRequest({
      store: "app-store",
      version: "9.9.9",
      notes: byLanguage(
        (language) =>
          `### New\n\n- **Title ${language}**: a sentence. <!-- preview:bank-card --> <!-- preview:card-links -->\n- **Other**: more. <!-- preview:contacts -->`
      ),
      model: "test-model"
    });
    const content: string = request.messages[0].content;
    expect(content).not.toContain("<!--");
    expect(content).toContain(
      '<notes language="fr">\n### New\n\n- **Title fr**: a sentence.\n- **Other**: more.\n</notes>'
    );
  });

  it("tells each store's rules", () => {
    for (const store of STORES) {
      const { system } = notes.storeNotesRequest({
        store,
        version,
        notes: appNotes,
        model: "test-model"
      });
      expect(notes.targetLength(store)).toBeLessThan(notes.STORES[store].maxLength);
      expect(system).toContain(`at most ${notes.targetLength(store)} characters`);
      expect(system).toContain(notes.STORES[store].name);
      for (const name of notes.STORES[store].otherPlatforms) expect(system).toContain(name);
      expect(system).toContain("no Markdown");
      expect(system).toContain("no emoji");
    }
  });

  it("tells the faults of a refused answer", () => {
    const request = notes.storeNotesRequest({
      store: "app-store",
      version,
      notes: appNotes,
      model: "test-model",
      faults: ['fi: names "Android", another platform\'s']
    });
    expect(request.messages[0].content).toContain(
      'A first answer was refused for these faults. Write every text again, without them:\n- fi: names "Android", another platform\'s'
    );
  });

  it("is refused for a version without notes in a language, or another store", () => {
    const run = (store: string, appNotes: Record<string, string> | undefined) => () =>
      notes.storeNotesRequest({ store, version: "9.9.9", notes: appNotes, model: "test-model" });
    expect(run("google-play", undefined)).toThrow("release-notes/9.9.9/fr.md: missing.");
    expect(run("google-play", { ...byLanguage(() => "### New"), fi: " " })).toThrow(
      "release-notes/9.9.9/fi.md: missing."
    );
    expect(
      run(
        "huawei",
        byLanguage(() => "### New")
      )
    ).toThrow('No store "huawei".');
  });
});

describe("Claude's answer", () => {
  const good = byLanguage((language) => `New\n• A change (${language}).`);

  it("gives each language's text, without carriage returns nor blank edges", () => {
    expect(
      notes.readStoreNotesAnswer(
        "google-play",
        claudeMessage({ ...good, fi: "\r\nNew\r\n• A change.\r\n\r\n" })
      )
    ).toEqual({ notes: { ...good, fi: "New\n• A change." } });
  });

  it("is refused when it is not complete", () => {
    const read = (message: unknown) => notes.readStoreNotesAnswer("app-store", message);
    expect(read(claudeMessage(good, "refusal"))).toEqual({
      faults: ["the request was declined"]
    });
    expect(read(claudeMessage(good, "max_tokens"))).toEqual({
      faults: ["the answer was cut off at its longest"]
    });
    expect(read(claudeMessage(good, "pause_turn"))).toEqual({
      faults: ['the answer stopped for "pause_turn"']
    });
    expect(read(null)).toEqual({ faults: ['the answer stopped for "undefined"'] });
  });

  it("is refused when it is not one text per language", () => {
    const read = (answer: unknown) =>
      notes.readStoreNotesAnswer("app-store", claudeMessage(answer));
    expect(read("New: a change")).toEqual({ faults: ["the answer is not JSON"] });
    expect(read("[]")).toEqual({ faults: ["the answer is not one text per language"] });
    expect(read("null")).toEqual({ faults: ["the answer is not one text per language"] });
    const { fi: _fi, ...withoutFinnish } = good;
    expect(read(withoutFinnish)).toEqual({
      faults: ["the answer's languages are de, en, es, fr, it, pt"]
    });
    expect(read({ ...good, ja: "New" })).toEqual({
      faults: ["the answer's languages are de, en, es, fi, fr, it, ja, pt"]
    });
    expect(read({})).toEqual({ faults: ["the answer's languages are none"] });
    expect(read({ ...good, de: ["New"] })).toEqual({ faults: ["de: not a text"] });
  });

  it("is refused with every faulty text's faults", () => {
    expect(
      notes.readStoreNotesAnswer(
        "google-play",
        claudeMessage({ ...good, fr: "**Nouveau** sur iPhone", fi: "é".repeat(501) })
      )
    ).toEqual({
      faults: [
        "fr: Markdown, which the store shows as written",
        'fr: names "iPhone", another platform\'s',
        "fi: 501 characters, at most 500"
      ]
    });
  });

  it("is the answer of the model that went on when another declined", () => {
    const message = {
      stop_reason: "end_turn",
      content: [
        { type: "text", text: '{"fr": "' },
        { type: "fallback", from: { model: "a" }, to: { model: "b" } },
        { type: "text", text: JSON.stringify(good) }
      ]
    };
    expect(notes.readStoreNotesAnswer("app-store", message)).toEqual({ notes: good });
  });
});
