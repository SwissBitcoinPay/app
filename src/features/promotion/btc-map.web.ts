import { BTC_MAP_ADD_URL } from "@/config/promotion";

import type { BtcMapOutcome } from "./btc-map";

export type { BtcMapOutcome } from "./btc-map";

/**
 * Same API as btc-map.ts: in a new tab, within a tap's handler (a browser opens a tab only right
 * after a user gesture, one per gesture). Opened without "noopener", for which `window.open` gives
 * null whether it opened or not: a refused tab ("blocked") is told from its null, and the tab
 * loses its opener at once, so that BTC Map's page cannot reach the web app's. Its referrer is
 * what the browser's default policy sends a page of another site: the web app's origin only.
 */
export function openBtcMap(): BtcMapOutcome {
  const tab = window.open(BTC_MAP_ADD_URL, "_blank");
  if (tab === null) return "blocked";
  tab.opener = null;
  return "opened";
}
