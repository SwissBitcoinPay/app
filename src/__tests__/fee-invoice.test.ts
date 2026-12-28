import { FEE_NOTE, feeInvoice } from "@/lib/fees/fee-invoice";
import { decodeBech32m, wordsToBytes } from "@/lib/lightning/bech32";

/*
 * The Spark invoice that carries the fees' note. The vector is what Spark's own encoder
 * (encodeSparkAddress, buildonspark/spark) makes of the same fields.
 */

const ADDRESS = "spark1pgssxxuyc4t8kynygzv460k442aq2ewhrcvrgczgr8lec9l4a82a6pu0pl3jcc";
const ID = "0000001f-0002-49ba-a952-01d7438f8ae5";
const INVOICE =
  "spark1pgssxxuyc4t8kynygzv460k442aq2ewhrcvrgczgr8lec9l4a82a6pu0zgnssqgjzqqqqqqlqqpynw4f2gqawsu03tjj5r6xwfskjueqwdshgarvv5hx6efzqq2a7v5p";

describe("feeInvoice", () => {
  it("is the one Spark's own encoder makes, the note in it", () => {
    expect(feeInvoice(ADDRESS, ID)).toBe(INVOICE);
    const bytes = wordsToBytes(decodeBech32m(INVOICE)!.words);
    expect(new TextDecoder().decode(bytes)).toContain(FEE_NOTE);
  });

  it("is another one for another transfer", () => {
    expect(feeInvoice(ADDRESS, ID.replace("0002", "0003"))).not.toBe(INVOICE);
  });

  it("is made for a plain Spark address only", () => {
    expect(feeInvoice(INVOICE, ID)).toBeNull();
    expect(feeInvoice(ADDRESS.slice(0, -1), ID)).toBeNull();
    // A taproot address: bech32m too.
    expect(
      feeInvoice("bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr", ID)
    ).toBeNull();
  });
});
