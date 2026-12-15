import { Linking } from "react-native";

import { BTC_MAP_ADD_URL } from "@/config/promotion";
import { logFailure } from "@/lib/log/log";

/*
 * BTC Map's map in its "add a place" mode, opened outside the app: the browser, through Linking
 * (the apps). Web: btc-map.web.ts, same API.
 */

/** "blocked": the browser refused the new tab (the web only); the apps always hand it over. */
export type BtcMapOutcome = "opened" | "blocked";

/**
 * Opens BTC_MAP_ADD_URL in the browser. Handed over at once, its answer not awaited: called right
 * before the mail's link, it is opened first, and the mail app opens over it. A device without a
 * browser refuses: the failure noted, nothing to show.
 */
export function openBtcMap(): BtcMapOutcome {
  Linking.openURL(BTC_MAP_ADD_URL).catch((error: unknown) =>
    logFailure("Opening BTC Map failed", error)
  );
  return "opened";
}
