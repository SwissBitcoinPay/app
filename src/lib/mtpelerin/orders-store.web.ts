import { ORDERS_STORE_MAX_WEB } from "@/config/mtpelerin";

/**
 * Same API as orders-store.ts, in the browser's `localStorage`: one entry, gone with the site data
 * ("Log out" clears it all, device-wipe.web.ts). IRREVERSIBLE: never rename it.
 */
export const MTP_ORDERS_DIR_NAME = "mtpelerin-orders";

/** The most orders kept, the newest: the whole site shares about 5 MB. */
export const MTP_ORDERS_MAX = ORDERS_STORE_MAX_WEB;

export async function readMtpOrders(): Promise<string | null> {
  return localStorage.getItem(MTP_ORDERS_DIR_NAME);
}

export function writeMtpOrders(record: string | null): void {
  if (record === null) localStorage.removeItem(MTP_ORDERS_DIR_NAME);
  else localStorage.setItem(MTP_ORDERS_DIR_NAME, record);
}
