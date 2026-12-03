import packageJson from "../../package.json";

import { compareVersions } from "@/features/release-notes/releases";

// Node's modules, typed here: the app's TypeScript has no Node types.
const fs = jest.requireActual<{
  readdirSync(path: string): string[];
  writeFileSync(path: string, text: string): void;
  mkdirSync(path: string, options: { recursive: true }): void;
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
}>("fs");
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>("os");

type Store = "google-play" | "app-store";

// scripts/store-notes.js: the stores' "What's new" of each version, which the release sends.
const notes = jest.requireActual<{
  STORES: Record<Store, { maxLength: number; forbidden: RegExp }>;
  STORE_NOTES_FROM: string;
  noteLanguageOf(locale: string): string | null;
  readStoreNotes(version: string, store: string, dir?: string): Record<string, string>;
  storeLength(text: string): number;
  storeNoteFaults(store: Store, text: string): string[];
}>("../../scripts/store-notes.js");
const releaseNotes = jest.requireActual<{
  NOTES_DIR: string;
  NOTE_LANGUAGES: string[];
  STORE_FOLDERS: Set<string>;
  readReleaseNotes(dir?: string): Record<string, Record<string, string>>;
}>("../../scripts/release-notes.js");

const STORES = Object.keys(notes.STORES) as Store[];

describe("the stores' notes of the versions", () => {
  // A release sends them for review with the version: its job fails without them.
  it("are written for package.json's version, from STORE_NOTES_FROM on", () => {
    const order = compareVersions(packageJson.version, notes.STORE_NOTES_FROM);
    expect(order).not.toBeNull();
    if (order! >= 0) {
      for (const store of STORES) {
        expect(Object.keys(notes.readStoreNotes(packageJson.version, store)).sort()).toEqual(
          [...releaseNotes.NOTE_LANGUAGES].sort()
        );
      }
    }
  });

  it("are within each store's rules, for every version that has them", () => {
    const versions = fs
      .readdirSync(releaseNotes.NOTES_DIR)
      .filter((key) => /^\d+\.\d+\.\d+$/.test(key))
      .filter((key) => compareVersions(key, notes.STORE_NOTES_FROM)! >= 0);
    expect(versions).toContain(notes.STORE_NOTES_FROM);
    for (const version of versions) {
      for (const store of STORES) expect(() => notes.readStoreNotes(version, store)).not.toThrow();
    }
  });

  it("are in the folders the app's notes leave out", () => {
    expect([...releaseNotes.STORE_FOLDERS].sort()).toEqual([...STORES].sort());
  });
});

describe("a store's notes", () => {
  it("count characters as the stores do: one per Unicode character", () => {
    expect(notes.storeLength("été")).toBe(3);
    expect(notes.storeLength("•🙂")).toBe(2);
    expect(notes.storeNoteFaults("google-play", "é".repeat(500))).toEqual([]);
    expect(notes.storeNoteFaults("google-play", "é".repeat(501))).toEqual([
      "501 characters, at most 500"
    ]);
    expect(notes.storeNoteFaults("app-store", "a".repeat(4000))).toEqual([]);
    expect(notes.storeNoteFaults("app-store", "a".repeat(4001))).toEqual([
      "4001 characters, at most 4000"
    ]);
  });

  it("are refused empty, in Markdown, or naming another platform", () => {
    expect(notes.storeNoteFaults("google-play", "  ")).toEqual(["empty"]);
    for (const text of ["**New**", "### New", "A `code`", "A [link](https://example.com)"]) {
      expect(notes.storeNoteFaults("app-store", text)).toEqual([
        "Markdown, which the store shows as written"
      ]);
    }
    expect(notes.storeNoteFaults("google-play", "Now on iPhone")).toEqual([
      'names "iPhone", another platform\'s'
    ]);
    expect(notes.storeNoteFaults("app-store", "Google Password Manager")).toEqual([
      'names "Google", another platform\'s'
    ]);
    expect(notes.storeNoteFaults("app-store", "Faster on android")).toEqual([
      'names "android", another platform\'s'
    ]);
    expect(notes.storeNoteFaults("app-store", "New\n• Faster.\n\nFixed\n• A crash.")).toEqual([]);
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

  describe("files", () => {
    let dir: string;
    const write = (path: string, text = "New\n• A change.\n") => {
      fs.mkdirSync(join(dir, path, ".."), { recursive: true });
      fs.writeFileSync(join(dir, path), text);
    };
    const complete = (folder: string, extension: string, text?: string) => {
      for (const language of releaseNotes.NOTE_LANGUAGES) {
        write(`${folder}/${language}.${extension}`, text);
      }
    };

    beforeEach(() => {
      dir = fs.mkdtempSync(join(tmpdir(), "store-notes-"));
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    it("are read without their line ends' carriage returns nor their blank edges", () => {
      complete("3.1.0/google-play", "txt", "\r\nNew\r\n• A change.\r\n\r\n");
      expect(notes.readStoreNotes("3.1.0", "google-play", dir).fi).toBe("New\n• A change.");
    });

    it("are refused missing, faulty or among other files", () => {
      expect(() => notes.readStoreNotes("3.1.0", "app-store", dir)).toThrow(
        "release-notes/3.1.0/app-store: missing."
      );
      complete("3.1.0/app-store", "txt");
      expect(() => notes.readStoreNotes("3.1.0", "huawei", dir)).toThrow('No store "huawei".');
      fs.rmSync(join(dir, "3.1.0", "app-store", "fi.txt"));
      write("3.1.0/app-store/ja.txt");
      expect(() => notes.readStoreNotes("3.1.0", "app-store", dir)).toThrow(
        "release-notes/3.1.0/app-store: missing fi.txt; unexpected ja.txt"
      );
      fs.rmSync(join(dir, "3.1.0", "app-store", "ja.txt"));
      write("3.1.0/app-store/fi.txt", "Uusi Android-sovellus");
      expect(() => notes.readStoreNotes("3.1.0", "app-store", dir)).toThrow(
        'release-notes/3.1.0/app-store/fi.txt: names "Android", another platform\'s.'
      );
    });

    it("are no app notes, but other folders are refused there", () => {
      complete("3.1.0", "md", "### New\n\n- A change.\n");
      complete("3.1.0/google-play", "txt");
      complete("3.1.0/app-store", "txt");
      expect(Object.keys(releaseNotes.readReleaseNotes(dir))).toEqual(["3.1.0"]);
      complete("3.1.0/huawei", "txt");
      expect(() => releaseNotes.readReleaseNotes(dir)).toThrow("unexpected huawei");
    });
  });
});
