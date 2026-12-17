// Apple's merchant education for Tap to Pay on iPhone (src/lib/tap-to-pay/education.ts): Apple's
// own screens, through the iPhone app's module (modules/tap-to-pay-education), which the Android
// and web apps do not have.
import type * as EducationModule from "@/lib/tap-to-pay/education";
import type * as LogModule from "@/lib/log/log";

import type * as SecureStoreFake from "../../jest/expo-secure-store";
import * as fake from "../../jest/tap-to-pay-education";

/** The modules loaded afresh: the native module is looked up when the wrapper loads. */
function load() {
  let loaded!: {
    education: typeof EducationModule;
    log: typeof LogModule;
    secureStore: typeof SecureStoreFake;
  };
  jest.isolateModules(() => {
    /* eslint-disable @typescript-eslint/no-require-imports -- fresh module graph per test */
    loaded = {
      education: require("@/lib/tap-to-pay/education") as typeof EducationModule,
      log: require("@/lib/log/log") as typeof LogModule,
      // The secure store's fake of this module graph, which the education's flag is kept in.
      secureStore: require("expo-secure-store") as typeof SecureStoreFake
    };
    /* eslint-enable @typescript-eslint/no-require-imports */
  });
  return loaded;
}

afterEach(() => {
  fake.uninstallTapToPayEducation();
  fake.resetTapToPayEducation();
});

describe("Apple's Tap to Pay education", () => {
  it("shows Apple's screens in the iPhone app", async () => {
    fake.installTapToPayEducation();
    const { education } = load();

    expect(education.hasTapToPayEducation()).toBe(true);
    await expect(education.showTapToPayEducation()).resolves.toBe(true);
    expect(fake.educationShown()).toBe(1);
  });

  it("has nothing to show without the module: Android, the web, an older binary", async () => {
    const { education } = load();

    expect(education.hasTapToPayEducation()).toBe(false);
    await expect(education.showTapToPayEducation()).resolves.toBe(false);
    expect(fake.educationShown()).toBe(0);
  });

  it("never rejects: Apple's refusal is logged with the code's own text", async () => {
    fake.installTapToPayEducation();
    fake.answerEducation(() => Promise.reject(new Error("No content for this region")));
    const { education, log } = load();
    // logFailure's development warning.
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await expect(education.showTapToPayEducation()).resolves.toBe(false);
    } finally {
      warn.mockRestore();
    }

    const { entries } = log.readLog();
    expect(entries.map((entry) => entry.event)).toContain(
      "Showing Apple's Tap to Pay education failed"
    );
  });

  it("answers false when the module says nothing was presented", async () => {
    fake.installTapToPayEducation();
    fake.answerEducation(async () => false);
    const { education } = load();

    await expect(education.showTapToPayEducation()).resolves.toBe(false);
    expect(fake.educationShown()).toBe(1);
  });

  it("is shown once on the device after Tap to Pay's terms, kept only once presented", async () => {
    fake.installTapToPayEducation();
    fake.answerEducation(async () => false);
    const { education, secureStore } = load();

    // Nothing presented: asked again the next time.
    await education.showTapToPayEducationOnce();
    expect(secureStore.items.has(education.TAP_TO_PAY_EDUCATION_KEY)).toBe(false);
    fake.answerEducation(async () => true);
    await Promise.all([
      education.showTapToPayEducationOnce(),
      education.showTapToPayEducationOnce()
    ]);
    await education.showTapToPayEducationOnce();
    expect(fake.educationShown()).toBe(2);
    expect(secureStore.items.has(education.TAP_TO_PAY_EDUCATION_KEY)).toBe(true);
  });

  it("is never asked for without the module", async () => {
    const { education } = load();
    await education.showTapToPayEducationOnce();
    expect(fake.educationShown()).toBe(0);
  });
});
