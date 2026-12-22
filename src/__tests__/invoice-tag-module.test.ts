// The native module of the invoice's tag (modules/invoice-tag), read as text: the native build
// itself is not run by the tests.
declare const __dirname: string;
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const { readFileSync } = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
}>("fs");

const MODULE = join(__dirname, "..", "..", "modules", "invoice-tag");
const read = (...path: string[]) => readFileSync(join(MODULE, ...path), "utf8");

describe("the invoice's tag module", () => {
  const manifest = read("android", "src", "main", "AndroidManifest.xml");

  it("is Android's only", () => {
    expect(JSON.parse(read("expo-module.config.json"))).toEqual({
      platforms: ["android"],
      android: { modules: ["me.sattle.invoicetag.InvoiceTagModule"] }
    });
  });

  it("keeps the app on the stores of the phones without card emulation", () => {
    expect(manifest).toMatch(
      /<uses-feature android:name="android\.hardware\.nfc\.hce" android:required="false" \/>/
    );
  });

  it("lets the system's NFC service alone bind to its service", () => {
    expect(manifest.match(/<service/g)).toHaveLength(1);
    expect(manifest).toContain('android:permission="android.permission.BIND_NFC_SERVICE"');
  });

  it("is no NDEF tag unless an invoice is offered: that AID is never declared", () => {
    const aids = read("android", "src", "main", "res", "xml", "invoice_tag_service.xml").matchAll(
      /<aid-filter android:name="([^"]+)"/g
    );
    expect([...aids].map(([, aid]) => aid)).toEqual(["F0736174746C652E6D65"]);
  });
});
