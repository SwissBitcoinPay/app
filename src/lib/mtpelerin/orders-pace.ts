import { MTP_ORDERS_PACE } from "@/config/mtpelerin";
import { Pace } from "@/lib/onchain/pace";

import { isMtpError } from "./errors";
import { MtpSessionLostError } from "./session";

/**
 * The pace of every read of a page of Mt Pelerin's lists (orders, transactions), whichever screen
 * asks: one for the app, as Mt Pelerin limits the device. Its transport gives no header: how long
 * a refusal asks to wait is not known. A session lost is never tried again.
 */
export const mtpOrdersPace = new Pace(MTP_ORDERS_PACE, {
  name: "Mt Pelerin",
  refusal: (error) =>
    isMtpError(error) && (error.status === 429 || error.status === 503)
      ? { retryAfterMs: null }
      : null,
  unanswered: (error) => isMtpError(error, "offline"),
  final: (error) => error instanceof MtpSessionLostError
});
