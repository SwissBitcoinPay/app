import { requireOptionalNativeModule } from "expo";
import * as SecureStore from "expo-secure-store";

import { logFailure } from "@/lib/log/log";
import { withSystemUi } from "@/lib/system-ui";

/*
 * Apple's merchant education for Tap to Pay on iPhone: how to take a contactless payment with the
 * iPhone, in Apple's own screens (modules/tap-to-pay-education, ProximityReaderDiscovery), which
 * Apple keeps current and fits to the merchant's region. Apple asks an app that takes payments with
 * Tap to Pay on iPhone to show it once the merchant accepted Tap to Pay's terms, and from its
 * settings.
 */

type TapToPayEducationModule = {
  /** True once Apple's content was presented; rejects when it could not be. */
  showEducation(): Promise<boolean>;
};

/**
 * The app's own native module (modules/tap-to-pay-education): the iPhone app's only, absent from
 * the Android app, the web app, Jest and a binary built before it.
 */
function nativeModule(): TapToPayEducationModule | null {
  return requireOptionalNativeModule<TapToPayEducationModule>("TapToPayEducation");
}

/** Whether this build has Apple's education to show (the iPhone app). */
export function hasTapToPayEducation(): boolean {
  return nativeModule() !== null;
}

/**
 * Storage key of "Apple's education was shown once Tap to Pay's terms were accepted", on the
 * device only. Never rename it: installed apps keep it there. "Log out" wipes it with the device's
 * other keys (device-wipe.ts): the next merchant of the device sees the education again.
 */
export const TAP_TO_PAY_EDUCATION_KEY = "tap-to-pay-education";

/** Format of the stored record. A change of format needs a new version. */
const EDUCATION_FORMAT_VERSION = 1;

/**
 * Shows Apple's "how to tap" screens over the app. True once they were presented; false where this
 * build has none (Android, the web, an older binary) or Apple's could not be shown (no content for
 * this device or region, no network: logged). Never rejects.
 */
export async function showTapToPayEducation(): Promise<boolean> {
  const education = nativeModule();
  if (!education) return false;
  try {
    return (await withSystemUi(() => education.showEducation())) === true;
  } catch (error) {
    logFailure("Showing Apple's Tap to Pay education failed", error);
    return false;
  }
}

/** One showing at a time: the reader may be ready again while Apple's screens show. */
let showingOnce: Promise<void> | null = null;

/**
 * Shows Apple's education once on this device: after Tap to Pay's terms were accepted (the
 * reader's first connection on the owner's iPhone), as Apple requires. Kept as shown only once
 * Apple's screens were presented; any record already there (even one this app cannot read, of a
 * newer app) counts as shown. Never rejects.
 */
export function showTapToPayEducationOnce(): Promise<void> {
  if (nativeModule() === null) return Promise.resolve();
  showingOnce ??= (async () => {
    try {
      if ((await SecureStore.getItemAsync(TAP_TO_PAY_EDUCATION_KEY)) !== null) return;
      if (!(await showTapToPayEducation())) return;
      await SecureStore.setItemAsync(
        TAP_TO_PAY_EDUCATION_KEY,
        JSON.stringify({ version: EDUCATION_FORMAT_VERSION, shown: true })
      );
    } catch (error) {
      logFailure("Keeping Apple's Tap to Pay education shown failed", error);
    } finally {
      showingOnce = null;
    }
  })();
  return showingOnce;
}
