// scripts/fdroid-apk-fixed-values.js: an F-Droid APK holds no value of the machine that built it
// (plugins/reproducible-build), checked by the CI's rehearsal and before each release publishes
// it. Read here from files the test writes: a resource table's strings, UTF-8 and UTF-16, and
// expo-updates' embedded manifest.
const script = jest.requireActual<{
  ALLOWED_ADDRESSES: string[];
  fixedValues(resources: Uint8Array, manifest: Uint8Array): { addresses: string[]; id: string };
  ipv4Addresses(bytes: Uint8Array): string[];
}>("../../scripts/fdroid-apk-fixed-values.js");

const ID = "d712affb-7fed-4349-861f-47823803dd25";
const FIXED_MANIFEST = `{"id":"${ID}","commitTime":0,"assets":[{"name":"back-icon-mask"}]}`;

/** `text` as UTF-16LE bytes. */
function utf16(text: string): number[] {
  return [...text].flatMap((char) => [char.charCodeAt(0) & 0xff, char.charCodeAt(0) >> 8]);
}

/**
 * A resource table: its RES_TABLE_TYPE header (type 2, header size 12, total size, one package),
 * then `strings` as UTF-8 (a length byte twice, the bytes, a 0) and `wide` as UTF-16.
 */
function resourceTable(strings: string[], wide: string[] = []): Uint8Array {
  const body = [
    ...strings.flatMap((text) => [text.length, text.length, ...new TextEncoder().encode(text), 0]),
    ...wide.flatMap((text) => [text.length, 0, ...utf16(text), 0, 0])
  ];
  const size = 12 + body.length;
  return Uint8Array.from([2, 0, 12, 0, size & 0xff, (size >> 8) & 0xff, 0, 0, 1, 0, 0, 0, ...body]);
}

const text = (value: string) => new TextEncoder().encode(value);

describe("an F-Droid APK's fixed values", () => {
  it("allows the loopback address and a fixed manifest", () => {
    expect(script.ALLOWED_ADDRESSES).toEqual(["127.0.0.1"]);
    const resources = resourceTable(["localhost", "8081", "127.0.0.1", "sattle.me"]);
    expect(script.fixedValues(resources, text(FIXED_MANIFEST))).toEqual({
      addresses: ["127.0.0.1"],
      id: ID
    });
    expect(script.fixedValues(resourceTable(["localhost"]), text(FIXED_MANIFEST))).toEqual({
      addresses: [],
      id: ID
    });
  });

  // React Native's dev server host, the build machine's address when the build does not fix it:
  // 172.17.0.2 in a container of Docker's default network (the F-Droid APK of 3.0.3).
  it("refuses a build machine's address, in UTF-8 or UTF-16 strings", () => {
    const manifest = text(FIXED_MANIFEST);
    expect(() => script.fixedValues(resourceTable(["127.0.0.1", "172.17.0.2"]), manifest)).toThrow(
      "resources.arsc holds a build machine's address: 172.17.0.2."
    );
    expect(() => script.fixedValues(resourceTable([], ["192.168.213.2"]), manifest)).toThrow(
      /address: 192\.168\.213\.2\./
    );
    // A UTF-16 string that starts at an odd offset (12 + 5 + 2 bytes).
    const odd = resourceTable(["xy"], ["10.1.0.4"]);
    expect(script.ipv4Addresses(odd)).toEqual(["10.1.0.4"]);
    expect(script.ipv4Addresses(Uint8Array.from([0, ...utf16("10.1.0.4")]))).toEqual(["10.1.0.4"]);
    expect(script.ipv4Addresses(text("http://10.0.2.2:8081/"))).toEqual(["10.0.2.2"]);
  });

  it("reads addresses only, not longer runs of digits and dots", () => {
    expect(
      script.ipv4Addresses(text("1.2.3.4.5 v10.0.2.20.1 1271.0.0.1 127.0.0.256 2.7.6 0.0.0.0"))
    ).toEqual(["0.0.0.0"]);
    expect(script.ipv4Addresses(text("255.255.255.255,8.8.8.8"))).toEqual([
      "255.255.255.255",
      "8.8.8.8"
    ]);
  });

  // expo-updates' manifest as it writes it, before the build fixes it: a random id, the build's
  // time.
  it("refuses an embedded manifest with the time of its build", () => {
    const resources = resourceTable(["127.0.0.1"]);
    expect(() =>
      script.fixedValues(resources, text(`{"id":"${ID}","commitTime":1796650979000,"assets":[]}`))
    ).toThrow("assets/app.manifest does not start with a fixed id and a commitTime of 0.");
    expect(() =>
      script.fixedValues(resources, text(`{"commitTime":0,"id":"${ID}","assets":[]}`))
    ).toThrow(/does not start with a fixed id/);
    expect(() =>
      script.fixedValues(resources, text(`{"id":"1","commitTime":0,"assets":[]}`))
    ).toThrow(/does not start with a fixed id/);
    // An APK without a manifest: unzip wrote nothing.
    expect(() => script.fixedValues(resources, new Uint8Array(0))).toThrow(
      /does not start with a fixed id/
    );
  });

  // An APK without its resource table (unzip wrote nothing) holds no address, and is no APK.
  it("refuses what is not a resource table, naming every value that is not fixed", () => {
    expect(() => script.fixedValues(new Uint8Array(0), text(FIXED_MANIFEST))).toThrow(
      "resources.arsc is not a resource table."
    );
    expect(() => script.fixedValues(text("172.17.0.2 and more"), new Uint8Array(0))).toThrow(
      "resources.arsc is not a resource table.\n" +
        "resources.arsc holds a build machine's address: 172.17.0.2.\n" +
        "assets/app.manifest does not start with a fixed id and a commitTime of 0."
    );
  });
});
