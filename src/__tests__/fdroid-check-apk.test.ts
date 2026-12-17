// scripts/fdroid-check-apk.sh refuses an F-Droid APK that holds a class of Stripe's Terminal SDK or
// of its React Native module (bank card payments, the stores' build only), before fdroiddata's job
// runs: its Python program, read from the script, run here on APKs written by the test.
import { zipSync } from "fflate";

declare const __dirname: string;
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const fs = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
  mkdtempSync(prefix: string): string;
  writeFileSync(file: string, content: Uint8Array): void;
  rmSync(path: string, options: { recursive: true; force: true }): void;
}>("fs");
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>("os");
const { spawnSync } = jest.requireActual<{
  spawnSync(
    file: string,
    args: string[],
    options: { encoding: "utf8" }
  ): { status: number | null; stdout: string; stderr: string };
}>("child_process");

const ROOT = join(__dirname, "..", "..");
const script = fs.readFileSync(join(ROOT, "scripts", "fdroid-check-apk.sh"), "utf8");
const BLOCK = /\npython3 - "\$APKS"\/"\$\{APP_ID\}"_\*\.apk <<'PYTHON'\n([\s\S]*?)\nPYTHON\n/;
const program = BLOCK.exec(script)?.[1];

function uleb128(value: number): number[] {
  const bytes: number[] = [];
  do {
    const low = value & 0x7f;
    value >>>= 7;
    bytes.push(value === 0 ? low : low | 0x80);
  } while (value !== 0);
  return bytes;
}

/**
 * A DEX file whose type_ids name `types`; `strings` are only in its string_ids, as the strings of
 * a class's code are. ASCII names, as the classes' names are.
 */
function dex(types: string[], strings: string[] = []): Uint8Array {
  const all = [...types, ...strings];
  const data = all.map((text) => [
    ...uleb128(text.length),
    ...Array.from(text, (char) => char.charCodeAt(0)),
    0
  ]);
  const stringIdsOff = 0x70;
  const typeIdsOff = stringIdsOff + 4 * all.length;
  const dataOff = typeIdsOff + 4 * types.length;
  const out = new Uint8Array(dataOff + data.reduce((size, bytes) => size + bytes.length, 0));
  const view = new DataView(out.buffer);
  out.set(Array.from("dex\n035\0", (char) => char.charCodeAt(0)));
  view.setUint32(0x38, all.length, true);
  view.setUint32(0x3c, stringIdsOff, true);
  view.setUint32(0x40, types.length, true);
  view.setUint32(0x44, typeIdsOff, true);
  let at = dataOff;
  data.forEach((bytes, index) => {
    view.setUint32(stringIdsOff + 4 * index, at, true);
    out.set(bytes, at);
    at += bytes.length;
  });
  types.forEach((_, index) => view.setUint32(typeIdsOff + 4 * index, index, true));
  return out;
}

/** Runs the script's program on APKs of these files, named as the build names its APKs. */
function check(apks: Record<string, Uint8Array>[]) {
  const dir = fs.mkdtempSync(join(tmpdir(), "fdroid-check-apk-"));
  try {
    const files = apks.map((files, index) => {
      const file = join(dir, `ch.swissbitcoinpay.checkout_${index + 1}.apk`);
      fs.writeFileSync(file, zipSync(files));
      return file;
    });
    return spawnSync("python3", ["-I", "-c", program!, ...files], { encoding: "utf8" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const MANIFEST = { "AndroidManifest.xml": new Uint8Array([3, 0, 8, 0]) };
const APP_TYPES = ["Lch/swissbitcoinpay/checkout/MainApplication;", "Ljava/lang/Object;"];
const STRIPE = "Lcom/stripe/stripeterminal/Terminal;";
const STRIPE_MODULE = "Lcom/stripeterminalreactnative/TapToPay;";

describe("the F-Droid APKs' check for Stripe's SDK", () => {
  it("runs on every APK before fdroiddata's job", () => {
    expect(program).toBeDefined();
    expect(script.search(BLOCK)).toBeGreaterThan(script.indexOf('cp "$apk" tmp/'));
    expect(script.search(BLOCK)).toBeLessThan(script.indexOf('> "$WORK/check-apk.sh"'));
    expect(script).toMatch(/^set -euo pipefail$/m);
  });

  it("passes APKs whose DEX files name no class of Stripe's", () => {
    const result = check([
      { ...MANIFEST, "classes.dex": dex(APP_TYPES, ["com.stripe", "Lcom/stripe/Text;"]) },
      {
        ...MANIFEST,
        "classes.dex": dex(APP_TYPES),
        "classes2.dex": dex(["Lcom/stripes/Other;", "Lcom/example/stripe/Other;"])
      }
    ]);
    expect(result).toMatchObject({ status: 0, stdout: "", stderr: "" });
  });

  it("refuses an APK naming a class of Stripe's SDK or of its module, in any of its DEX files", () => {
    const long = `Lcom/stripe/${"a".repeat(140)};`;
    const result = check([
      { ...MANIFEST, "classes.dex": dex(APP_TYPES) },
      {
        ...MANIFEST,
        "classes.dex": dex(APP_TYPES),
        "classes2.dex": dex([...APP_TYPES, STRIPE, long]),
        "classes3.dex": dex([STRIPE_MODULE])
      }
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr.split("\n")).toEqual([
      "Stripe's classes in an F-Droid APK:",
      `ch.swissbitcoinpay.checkout_2.apk: classes2.dex: ${STRIPE}`,
      `ch.swissbitcoinpay.checkout_2.apk: classes2.dex: ${long}`,
      `ch.swissbitcoinpay.checkout_2.apk: classes3.dex: ${STRIPE_MODULE}`,
      ""
    ]);
  });

  it("refuses an APK without a DEX file, or with a file that is not one", () => {
    const none = check([MANIFEST]);
    expect(none.status).toBe(1);
    expect(none.stderr).toBe("ch.swissbitcoinpay.checkout_1.apk: no DEX file.\n");
    const broken = check([{ ...MANIFEST, "classes.dex": new Uint8Array(0x70) }]);
    expect(broken.status).toBe(1);
    expect(broken.stderr).toContain("ValueError: not a DEX file");
  });
});
