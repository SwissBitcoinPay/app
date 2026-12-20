import { MTPELERIN_URL } from "@/config/mtpelerin";

import type { MtpTransport } from "./api";
import { httpTransport } from "./http-transport";

/*
 * The transport of the app's Mt Pelerin API (api.ts): HTTPS to Mt Pelerin's production, every
 * build's (environment.ts). In Jest, jest/mtpelerin.ts: tests never reach Mt Pelerin.
 */
export function mtPelerinTransport(): MtpTransport {
  return httpTransport(MTPELERIN_URL);
}
