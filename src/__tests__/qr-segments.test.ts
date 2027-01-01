import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

import { qrRuns, type QrLevel } from "@/components/ui/qr-modules";
import { qrSegments, type QrSegment } from "@/components/ui/qr-segments";
import { paymentUri } from "@/lib/onchain/bip21";

import { taprootAddress } from "../../jest/bitcoin";
import { encodeBech32, encodeLnurl, makeInvoice, preimagePair } from "../../jest/lightning";

/*
 * What a QR code stores of its text (qr-segments.ts): a payment URI's address and invoice in
 * uppercase, everything else as it is.
 */

// Node's types are not loaded (tsconfig `types` only lists jest): only what this test needs.
const { readFileSync } = jest.requireActual<{ readFileSync(file: string): Uint8Array }>("fs");

const TAPROOT = taprootAddress(7);
/** BIP-173's P2WPKH example. */
const P2WPKH = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
const BASE58 = "1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2";
const INVOICE = makeInvoice({
  amountMsat: 2_100_000n,
  paymentHash: preimagePair(1).paymentHash,
  description: "Two coffees"
});

const byte = (data: string): QrSegment => ({ data, mode: "Byte" });
const upper = (data: string): QrSegment => ({ data: data.toUpperCase(), mode: "Alphanumeric" });
const sale = (invoice?: string, title?: string) =>
  paymentUri({ address: TAPROOT, sats: 2100n, invoice, title });

describe("a payment URI", () => {
  it.each<[string, string, QrSegment[]]>([
    [
      "both networks",
      sale(INVOICE),
      [byte("bitcoin:"), upper(TAPROOT), byte("?amount=0.000021&lightning="), upper(INVOICE)]
    ],
    ["Lightning alone", `lightning:${INVOICE}`, [byte("lightning:"), upper(INVOICE)]],
    ["Bitcoin alone", sale(), [byte("bitcoin:"), upper(TAPROOT), byte("?amount=0.000021")]],
    ["an address without parameters", `bitcoin:${P2WPKH}`, [byte("bitcoin:"), upper(P2WPKH)]],
    [
      "a title before the invoice",
      sale(INVOICE, "Café & thé"),
      [
        byte("bitcoin:"),
        upper(TAPROOT),
        byte(
          "?amount=0.000021&label=Caf%C3%A9%20%26%20th%C3%A9&message=Caf%C3%A9%20%26%20th%C3%A9&lightning="
        ),
        upper(INVOICE)
      ]
    ],
    [
      "a parameter after the invoice",
      `bitcoin:${TAPROOT}?lightning=${INVOICE}&label=Bakery`,
      [byte("bitcoin:"), upper(TAPROOT), byte("?lightning="), upper(INVOICE), byte("&label=Bakery")]
    ],
    [
      "a base58 address, whose case matters",
      `bitcoin:${BASE58}?amount=1&lightning=${INVOICE}`,
      [byte(`bitcoin:${BASE58}?amount=1&lightning=`), upper(INVOICE)]
    ],
    [
      "another parameter whose name ends the same",
      `bitcoin:${TAPROOT}?xlightning=${INVOICE}`,
      [byte("bitcoin:"), upper(TAPROOT), byte(`?xlightning=${INVOICE}`)]
    ]
  ])("stores %s compactly, its text the same but for the case", (_, value, segments) => {
    expect(qrSegments(value)).toEqual(segments);
    const stored = segments.map(({ data }) => data).join("");
    expect(stored.toLowerCase()).toBe(value.toLowerCase());
  });
});

it.each([
  ["a base58 address", `bitcoin:${BASE58}?amount=0.5`],
  ["an address in mixed case", `bitcoin:${TAPROOT.slice(0, -1)}${TAPROOT.slice(-1).toUpperCase()}`],
  ["texts already in uppercase", `bitcoin:${TAPROOT.toUpperCase()}`],
  ["an invoice already in uppercase", `lightning:${INVOICE.toUpperCase()}`],
  ["a wrong checksum", `lightning:${INVOICE.slice(0, -1)}${INVOICE.endsWith("q") ? "p" : "q"}`],
  ["an address longer than BIP-173 allows", `bitcoin:${encodeBech32("bc", Array(90).fill(0))}`],
  ["another chain's address", `bitcoin:${encodeBech32("ltc", Array(33).fill(0))}`],
  ["a Lightning address", "lightning:bakehouse@wallet.example"],
  ["an LNURL", `lightning:${encodeLnurl("https://pay.example.com/lnurlp/bakehouse")}`],
  ["a Spark address", encodeBech32("spark", Array(58).fill(3), 0x2bc830a3)],
  ["an address without its scheme", TAPROOT],
  ["a link with an invoice", `https://pay.example.com/?lightning=${INVOICE}`],
  ["an invitation", "https://app.example.com/join#aBcD-1234"]
])("leaves %s as it is, in one segment of bytes", (_, value) => {
  expect(qrSegments(value)).toEqual([byte(value)]);
});

it("stores nothing of an empty text", () => {
  expect(qrSegments("")).toEqual([]);
});

describe("read by a scanner (ZXing)", () => {
  /** Pixels per module, and the quiet zone around the code, in modules. */
  const SCALE = 4;
  const QUIET = 4;

  beforeAll(async () => {
    const wasm = readFileSync("node_modules/zxing-wasm/dist/reader/zxing_reader.wasm");
    await prepareZXingModule({
      overrides: { wasmBinary: Uint8Array.from(wasm).buffer },
      fireImmediately: true
    });
  });

  /** The texts ZXing reads in the drawing of `value`'s code. */
  async function scan(value: string, level: QrLevel): Promise<string[]> {
    const { count, rows } = qrRuns(value, level);
    const width = (count + 2 * QUIET) * SCALE;
    const data = new Uint8ClampedArray(width * width * 4).fill(255);
    rows.forEach((runs, row) => {
      for (const { start, length } of runs) {
        for (let y = (row + QUIET) * SCALE; y < (row + QUIET + 1) * SCALE; y++) {
          for (let x = (start + QUIET) * SCALE; x < (start + length + QUIET) * SCALE; x++) {
            data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
          }
        }
      }
    });
    const image = { data, width, height: width, colorSpace: "srgb" } as ImageData;
    return (await readBarcodes(image, { formats: ["QRCode"] })).map(({ text }) => text);
  }

  it("gives the URI, its address and its invoice in uppercase", async () => {
    const [ADDRESS, PR] = [TAPROOT.toUpperCase(), INVOICE.toUpperCase()];
    await expect(scan(sale(INVOICE), "M")).resolves.toEqual([
      `bitcoin:${ADDRESS}?amount=0.000021&lightning=${PR}`
    ]);
    await expect(scan(`lightning:${INVOICE}`, "Q")).resolves.toEqual([`lightning:${PR}`]);
    await expect(scan(sale(), "Q")).resolves.toEqual([`bitcoin:${ADDRESS}?amount=0.000021`]);
  });

  it("gives any other text as it is", async () => {
    const link = "https://app.example.com/join#aBcD-1234";
    await expect(scan(link, "M")).resolves.toEqual([link]);
  });
});
