// Our F-Droid repository's files (fdroid/), which scripts/fdroid-index.sh hands fdroidserver with
// the production values written in. Read as text: no YAML parser is a dependency of the project.

const fs = jest.requireActual<{ readFileSync(path: string, encoding: "utf8"): string }>("fs");

const read = (path: string) => fs.readFileSync(path, "utf8");
const config = read("fdroid/config.yml");
const metadata = read("fdroid/metadata/ch.swissbitcoinpay.checkout.yml");
const indexScript = read("scripts/fdroid-index.sh");

/** A folded block (`key: >-` then its lines, indented by `indent` spaces), on one line. */
function folded(text: string, key: string, indent: number): string | undefined {
  const pad = " ".repeat(indent);
  const block = new RegExp(`^ *${key}: >-\\n((?:${pad}\\S.*\\n)+)`, "m").exec(text)?.[1];
  return block
    ?.split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ");
}

describe("our F-Droid repository's files", () => {
  // Users add the repository by this address, for good: the F-Droid client completes an address
  // that does not end with /repo, and follows no redirection.
  it("serve the repository at its address, its certificate written in at the release", () => {
    expect(config).toMatch(/^repo_url: https:\/\/fdroid\.sattle\.me\/repo$/m);
    expect(config).toMatch(/^repo_name: sattle\.me$/m);
    expect(folded(config, "repo_description", 2)).toMatch(/Stripe.*Google services/);
    // The last version only: the GitHub releases keep them all.
    expect(config).toMatch(/^archive_older: 0$/m);
    expect(config).toMatch(/^repo_icon: icon\.png$/m);
    expect(indexScript).toContain('cp "$SOURCE/assets/images/icon.png" repo/icons/icon.png\n');
    // No key here: the repository's certificate is the release's variable FDROID_REPO_PUBKEY.
    expect(config).not.toMatch(/^(repo_pubkey|repo_keyalias|keystore\w*|keypass):/m);
    expect(indexScript).toContain(
      `printf 'repo_pubkey: %s\\n' "$FDROID_REPO_PUBKEY" >> config.yml\n`
    );
    // The domain's root leads to fdroidserver's page of the repository.
    expect(read("fdroid/index.html")).toContain(
      '<meta http-equiv="refresh" content="0; url=repo/" />'
    );
    expect(indexScript).toContain('cp "$SOURCE/fdroid/index.html" "$SITE/index.html"\n');
  });

  // A version above CurrentVersionCode is "Beta", which clients do not offer by default: without
  // the field, fdroidserver takes the highest versionCode of the APKs.
  it("list the app: no current version, the F-Droid key's APKs only, its non-free parts", () => {
    expect(metadata).not.toMatch(/^(CurrentVersion\w*|Builds|Binaries|Repo\w*|UpdateCheck\w*):/m);
    expect(metadata).toMatch(/^AllowedAPKSigningKeys: "@FDROID_SIGNING_CERT_SHA256@"$/m);
    expect(indexScript).toContain(
      'sed "s/@FDROID_SIGNING_CERT_SHA256@/$FDROID_SIGNING_CERT_SHA256/" \\\n'
    );
    expect(indexScript).toContain("if grep -q '@[A-Z0-9_]*@' \"metadata/$APP_ID.yml\"; then\n");
    // The embedded Stripe SDK, and the services the app reaches.
    expect(metadata).toMatch(/^AntiFeatures:\n {2}NonFreeDep:\n/m);
    expect(folded(metadata, "en-US", 6)).toMatch(/Stripe Terminal's SDK.*Google services/);
    expect(metadata).toMatch(
      /^ {2}NonFreeNet:\n {4}en-US: >-\n(?: {6}.*\n)*? {6}.*through Stripe\.\n/m
    );
    expect(metadata).toContain("\nLicense: AGPL-3.0-only\n");
    expect(read("LICENSE")).toContain("GNU AFFERO GENERAL PUBLIC LICENSE");
    // Its texts and images: the store listing, copied where fdroidserver reads them.
    expect(indexScript).toContain('cp -R "$SOURCE/fastlane/metadata/android" "metadata/$APP_ID"\n');
  });
});
