import { qrRuns } from "@/components/ui/qr-modules";
import {
  printReceipt,
  RECEIPT_LOGO_WAIT_MS,
  RECEIPT_PAGE_WAIT_MS,
  takeAutoPrint,
  type ReceiptPage
} from "@/features/receipt/print";
import type { ReceiptPrinter } from "@/features/receipt/printer-format";
import i18n from "@/i18n";
import { readLog } from "@/lib/log/log";
import type { ImageView } from "@/lib/media/image";
import { testReceipt } from "@/lib/receipt/model";

import type * as PrintFake from "../../jest/expo-print";
import {
  installReceiptPrinter,
  printerState,
  receiptImages,
  receiptPrints,
  textsOf
} from "../../jest/receipt-printer";

/*
 * Printing a receipt (src/features/receipt/print.ts): what each printer receives, and what comes of
 * it.
 */

const mockLoadImageView = jest.fn();
jest.mock("@/features/media/images", () => ({
  ...jest.requireActual("@/features/media/images"),
  loadImageView: (...args: unknown[]) => mockLoadImageView(...args)
}));

const { files, printed } = jest.requireMock<typeof PrintFake>("expo-print");

const RECEIPT = testReceipt("Café du Lac", null, new Date(2026, 11, 3, 14, 32));
const LOGO = {} as ImageView;
const LOGO_URI = "data:image/png;base64,iVBORw0KGgo=";

const print = (printer: ReceiptPrinter, logo: ImageView | null = null, page?: ReceiptPage) =>
  printReceipt(RECEIPT, { printer, logo, page, t: i18n.getFixedT("en"), languageTag: "en-GB" });

beforeEach(() => {
  mockLoadImageView.mockReset().mockResolvedValue({ uri: LOGO_URI });
});

describe("printReceipt", () => {
  it("gives a terminal's own printer the rows", async () => {
    installReceiptPrinter({ builtIn: "nyx" });
    await expect(print({ kind: "builtIn" })).resolves.toEqual({ status: "printed" });
    const [sent] = receiptPrints;
    expect(sent).toMatchObject({ to: "builtIn", logo: null });
    expect(textsOf(sent.to === "builtIn" ? sent.rows : [])).toContain("24.50 CHF");
  });

  it.each([
    [58, 384],
    [80, 576]
  ] as const)(
    "sends a Bluetooth printer an image as wide as its %s mm paper",
    async (paper, width) => {
      installReceiptPrinter();
      const address = "00:11:22:AA:BB:CC";
      await expect(print({ kind: "bluetooth", address, name: "P", paper })).resolves.toEqual({
        status: "printed"
      });
      expect(receiptImages[0].width).toBe(width);
      expect(receiptPrints).toEqual([{ to: "bluetooth", address, data: expect.any(Uint8Array) }]);
    }
  );

  it("sends a network printer's image to its address", async () => {
    installReceiptPrinter();
    await print({ kind: "network", host: "tm-t20", port: 9101, paper: 80 });
    expect(receiptPrints).toEqual([
      { to: "network", host: "tm-t20", port: 9101, data: expect.any(Uint8Array) }
    ]);
  });

  it("opens the system's dialog on a page of the paper's width", async () => {
    await expect(print({ kind: "system", paper: 58 })).resolves.toEqual({ status: "shown" });
    expect(files).toHaveLength(1);
    expect(files[0].page.width).toBe(165);
    expect(files[0].html).toContain("24.50 CHF");
    expect(files[0].html).toContain("@page { size: 165pt");
    expect(printed).toEqual([{ html: "", uri: files[0].uri }]);
  });

  it("prints the logo; the name alone when it does not come", async () => {
    installReceiptPrinter({ builtIn: "sunmi" });
    await print({ kind: "builtIn" }, LOGO);
    mockLoadImageView.mockRejectedValueOnce(new Error("offline"));
    await print({ kind: "builtIn" }, LOGO);
    expect(receiptPrints).toMatchObject([{ logo: LOGO_URI }, { logo: null }]);
  });

  it("waits for the logo a short while only", async () => {
    jest.useFakeTimers();
    try {
      installReceiptPrinter({ builtIn: "sunmi" });
      mockLoadImageView.mockReturnValue(new Promise(() => undefined));
      const result = print({ kind: "builtIn" }, LOGO);
      await jest.advanceTimersByTimeAsync(RECEIPT_LOGO_WAIT_MS);
      await expect(result).resolves.toEqual({ status: "printed" });
      expect(receiptPrints).toMatchObject([{ logo: null }]);
    } finally {
      jest.useRealTimers();
    }
  });

  describe("with the code of the sale's page", () => {
    const URL = "https://app.example/pay#aBcD";
    /** The codes each print carried. */
    const codes = () =>
      receiptPrints.map((sent) =>
        sent.to === "builtIn" ? sent.rows.filter(({ kind }) => kind === "code") : []
      );

    it("prints it", async () => {
      installReceiptPrinter({ builtIn: "sunmi" });
      await print({ kind: "builtIn" }, null, async () => URL);
      expect(codes()).toEqual([[{ kind: "code", ...qrRuns(URL, "L") }]]);
    });

    it("prints the receipt without it when there is none, or it fails", async () => {
      jest.spyOn(console, "warn").mockImplementation(() => undefined);
      installReceiptPrinter({ builtIn: "sunmi" });
      for (const page of [
        async () => null,
        async () => Promise.reject(new Error("offline")),
        // More than any code holds.
        async () => "x".repeat(4000)
      ]) {
        await expect(print({ kind: "builtIn" }, null, page)).resolves.toEqual({
          status: "printed"
        });
      }
      expect(codes()).toEqual([[], [], []]);
    });

    it("waits for it a short while only", async () => {
      jest.useFakeTimers();
      try {
        installReceiptPrinter({ builtIn: "sunmi" });
        const result = print({ kind: "builtIn" }, null, () => new Promise(() => undefined));
        await jest.advanceTimersByTimeAsync(RECEIPT_PAGE_WAIT_MS);
        await expect(result).resolves.toEqual({ status: "printed" });
        expect(codes()).toEqual([[]]);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it("tells why it did not print, its code alone in the journal", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    installReceiptPrinter({ failure: "unreachable" });
    await expect(
      print({ kind: "network", host: "printer.secret", port: 9100, paper: 80 })
    ).resolves.toEqual({ status: "failed", failure: "unreachable" });
    const journal = JSON.stringify(readLog().entries);
    expect(journal).toContain("Printing a receipt failed");
    expect(journal).toContain("unreachable");
    expect(journal).not.toContain("printer.secret");
    expect(journal).not.toContain("Café du Lac");
    // Once it works again, the next one prints.
    printerState.failure = null;
    await expect(print({ kind: "network", host: "a", port: 9100, paper: 80 })).resolves.toEqual({
      status: "printed"
    });
  });

  it("prints one receipt at a time", async () => {
    let end = () => {};
    installReceiptPrinter({
      builtIn: "sunmi",
      until: new Promise<void>((resolve) => {
        end = resolve;
      })
    });
    const first = print({ kind: "builtIn" });
    await expect(print({ kind: "builtIn" })).resolves.toEqual({
      status: "failed",
      failure: "busy"
    });
    end();
    await expect(first).resolves.toEqual({ status: "printed" });
    expect(receiptPrints).toHaveLength(1);
  });

  it("prints nothing without the module", async () => {
    await expect(print({ kind: "builtIn" })).resolves.toEqual({
      status: "failed",
      failure: "unreachable"
    });
  });
});

it("lets a sale's receipt come out by itself once", () => {
  expect(takeAutoPrint(1)).toBe(true);
  expect(takeAutoPrint(1)).toBe(false);
  expect(takeAutoPrint(2)).toBe(true);
});
