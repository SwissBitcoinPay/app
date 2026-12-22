// zapstore.yaml: what Zapstore's indexer publishes of our GitHub releases, and the listing
// (docs/zapstore.md). Read as text: no YAML parser is a dependency of the project.

const fs = jest.requireActual<{
  readFileSync(path: string, encoding: "utf8"): string;
  readdirSync(path: string): string[];
  existsSync(path: string): boolean;
}>("fs");
const { FDROID_ABIS, releaseName } = jest.requireActual<{
  FDROID_ABIS: Record<string, number>;
  releaseName(abi: string): string;
}>("../../scripts/fdroid-plan.js");
const { version } = jest.requireActual<{ version: string }>("../../package.json");

const read = (path: string) => fs.readFileSync(path, "utf8");
const LISTING = "fastlane/metadata/android/en-US";

/** The keys zsp 2.2.0 reads (its internal/config/config.go): any other is an error, or ignored. */
const ZSP_KEYS = [
  "repository",
  "release_source",
  "release_filter",
  "match",
  "prerelease_channel",
  "channel",
  "name",
  "description",
  "summary",
  "tags",
  "license",
  "website",
  "icon",
  "images",
  "release_notes",
  "supported_nips",
  "min_allowed_version",
  "min_allowed_version_code",
  "metadata_sources"
];

/** The file's values by key, each on its key's line, without the quotes around it. */
const config = Object.fromEntries(
  read("zapstore.yaml")
    .split("\n")
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      const [, key, value] = /^([a-z_]+): (\S.*)$/.exec(line) ?? [];
      return [key, value?.replace(/^'(.*)'$/, "$1")];
    })
);

describe("zapstore.yaml", () => {
  it("holds only keys zsp reads, each with its value on its line", () => {
    for (const key of Object.keys(config)) expect(ZSP_KEYS).toContain(key);
  });

  it("takes the arm64-v8a APK of this repository's version releases", () => {
    expect(config.repository).toBe("https://github.com/SwissBitcoinPay/app");
    const match = new RegExp(config.match);
    expect(
      Object.keys(FDROID_ABIS)
        .map(releaseName)
        .filter((name) => match.test(name))
    ).toEqual([releaseName("arm64-v8a")]);
    const filter = new RegExp(config.release_filter);
    expect(filter.test(`v${version}`)).toBe(true);
    expect(filter.test(`v${version}-beta.1`)).toBe(false);
  });

  it("describes the app with the store listing, in English", () => {
    expect(config.name).toBe(read(`${LISTING}/title.txt`).trim());
    expect(read("fdroid/metadata/ch.swissbitcoinpay.checkout.yml")).toContain(
      `\nLicense: ${config.license}\n`
    );
    expect(config.metadata_sources).toBe("[fastlane]");
    for (const text of ["short_description.txt", "full_description.txt"]) {
      expect(read(`${LISTING}/${text}`).trim()).not.toBe("");
    }
    expect(fs.readdirSync(`${LISTING}/images/phoneScreenshots`)).not.toEqual([]);
    expect(fs.existsSync(config.icon)).toBe(true);
  });
});
