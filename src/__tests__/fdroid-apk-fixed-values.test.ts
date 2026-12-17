// scripts/fdroid-apk-fixed-values.js: an APK of our F-Droid repository holds no value of the
// machine that built it (plugins/reproducible-build), checked by the CI's rehearsal and before
// each release signs it. Read here from files the test writes: resource tables in the layouts
// aapt2 writes (ResourceTypes.h), and expo-updates' embedded manifest.
import { FIXED_DEV_SERVER_IP } from "../../plugins/reproducible-build/app.plugin";

const script = jest.requireActual<{
  DEV_SERVER_IP_RESOURCE: string;
  FIXED_DEV_SERVER_IP: string;
  fixedValues(resources: Uint8Array, manifest: Uint8Array): { devServerIp: string; id: string };
  stringResource(resources: Uint8Array, name: string): (string | null)[];
}>("../../scripts/fdroid-apk-fixed-values.js");

const ID = "d712affb-7fed-4349-861f-47823803dd25";
const FIXED_MANIFEST = `{"id":"${ID}","commitTime":0,"assets":[{"name":"back-icon-mask"}]}`;
const text = (value: string) => new TextEncoder().encode(value);

const u16 = (value: number) => [value & 0xff, (value >> 8) & 0xff];
const u32 = (value: number) => [...u16(value & 0xffff), ...u16(value >>> 16)];
const pad4 = (bytes: number[]) => [...bytes, ...Array((4 - (bytes.length % 4)) % 4).fill(0)];
const utf16 = (value: string) => [...value].flatMap((char) => u16(char.charCodeAt(0)));

/** How the table is written: its strings' encoding, its entries' offsets, compact entries. */
type Layout = { utf8: boolean; offsets: "32 bits" | "16 bits" | "sparse"; compact: boolean };
const LAYOUTS: Layout[] = [
  { utf8: true, offsets: "32 bits", compact: false },
  { utf8: false, offsets: "32 bits", compact: false },
  { utf8: true, offsets: "16 bits", compact: false },
  { utf8: true, offsets: "sparse", compact: false },
  { utf8: true, offsets: "sparse", compact: true }
];

/** A string pool chunk; lengths on one or two bytes (UTF-8), two or four (UTF-16). */
function pool(strings: string[], utf8: boolean): number[] {
  const data: number[] = [];
  const offsets: number[] = [];
  const length8 = (n: number) => (n < 0x80 ? [n] : [0x80 | (n >> 8), n & 0xff]);
  const length16 = (n: number) => (n < 0x8000 ? u16(n) : [...u16(0x8000 | (n >> 16)), ...u16(n)]);
  for (const value of strings) {
    offsets.push(data.length);
    if (utf8) {
      const bytes = [...text(value)];
      for (const byte of [...length8(value.length), ...length8(bytes.length), ...bytes, 0]) {
        data.push(byte);
      }
    } else {
      for (const byte of [...length16(value.length), ...utf16(value), 0, 0]) data.push(byte);
    }
  }
  const body = pad4([...offsets.flatMap(u32), ...data]);
  return [
    ...[...u16(0x0001), ...u16(28), ...u32(28 + body.length)],
    ...[...u32(strings.length), ...u32(0), ...u32(utf8 ? 0x100 : 0)],
    ...[...u32(28 + 4 * strings.length), ...u32(0)],
    ...body
  ];
}

/** A resource: its type, name, value (a string, or an integer) and configuration's language. */
type Resource = { type: string; key: string; value: string | number; language?: string };

/** A resource table of one package, with a type chunk per type and language. */
function resourceTable(resources: Resource[], layout: Layout = LAYOUTS[0]): Uint8Array {
  const types = ["attr", "string", "integer"];
  const keys = ["first", ...new Set(resources.map(({ key }) => key))];
  // A long string: its lengths take two bytes in UTF-8, four in UTF-16.
  const values = [layout.utf8 ? "x".repeat(200) : "x".repeat(0x8000)];
  for (const { value } of resources) {
    if (typeof value === "string" && !values.includes(value)) values.push(value);
  }
  const chunks = [...new Set(resources.map(({ type, language }) => `${type}/${language ?? ""}`))];
  const typeChunks = chunks.flatMap((chunk) => {
    const entries = resources.filter(({ type, language }) => `${type}/${language ?? ""}` === chunk);
    const [type, language] = chunk.split("/");
    const data = entries.map(({ key, value }) => {
      const [dataType, word] =
        typeof value === "string" ? [0x03, values.indexOf(value)] : [0x10, value];
      return layout.compact
        ? [...u16(keys.indexOf(key)), ...u16(0x0008 | (dataType << 8)), ...u32(word)]
        : [...u16(8), ...u16(0), ...u32(keys.indexOf(key)), ...u16(8), 0, dataType, ...u32(word)];
    });
    const at = data.map((_, index) => data.slice(0, index).flat().length);
    // A missing entry first, but in a sparse table, which lists the present ones only.
    const offsets = pad4(
      layout.offsets === "sparse"
        ? at.flatMap((offset, index) => [...u16(index + 1), ...u16(offset / 4)])
        : layout.offsets === "16 bits"
          ? [...u16(0xffff), ...at.flatMap((offset) => u16(offset / 4))]
          : [...u32(0xffffffff), ...at.flatMap(u32)]
    );
    const count = layout.offsets === "sparse" ? entries.length : entries.length + 1;
    const flags = layout.offsets === "sparse" ? 0x01 : layout.offsets === "16 bits" ? 0x02 : 0;
    const config = [...u32(64), 0, 0, 0, 0, ...[...(language ?? "")].map((c) => c.charCodeAt(0))];
    const header = [...config, ...Array(64 - config.length).fill(0)];
    const size = 20 + 64 + offsets.length + data.flat().length;
    return [
      ...[...u16(0x0201), ...u16(20 + 64), ...u32(size), types.indexOf(type) + 1, flags, 0, 0],
      ...[...u32(count), ...u32(20 + 64 + offsets.length), ...header, ...offsets, ...data.flat()]
    ];
  });
  const typePool = pool(types, layout.utf8);
  const keyPool = pool(keys, layout.utf8);
  const body = [...typePool, ...keyPool, ...typeChunks];
  const pkg = [
    ...[...u16(0x0200), ...u16(288), ...u32(288 + body.length), ...u32(0x7f)],
    ...Array<number>(256).fill(0),
    ...[...u32(288), ...u32(types.length), ...u32(288 + typePool.length), ...u32(keys.length)],
    ...[...u32(0), ...body]
  ];
  const strings = pool(values, layout.utf8);
  const size = 12 + strings.length + pkg.length;
  return Uint8Array.from([...u16(0x0002), ...u16(12), ...u32(size), ...u32(1), ...strings, ...pkg]);
}

/** A table as a release build writes it: a library's version string, then the fixed host. */
const built = (host: string, layout?: Layout) =>
  resourceTable(
    [
      // Stripe's Tap to Pay SDK's own version, a string that reads like an address.
      { type: "string", key: "version", value: "2.6.0.17" },
      { type: "string", key: "app_name", value: "sattle.me" },
      { type: "integer", key: "react_native_dev_server_port", value: 8081 },
      { type: "integer", key: "react_native_dev_server_ip", value: 7 },
      { type: "string", key: "react_native_dev_server_ip", value: host }
    ],
    layout
  );

describe("the fixed values of an APK of our F-Droid repository", () => {
  it("checks React Native's dev server host, the value plugins/reproducible-build fixes", () => {
    expect(script.DEV_SERVER_IP_RESOURCE).toBe("react_native_dev_server_ip");
    expect(script.FIXED_DEV_SERVER_IP).toBe(FIXED_DEV_SERVER_IP);
  });

  // Other strings may read like addresses: only the dev server's host is the machine's.
  it("reads the dev server's host by its name, in each layout of a resource table", () => {
    for (const layout of LAYOUTS) {
      const table = built("localhost", layout);
      expect({ layout, values: script.fixedValues(table, text(FIXED_MANIFEST)) }).toEqual({
        layout,
        values: { devServerIp: "localhost", id: ID }
      });
      expect(script.stringResource(table, "version")).toEqual(["2.6.0.17"]);
      expect(script.stringResource(table, "app_name")).toEqual(["sattle.me"]);
      expect(script.stringResource(table, "react_native_dev_server_port")).toEqual([]);
    }
  });

  // React Native's Gradle plugin writes the machine's first address that is not a loopback one
  // when the build does not fix it: 172.17.0.2 in a container of Docker's default network.
  it("refuses a build machine's address, in any configuration", () => {
    const manifest = text(FIXED_MANIFEST);
    for (const layout of LAYOUTS) {
      expect(() => script.fixedValues(built("10.1.0.5", layout), manifest)).toThrow(
        "resources.arsc holds a build machine's address: react_native_dev_server_ip is " +
          "10.1.0.5, not localhost."
      );
    }
    const languages = resourceTable([
      { type: "string", key: "react_native_dev_server_ip", value: "localhost" },
      { type: "string", key: "react_native_dev_server_ip", value: "172.17.0.2", language: "fr" }
    ]);
    expect(script.stringResource(languages, "react_native_dev_server_ip")).toEqual([
      "localhost",
      "172.17.0.2"
    ]);
    expect(() => script.fixedValues(languages, manifest)).toThrow(/is 172\.17\.0\.2, not/);
  });

  // A resource React Native would rename, or a build that leaves it out, proves nothing.
  it("refuses a table without the dev server's host, or with another kind of value", () => {
    const manifest = text(FIXED_MANIFEST);
    const without = resourceTable([{ type: "string", key: "version", value: "2.6.0.17" }]);
    expect(() => script.fixedValues(without, manifest)).toThrow(
      "resources.arsc has no string react_native_dev_server_ip."
    );
    const integer = resourceTable([
      { type: "integer", key: "react_native_dev_server_ip", value: 7 }
    ]);
    expect(() => script.fixedValues(integer, manifest)).toThrow(/has no string/);
  });

  // expo-updates' manifest as it writes it, before the build fixes it: a random id, the build's
  // time.
  it("refuses an embedded manifest with the time of its build", () => {
    const resources = built("localhost");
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

  // An APK without its resource table (unzip wrote nothing), or a table cut short.
  it("refuses what is not a resource table, naming every value that is not fixed", () => {
    const manifest = text(FIXED_MANIFEST);
    const table = built("localhost");
    for (const resources of [new Uint8Array(0), table.slice(0, 100), table.slice(0, -40)]) {
      expect(() => script.fixedValues(resources, manifest)).toThrow(
        "resources.arsc is not a resource table."
      );
    }
    expect(() => script.fixedValues(text("172.17.0.2 and more"), new Uint8Array(0))).toThrow(
      "resources.arsc is not a resource table.\n" +
        "assets/app.manifest does not start with a fixed id and a commitTime of 0."
    );
  });
});
