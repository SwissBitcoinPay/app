import type { BondedDevice, BuiltInModel, PrinterFailure } from "@/lib/receipt/native";
import type { ReceiptRow } from "@/lib/receipt/layout";

/**
 * Fake of the app's ReceiptPrinter module for Jest (modules/receipt-printer, the Android app):
 * what each printer received (`receiptPrints`), and how the next prints go (`printerState`).
 * Absent from Jest unless a test registers it (`installReceiptPrinter`), as from the iOS and web
 * apps.
 */

/** A receipt's image as the fake draws it: 8 rows of dots, all black. */
const IMAGE_ROWS = 8;

type Print =
  | { to: "builtIn"; rows: readonly ReceiptRow[]; logo: string | null }
  | { to: "bluetooth"; address: string; data: Uint8Array }
  | { to: "network"; host: string; port: number; data: Uint8Array };

const initialState = () => ({
  builtIn: null as BuiltInModel | null,
  dots: 384,
  bonded: [] as BondedDevice[],
  /** Why every print, and every question, fails; null: they go well. */
  failure: null as PrinterFailure | null,
  /** What a print waits for before it ends. */
  until: Promise.resolve()
});

export const printerState = initialState();
export const receiptPrints: Print[] = [];
/** The images asked for: their rows, before a Bluetooth or network printer receives them. */
export const receiptImages: { rows: readonly ReceiptRow[]; width: number; logo: string | null }[] =
  [];

function check(): void {
  const { failure } = printerState;
  if (failure) throw Object.assign(new Error(`Printer: ${failure}`), { code: failure });
}

async function print(one: Print): Promise<void> {
  await printerState.until;
  check();
  receiptPrints.push(one);
}

const ReceiptPrinter = {
  builtIn: () => printerState.builtIn,
  builtInDots: async () => {
    check();
    return printerState.dots;
  },
  printBuiltIn: (rows: readonly ReceiptRow[], logo: string | null) =>
    print({ to: "builtIn", rows, logo }),
  render: async (rows: readonly ReceiptRow[], width: number, logo: string | null) => {
    receiptImages.push({ rows, width, logo });
    return new Uint8Array((width / 8) * IMAGE_ROWS).fill(0xff);
  },
  bondedDevices: async () => {
    check();
    return printerState.bonded;
  },
  sendBluetooth: (address: string, data: Uint8Array) => print({ to: "bluetooth", address, data }),
  sendNetwork: (host: string, port: number, data: Uint8Array) =>
    print({ to: "network", host, port, data })
};

/** Registers the module, as `requireOptionalNativeModule` finds a native one. */
export function installReceiptPrinter(state: Partial<typeof printerState> = {}): void {
  globalThis.expo.modules.ReceiptPrinter = ReceiptPrinter;
  Object.assign(printerState, state);
}

/** Without the module again, nothing printed. */
export function resetReceiptPrinter(): void {
  delete globalThis.expo.modules.ReceiptPrinter;
  Object.assign(printerState, initialState());
  receiptPrints.length = 0;
  receiptImages.length = 0;
}

/** The texts of a receipt's rows, a pair's two joined by " | ". */
export function textsOf(rows: readonly ReceiptRow[]): string[] {
  return rows.flatMap((row) =>
    row.kind === "pair"
      ? [`${row.text} | ${row.right}`]
      : row.kind === "text" || row.kind === "logo"
        ? [row.text]
        : []
  );
}
