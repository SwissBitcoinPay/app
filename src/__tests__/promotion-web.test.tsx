import "@/i18n";

import { fireEvent, render, screen } from "@testing-library/react-native";
import { Platform } from "react-native";

import { BTC_MAP_ADD_URL } from "@/config/promotion";
import { NotificationsProvider } from "@/features/notifications/NotificationsProvider";
import { openPromotionMail, promotionMailto } from "@/features/promotion/mail";
import { PromotionRubric } from "@/features/promotion/PromotionSettings";
import type { MerchantSettings } from "@/lib/settings/merchant";

/*
 * "Settings › Promotion" in the web app: a browser opens a tab, or a mail app, only right after a
 * tap, so BTC Map's tab and the `mailto:` link both open from the tap's handler, nothing awaited
 * before; it cannot tell whether a mail app opened, so the notification says where to send the
 * mail, but it tells a tab it refused. Jest has no DOM: the page's pieces the code uses are faked
 * on the window (the global).
 */

// The web's: the mail opens in this tab (window.location), BTC Map's page in a new one.
jest.mock("@/lib/payment-link/device", () => jest.requireActual("@/lib/payment-link/device.web"));
jest.mock("@/features/promotion/btc-map", () =>
  jest.requireActual("@/features/promotion/btc-map.web")
);

/** What happened, in its order: the tabs opened, then the pages this tab was sent to. */
const steps: string[] = [];
const assign = jest.fn((url: string) => void steps.push(`assign ${url}`));
/** The tab a browser gives, null when it refuses it. */
let tab: { opener: unknown } | null;
const openTab = jest.fn((url: string, target: string) => {
  steps.push(`open ${url} ${target}`);
  return tab;
});
const page = globalThis as unknown as Record<string, unknown>;

beforeAll(() => {
  page.location = { assign };
  page.open = openTab;
});

afterAll(() => {
  delete page.location;
  delete page.open;
});

beforeEach(() => {
  steps.length = 0;
  assign.mockClear();
  openTab.mockClear();
  tab = { opener: page };
  jest.replaceProperty(Platform, "OS", "web");
});

afterEach(() => jest.restoreAllMocks());

/** What the form starts from: the business's name and its verified domain. */
const SETTINGS = {
  businessName: "Café du Lac",
  domain: { name: "cafe-du-lac.ch", provenAt: null }
} as unknown as MerchantSettings;

const renderRubric = () =>
  render(
    <NotificationsProvider>
      <PromotionRubric settings={SETTINGS} />
    </NotificationsProvider>
  );

describe("The promotion mail in a browser", () => {
  it("opens from the call itself, nothing awaited before", async () => {
    const mail = { subject: "[Promotion] Café du Lac", body: "Hello,\n\nI represent" };
    const opening = openPromotionMail(mail);
    // Before any await: still within the tap's handler.
    expect(assign).toHaveBeenCalledWith(promotionMailto(mail.subject, mail.body));
    await expect(opening).resolves.toBe("opened");
  });

  it("opens BTC Map's tab, then the mail, from the tap itself, then says where to send it", async () => {
    await renderRubric();
    const opened = tab;
    const pressed = fireEvent.press(screen.getByTestId("promotion-prepare"));
    // Synchronously, within the press: the tab first.
    expect(steps).toHaveLength(2);
    expect(steps[0]).toBe(`open ${BTC_MAP_ADD_URL} _blank`);
    expect(steps[1]).toMatch(
      /^assign mailto:hello@sattle\.me\?subject=%5BPromotion%5D%20Caf%C3%A9%20du%20Lac&body=Hello%2C%0D%0A/
    );
    // Without "noopener", to tell a refused tab: its opener cut at once.
    expect(openTab).toHaveBeenCalledWith(BTC_MAP_ADD_URL, "_blank");
    expect(opened?.opener).toBeNull();
    await pressed;
    expect(screen.getByText("Email ready")).toBeTruthy();
    expect(
      screen.getByText(
        "Send it to hello@sattle.me from your business's email address, then put your business on BTC Map"
      )
    ).toBeTruthy();
  });

  it("says where to send the mail alone when BTC Map is not ticked", async () => {
    await renderRubric();
    await fireEvent.press(screen.getByTestId("promotion-choice-btc-map"));
    await fireEvent.press(screen.getByTestId("promotion-prepare"));
    expect(openTab).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText("Send it to hello@sattle.me from your business's email address to finish")
    ).toBeTruthy();
  });
});

describe("BTC Map in a browser", () => {
  it("opens its page in a new tab alone when sattle.me is not ticked", async () => {
    await renderRubric();
    await fireEvent.press(screen.getByTestId("promotion-choice-sattle"));
    await fireEvent.press(screen.getByTestId("promotion-prepare"));
    expect(openTab).toHaveBeenCalledWith(BTC_MAP_ADD_URL, "_blank");
    expect(assign).not.toHaveBeenCalled();
    expect(screen.queryByTestId("notification")).toBeNull();
  });

  it("says when the browser refused its tab, and opens it from the notification's own tap", async () => {
    tab = null;
    await renderRubric();
    await fireEvent.press(screen.getByTestId("promotion-prepare"));
    // The mail opened all the same.
    expect(assign).toHaveBeenCalledTimes(1);
    expect(screen.getByText("BTC Map didn't open")).toBeTruthy();
    expect(screen.getByText("Your browser blocked the new tab")).toBeTruthy();
    expect(screen.queryByText("Email ready")).toBeNull();

    tab = { opener: page };
    await fireEvent.press(screen.getByText("Open"));
    expect(openTab).toHaveBeenCalledTimes(2);
    expect(openTab).toHaveBeenLastCalledWith(BTC_MAP_ADD_URL, "_blank");
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it("says so too when it is opened alone", async () => {
    tab = null;
    await renderRubric();
    await fireEvent.press(screen.getByTestId("promotion-choice-sattle"));
    await fireEvent.press(screen.getByTestId("promotion-prepare"));
    expect(screen.getByText("BTC Map didn't open")).toBeTruthy();
  });
});
