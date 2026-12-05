import { FDROID_ABIS, getBuildNumber } from "../../app.config";
import { version } from "../../package.json";

import { LANGUAGES } from "@/i18n/languages";

// Node's types are not loaded (tsconfig `types` only lists jest), and loading them would expose
// Node APIs to app code, which runs on Hermes: only what this test needs is typed here.
declare const __dirname: string;
const { readFileSync, existsSync } = jest.requireActual<{
  readFileSync(path: string, encoding: "utf8"): string;
  existsSync(path: string): boolean;
}>("fs");
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");

/*
 * F-Droid reads the listing and the changelogs from fastlane/metadata/android/<locale>/ in the
 * commit it builds; a version's changelog is changelogs/<versionCode>.txt, of the version's
 * CurrentVersionCode: the highest versionCode of its builds, one per ABI (app.config.ts,
 * FDROID_ABIS; fdroidserver's checkupdates and update). F-Droid cuts it at 500
 * characters (fdroidserver's `char_limits.whatsNew`): a longer text would reach the store cut.
 * Plain text: F-Droid does not render Markdown. Google Play gets none of this listing (the
 * release's Android submission leaves it out, deploy-workflows.test.ts).
 */
const METADATA = join(__dirname, "..", "..", "fastlane", "metadata", "android");
const MAX_CHANGELOG_CHARS = 500;

/**
 * The store locale of each app language. Swiss German has none: the stores show it the German
 * listing.
 */
const STORE_LOCALES: Readonly<Record<Exclude<(typeof LANGUAGES)[number], "de-CH">, string>> = {
  fr: "fr-FR",
  en: "en-US",
  de: "de-DE",
  it: "it-IT",
  es: "es-ES",
  pt: "pt-PT",
  fi: "fi-FI"
};

describe("the fastlane changelogs", () => {
  it("map every app language but Swiss German to a store locale", () => {
    expect(Object.keys(STORE_LOCALES).sort()).toEqual(
      LANGUAGES.filter((language) => language !== "de-CH").sort()
    );
  });

  const versionCode = getBuildNumber(version) * 10 + Math.max(...Object.values(FDROID_ABIS));

  it.each(Object.values(STORE_LOCALES))(
    "hold this version's changelog in %s, plain text within the stores' limit",
    (locale) => {
      const path = join(METADATA, locale, "changelogs", `${versionCode}.txt`);
      expect(existsSync(path)).toBe(true);
      const text = readFileSync(path, "utf8").trim();
      expect(text.length).toBeGreaterThan(0);
      expect([...text].length).toBeLessThanOrEqual(MAX_CHANGELOG_CHARS);
      expect(text).not.toMatch(/\*\*|^#/m);
    }
  );

  // Swiss Bitcoin Pay's F-Droid users (v2) cannot update to sattle.me, signed with another key: the
  // changelog tells them to uninstall it, to keep their onchain wallet's 12 words and their
  // account's e-mail and password first, and when the v2 service ends.
  it.each(Object.values(STORE_LOCALES))("tells v2's F-Droid users what to do in %s", (locale) => {
    const text = readFileSync(join(METADATA, locale, "changelogs", `${versionCode}.txt`), "utf8");
    for (const part of ["Swiss Bitcoin Pay", "F-Droid", "sattle.me", " 12 ", "v2", "31.12.2026"]) {
      expect({ locale, part, found: text.includes(part) }).toEqual({ locale, part, found: true });
    }
  });
});

/*
 * The listing F-Droid shows, from the same folders: its limits (fdroidserver's `char_limits`, which
 * its lint enforces: `name` 50, `summary` 80, `description` 4000 characters). Plain text.
 */
const LISTING_LIMITS = {
  "title.txt": 50,
  "short_description.txt": 80,
  "full_description.txt": 4000
} as const;

describe("the F-Droid listing", () => {
  it.each(Object.values(STORE_LOCALES))(
    "is sattle.me's in %s, within F-Droid's limits",
    (locale) => {
      for (const [file, limit] of Object.entries(LISTING_LIMITS)) {
        const text = readFileSync(join(METADATA, locale, file), "utf8").trim();
        expect({ file, empty: text.length === 0 }).toEqual({ file, empty: false });
        expect({ file, length: [...text].length <= limit }).toEqual({ file, length: true });
        expect(text).not.toMatch(/\*\*|^#/m);
      }
      expect(readFileSync(join(METADATA, locale, "title.txt"), "utf8").trim()).toBe("sattle.me");
    }
  );
});
