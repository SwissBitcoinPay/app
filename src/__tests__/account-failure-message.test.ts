import { Platform } from "react-native";

import {
  accountFailureMessage,
  accountFailureNotice,
  unlockFailureMessage
} from "@/features/account/usePasskeyAccount";
import i18n from "@/i18n";

const SYNCED =
  "No sattle.me passkey was offered on this device. Check that your passkeys are synced to this device.";
const BATTERY =
  "No sattle.me passkey was offered on this device. Check that your password manager is not restricted by the battery saver.";

afterEach(() => {
  jest.restoreAllMocks();
});

describe("accountFailureMessage", () => {
  it.each(["ios", "web"] as const)("says nothing of a battery saver on %s", (os) => {
    jest.replaceProperty(Platform, "OS", os);
    expect(accountFailureMessage("noCredential", i18n.t)).toBe(SYNCED);
    expect(unlockFailureMessage("noCredential", i18n.t)).toBe(SYNCED);
  });

  it("names the battery saver on Android, at login and when unlocking", () => {
    jest.replaceProperty(Platform, "OS", "android");
    expect(accountFailureMessage("noCredential", i18n.t)).toBe(BATTERY);
    expect(unlockFailureMessage("noCredential", i18n.t)).toBe(BATTERY);
  });

  it("keeps the other failures' messages on Android", () => {
    jest.replaceProperty(Platform, "OS", "android");
    expect(accountFailureMessage("failed", i18n.t)).toBe("Something went wrong. Try again.");
    expect(unlockFailureMessage("otherAccount", i18n.t)).toBe(
      i18n.t("navigation.lock.otherAccount")
    );
  });
});

describe("a password manager without PRF", () => {
  it.each([
    ["ios", "Your password manager is not compatible with sattle.me: use Apple's Passwords app."],
    [
      "android",
      "Your password manager is not compatible with sattle.me: use Google Password Manager or a security key."
    ],
    [
      "web",
      "Your password manager is not compatible with sattle.me: use Apple's Passwords app, Google Password Manager or a security key."
    ]
  ] as const)("names the ones to use on %s, at login and when unlocking", (os, message) => {
    jest.replaceProperty(Platform, "OS", os);
    expect(accountFailureMessage("prfUnsupported", i18n.t)).toBe(message);
    expect(unlockFailureMessage("prfUnsupported", i18n.t)).toBe(message);
    expect(accountFailureNotice("prfUnsupported", i18n.t, { passkeyName: null })).toEqual({
      title: null,
      text: message
    });
  });

  it.each([
    [
      "ios",
      "Turn on Apple's Passwords app in Settings > General > AutoFill & Passwords, then try again, saving your passkey there."
    ],
    ["android", "Try again, saving your passkey in Google Password Manager or on a security key."],
    [
      "web",
      "Try again, saving your passkey in Apple's Passwords app, Google Password Manager or on a security key."
    ]
  ] as const)(
    "tells what to do on %s once it created a passkey, then that passkey to delete",
    (os, instruction) => {
      jest.replaceProperty(Platform, "OS", os);
      expect(
        accountFailureNotice("createdUnusable", i18n.t, {
          passkeyName: "sattle.me 2026-12-16 13:20:05"
        })
      ).toEqual({
        title: "Password manager not compatible",
        text:
          `${instruction}\n` +
          "You can delete the passkey <strong>sattle.me 2026-12-16 13:20:05</strong> created just now: it is of no use."
      });
    }
  );

  it("never says a passkey is missing, nor names a battery saver, for the passkey it created", () => {
    jest.replaceProperty(Platform, "OS", "android");
    const { title, text } = accountFailureNotice("createdUnusable", i18n.t, {
      passkeyName: "sattle.me 2026-12-16 13:20:05"
    });
    expect(`${title} ${text}`).not.toMatch(/offered|battery/);
  });

  it("names the passkey as text, never as markup", () => {
    const { text } = accountFailureNotice("createdUnusable", i18n.t, {
      passkeyName: "<strong>x</strong> & <link>y</link>"
    });
    expect(text).not.toContain("<strong>x</strong>");
    expect(text).not.toContain("<link>");
  });

  it("leaves the passkey out when its name is not known", () => {
    jest.replaceProperty(Platform, "OS", "ios");
    expect(accountFailureNotice("createdUnusable", i18n.t, { passkeyName: null })).toEqual({
      title: "Password manager not compatible",
      text: "Turn on Apple's Passwords app in Settings > General > AutoFill & Passwords, then try again, saving your passkey there."
    });
  });
});
