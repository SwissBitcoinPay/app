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
 * characters (fdroidserver's `char_limits.whatsNew`), Google Play refuses more: a longer text would
 * reach the store cut. Plain text: neither renders Markdown.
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
});
