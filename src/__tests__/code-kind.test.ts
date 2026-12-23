import {
  codeMark,
  codeUri,
  hasCodeChoice,
  saleCodes,
  type CodeKind
} from "@/features/terminal/code-kind";
import type { Invoice } from "@/lib/lightning/lnurl";

/*
 * The code an open sale shows by the choice of the point of sale (code-kind.ts): what it holds, and
 * the mark in its middle.
 */

const PR = "lnbc306250n1p5test";
const ADDRESS = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const invoice = { pr: PR } as Invoice;
const KINDS: CodeKind[] = ["lightning", "both", "onchain"];

const bothNetworks = { address: ADDRESS, invoice, sats: 30625n };
const lightningOnly = { address: null, invoice, sats: 30625n };
const onchainOnly = { address: ADDRESS, invoice: null, sats: 30625n };

describe("the code of a sale payable over both networks", () => {
  it("is a choice", () => expect(hasCodeChoice(bothNetworks)).toBe(true));

  it("holds the address, its amount and the invoice when unified, without a mark", () => {
    expect(codeUri(bothNetworks, "both")).toBe(
      `bitcoin:${ADDRESS}?amount=0.00030625&lightning=${PR}`
    );
    expect(codeMark(bothNetworks, "both")).toBeNull();
  });

  it("holds the invoice alone for Lightning", () => {
    expect(codeUri(bothNetworks, "lightning")).toBe(`lightning:${PR}`);
    expect(codeMark(bothNetworks, "lightning")).toBe("lightning");
  });

  it("holds the address and its amount alone for Bitcoin", () => {
    expect(codeUri(bothNetworks, "onchain")).toBe(`bitcoin:${ADDRESS}?amount=0.00030625`);
    expect(codeMark(bothNetworks, "onchain")).toBe("bitcoin");
  });

  it("is one of three, those with a mark at the level that restores what it hides", () =>
    expect(saleCodes(bothNetworks)).toEqual([
      { value: `lightning:${PR}`, level: "Q" },
      { value: `bitcoin:${ADDRESS}?amount=0.00030625&lightning=${PR}`, level: "M" },
      { value: `bitcoin:${ADDRESS}?amount=0.00030625`, level: "Q" }
    ]));
});

describe("the code of a sale payable over one network", () => {
  it.each(KINDS)("ignores the choice of %s, without an address", (kind) => {
    expect(hasCodeChoice(lightningOnly)).toBe(false);
    expect(codeUri(lightningOnly, kind)).toBe(`lightning:${PR}`);
    expect(codeMark(lightningOnly, kind)).toBe("lightning");
  });

  it.each(KINDS)("ignores the choice of %s, without an invoice", (kind) => {
    expect(hasCodeChoice(onchainOnly)).toBe(false);
    expect(codeUri(onchainOnly, kind)).toBe(`bitcoin:${ADDRESS}?amount=0.00030625`);
    expect(codeMark(onchainOnly, kind)).toBe("bitcoin");
  });

  it("has none to choose from", () => {
    expect(saleCodes(lightningOnly)).toEqual([]);
    expect(saleCodes(onchainOnly)).toEqual([]);
  });

  it("has no code without either", () =>
    expect(codeUri({ address: null, invoice: null, sats: 30625n }, "both")).toBeNull());
});
