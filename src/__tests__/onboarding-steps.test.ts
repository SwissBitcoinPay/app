import { Platform } from "react-native";

import * as tapToPayConfig from "@/config/tap-to-pay";
import {
  accountHome,
  accountRoutes,
  bankCardStep,
  bankCardStepDue,
  isOnboardingRoute,
  onboardingStep,
  setupRoutes,
  setupStep
} from "@/features/onboarding/steps";
import { signUpEnd } from "@/features/onboarding/useAccountSetup";

import type * as TerminalFake from "../../jest/stripe-terminal";

const terminal = jest.requireMock<typeof TerminalFake>("@stripe/stripe-terminal-react-native");

/*
 * The sign-up's paths (no usage step, the welcome screen chooses):
 * the merchant's, the split then the bank details with a fiat share; the card holder's, the card's
 * pairing. Then the setup screen, and a merchant's bank card step on a phone that takes bank cards.
 */

describe("onboardingStep", () => {
  it("counts the bank details in the merchant path only with a fiat share", () => {
    expect(onboardingStep("split", { usage: "merchant", bitcoinPercent: 100 })).toEqual({
      steps: { count: 1, current: 0 },
      // The path's first step: back to the welcome screen.
      backFallback: "/"
    });
    expect(onboardingStep("split", { usage: "merchant", bitcoinPercent: 99 }).steps).toEqual({
      count: 2,
      current: 0
    });
    expect(onboardingStep("bank", { usage: "merchant", bitcoinPercent: 50 })).toEqual({
      steps: { count: 2, current: 1 },
      backFallback: "/onboarding/split"
    });
  });

  it("shows the split on the bank route without a fiat share, which redirects there", () => {
    expect(onboardingStep("bank", { usage: "merchant", bitcoinPercent: 100 })).toEqual(
      onboardingStep("split", { usage: "merchant", bitcoinPercent: 100 })
    );
  });

  it("shows the card's pairing as its path's one step, back to the welcome screen", () => {
    expect(onboardingStep("card", { usage: "card", bitcoinPercent: 50 })).toEqual({
      steps: { count: 1, current: 0 },
      backFallback: "/"
    });
  });

  it("shows the setup screen on the split's dot, all in bitcoin, its back to the split", () => {
    expect(setupStep({ usage: "merchant", bitcoinPercent: 100 })).toEqual({
      steps: { count: 1, current: 0 },
      backFallback: "/onboarding/split"
    });
  });

  it("keeps the bank details' dots on the setup screen of a fiat share, whose back leads there", () => {
    expect(setupStep({ usage: "merchant", bitcoinPercent: 40 })).toEqual({
      steps: onboardingStep("bank", { usage: "merchant", bitcoinPercent: 40 }).steps,
      backFallback: "/onboarding/bank"
    });
  });

  it("keeps the card path's dots on its setup screen, whose back leads to the pairing", () => {
    expect(setupStep({ usage: "card", bitcoinPercent: 100 })).toEqual({
      steps: onboardingStep("card", { usage: "card", bitcoinPercent: 100 }).steps,
      backFallback: "/onboarding/card"
    });
    expect(setupRoutes({ usage: "card", bitcoinPercent: 100 })).toEqual([
      "/onboarding/card",
      "/onboarding/setup"
    ]);
  });

  it("puts the merchant path's steps under the setup screen of a sign-up done elsewhere", () => {
    expect(setupRoutes({ usage: "merchant", bitcoinPercent: 100 })).toEqual([
      "/onboarding/split",
      "/onboarding/setup"
    ]);
    expect(setupRoutes({ usage: "merchant", bitcoinPercent: 40 })).toEqual([
      "/onboarding/split",
      "/onboarding/bank",
      "/onboarding/setup"
    ]);
  });

  it("only knows the sign-up steps that are screens: no usage step any more", () => {
    expect(isOnboardingRoute("setup")).toBe(false);
    expect(isOnboardingRoute("bank")).toBe(true);
    expect(isOnboardingRoute("split")).toBe(true);
    expect(isOnboardingRoute("card")).toBe(true);
    expect(isOnboardingRoute("usage")).toBe(false);
    expect(isOnboardingRoute("pending")).toBe(false);
    expect(isOnboardingRoute(undefined)).toBe(false);
  });
});

describe("accountRoutes", () => {
  it("opens a merchant's account on the point of sale once its sign-up is done", () => {
    expect(accountHome({ usage: "merchant" })).toBe("/pos");
    expect(accountRoutes({ signUp: "done", usage: "merchant" })).toEqual(["/pos"]);
  });

  it('opens a card holder\'s account on "Cards" once their sign-up is done', () => {
    expect(accountHome({ usage: "card" })).toBe("/cards");
    expect(accountRoutes({ signUp: "done", usage: "card" })).toEqual(["/cards"]);
  });

  it("opens an account without a usage on the point of sale, as before the choice existed", () => {
    expect(accountHome({ usage: null })).toBe("/pos");
  });

  it("resumes an unfinished sign-up at its step", () => {
    expect(accountRoutes({ signUp: "card", usage: "card" })).toEqual(["/onboarding/card"]);
    expect(accountRoutes({ signUp: "split", usage: "merchant" })).toEqual(["/onboarding/split"]);
    expect(accountRoutes({ signUp: "bank", usage: "merchant" })).toEqual([
      "/onboarding/split",
      "/onboarding/bank"
    ]);
  });

  it("resumes a sign-up saved before any step on its path's first one, a merchant's by default", () => {
    // An account created before the usage step was taken out.
    expect(accountRoutes({ signUp: "usage", usage: null })).toEqual(["/onboarding/split"]);
    expect(accountRoutes({ signUp: "usage", usage: "merchant" })).toEqual(["/onboarding/split"]);
    expect(accountRoutes({ signUp: "usage", usage: "card" })).toEqual(["/onboarding/card"]);
  });
});

describe("the bank card step", () => {
  const { OS, Version } = Platform;
  const MERCHANT = { usage: "merchant", bankCard: null } as const;
  afterEach(() => {
    Platform.OS = OS;
    Object.defineProperty(Platform, "Version", { value: Version, configurable: true });
    Object.defineProperty(Platform, "isPad", { value: false, configurable: true });
    jest.restoreAllMocks();
  });

  function iPhone() {
    jest.spyOn(tapToPayConfig, "iosTapToPayEnabled").mockReturnValue(true);
    terminal.installStripeTerminal();
  }

  function android(version: number) {
    Platform.OS = "android";
    Object.defineProperty(Platform, "Version", { value: version, configurable: true });
    terminal.installStripeTerminal();
  }

  it("ends a merchant's sign-up on an iPhone or an Android phone that takes bank cards", () => {
    iPhone();
    expect(bankCardStepDue(MERCHANT, false)).toBe(true);
    android(33);
    expect(bankCardStepDue(MERCHANT, false)).toBe(true);
  });

  it("is not due on a phone that cannot take bank cards", () => {
    // An iPhone build without Apple's grant.
    terminal.installStripeTerminal();
    expect(bankCardStepDue(MERCHANT, false)).toBe(false);
    iPhone();
    Object.defineProperty(Platform, "isPad", { value: true, configurable: true });
    expect(bankCardStepDue(MERCHANT, false)).toBe(false);
    android(32);
    expect(bankCardStepDue(MERCHANT, false)).toBe(false);
    Platform.OS = "web";
    expect(bankCardStepDue(MERCHANT, false)).toBe(false);
  });

  it("is not due for a card holder, a v2 migration, Stripe already linked, nor without settings", () => {
    android(34);
    expect(bankCardStepDue({ ...MERCHANT, usage: "card" }, false)).toBe(false);
    expect(bankCardStepDue(MERCHANT, true)).toBe(false);
    const linked = { key: "rk_test_x", locationId: "tml_1", locationName: "Shop", country: "CH" };
    expect(bankCardStepDue({ ...MERCHANT, bankCard: { ...linked, team: false } }, false)).toBe(
      false
    );
    expect(bankCardStepDue(null, false)).toBe(false);
  });

  it("adds its dot last on the merchant path, the setup screen's included", () => {
    expect(
      onboardingStep("split", { usage: "merchant", bitcoinPercent: 100, bankCard: true })
    ).toEqual({ steps: { count: 2, current: 0 }, backFallback: "/" });
    expect(
      onboardingStep("bank", { usage: "merchant", bitcoinPercent: 40, bankCard: true }).steps
    ).toEqual({ count: 3, current: 1 });
    expect(setupStep({ usage: "merchant", bitcoinPercent: 100, bankCard: true }).steps).toEqual({
      count: 2,
      current: 0
    });
    expect(bankCardStep(100).steps).toEqual({ count: 2, current: 1 });
    expect(bankCardStep(40).steps).toEqual({ count: 3, current: 2 });
  });

  it("leaves to where the sign-up ends without it", () => {
    expect(signUpEnd({ usage: "merchant", withCards: false }, { migrated: false })).toBe("/pos");
    expect(signUpEnd({ usage: "merchant", withCards: true }, { migrated: false })).toMatchObject({
      pathname: "/cards",
      params: { add: expect.any(String) }
    });
    expect(signUpEnd({ usage: "merchant", withCards: false }, { migrated: true })).toBe(
      "/migration/done"
    );
    expect(
      signUpEnd({ usage: "card", withCards: false }, { migrated: false, recharge: "c1" })
    ).toMatchObject({
      pathname: "/cards",
      params: { added: "c1", open: "recharge" }
    });
  });
});
