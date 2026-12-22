import { Directory, File, Paths } from "expo-file-system";

/**
 * Where this device keeps the settled orders of the last Mt Pelerin profile read
 * (orders-store-format.ts): one JSON file in the documents directory, as the followed sales
 * (src/lib/terminal/followed-sales-store.ts). Same API on the web: orders-store.web.ts.
 * IRREVERSIBLE: never rename the directory nor the file. Installed apps keep their orders there
 * (device-wipe.ts removes the directory).
 */
export const MTP_ORDERS_DIR_NAME = "mtpelerin-orders";
const FILE_NAME = "orders.json";

/** The most orders kept: no limit here. */
export const MTP_ORDERS_MAX = Infinity;

/** The stored record, null when none. Rejects when it cannot be read. */
export async function readMtpOrders(): Promise<string | null> {
  const file = new File(new Directory(Paths.document, MTP_ORDERS_DIR_NAME), FILE_NAME);
  return file.exists ? await file.text() : null;
}

/** Stores the record (`null`: removed), done when it returns. Throws when it cannot. */
export function writeMtpOrders(record: string | null): void {
  const directory = new Directory(Paths.document, MTP_ORDERS_DIR_NAME);
  const file = new File(directory, FILE_NAME);
  if (record === null) {
    if (file.exists) file.delete();
    return;
  }
  directory.create({ intermediates: true, idempotent: true });
  // Written next to the target, then moved over it: never a truncated file.
  const draft = new File(directory, `${FILE_NAME}.tmp`);
  draft.writeSync(record);
  draft.moveSync(file, { overwrite: true });
}
