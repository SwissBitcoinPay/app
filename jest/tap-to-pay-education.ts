/**
 * Fake of the app's TapToPayEducation module for Jest (modules/tap-to-pay-education, the iPhone
 * app): how many times Apple's education was shown (`educationShown`). Each showing is presented at
 * once unless a test answers otherwise (`answerEducation`: no content from Apple, no answer).
 * Absent from Jest unless a test registers it (`installTapToPayEducation`), as from the Android and
 * web apps.
 */

/** How the next showings answer; by default, presented. */
let answer: () => Promise<boolean> = async () => true;
let shown = 0;

export const TapToPayEducation = {
  showEducation: (): Promise<boolean> => {
    shown++;
    return answer();
  }
};

/** How many times the education was asked since the test started. */
export function educationShown(): number {
  return shown;
}

/** How the showings answer from now on, until the test ends. */
export function answerEducation(next: () => Promise<boolean>): void {
  answer = next;
}

export function resetTapToPayEducation(): void {
  shown = 0;
  answer = async () => true;
}

/** Registers the module, as `requireOptionalNativeModule` finds a native one. */
export function installTapToPayEducation(): void {
  globalThis.expo.modules.TapToPayEducation = TapToPayEducation;
}

/** Unregisters the module: the Android and web apps have none. */
export function uninstallTapToPayEducation(): void {
  delete globalThis.expo.modules.TapToPayEducation;
}
