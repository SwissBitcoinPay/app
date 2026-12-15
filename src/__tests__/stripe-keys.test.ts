// No text of a Stripe key's format in the repository (`rk_live_…`, `sk_test_…`, `pk_live_…`):
// secret scanners take a fake one for a real key, and GitHub's push protection refuses the push.
// The tests build theirs when they run (jest/stripe-keys.ts); a prefix alone ("rk_live_") is not
// a key.

import { fakeStripeKey } from "../../jest/stripe-keys";

// Node's types are not loaded (tsconfig `types` only lists jest): only what this test needs.
declare const __dirname: string;
const { readFileSync, readdirSync } = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
  readdirSync(
    dir: string,
    options: { withFileTypes: true }
  ): { name: string; isDirectory(): boolean; isFile(): boolean }[];
}>("fs");
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");

const ROOT = join(__dirname, "..", "..");

/** A Stripe key as scanners find one: its kind, its mode, then its body. */
const STRIPE_KEY = new RegExp(["\\b(rk|sk|pk)", "(live|test)", "[A-Za-z0-9]{10,}"].join("_"));

/** Folders never in the repository, or generated. */
const SKIPPED = new Set(["node_modules", ".git", "android", "ios", "dist", "coverage", ".expo"]);

/** Files read as text. */
const TEXT = /\.(ts|tsx|js|cjs|mjs|json|md|yml|yaml|txt|swift|kt|java|xml|plist|html|css)$/;

function textFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) textFiles(path, found);
    } else if (entry.isFile() && TEXT.test(entry.name)) {
      found.push(path);
    }
  }
  return found;
}

describe("Stripe keys in the repository", () => {
  it("are built when the tests run, never written", () => {
    const written = textFiles(ROOT)
      .filter((file) => STRIPE_KEY.test(readFileSync(file, "utf8")))
      .map((file) => file.slice(ROOT.length + 1));
    expect(written).toEqual([]);
  });

  it("are found as scanners find them, a prefix alone is not one", () => {
    expect(STRIPE_KEY.test(fakeStripeKey("rk", "live", "51QbXaaaaaaaaaaaaaaaaaaaa7Qx2"))).toBe(
      true
    );
    expect(STRIPE_KEY.test(fakeStripeKey("sk", "test", "51Abcdefghijklmnop"))).toBe(true);
    expect(STRIPE_KEY.test(fakeStripeKey("pk", "live", "51Abcdefghijklmnop"))).toBe(true);
    expect(STRIPE_KEY.test("Paste an rk_live_ key to take payments.")).toBe(false);
    expect(STRIPE_KEY.test("rk_live_…7Qx2")).toBe(false);
  });
});
