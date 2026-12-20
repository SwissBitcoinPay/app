import "@/i18n";

import { hexToBytes } from "@noble/hashes/utils.js";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { Dimensions, StyleSheet } from "react-native";

import AppLayout from "@/app/(app)/_layout";
import CardsLayout from "@/app/(app)/cards/_layout";
import CardsRoute from "@/app/(app)/cards/index";
import AmountScreen from "@/app/(app)/pos/index";
import SettingsLayout from "@/app/(app)/settings/_layout";
import SettingsIndex from "@/app/(app)/settings/index";
import LaunchScreen from "@/app/index";
import { DEFAULT_CARD_RELAY_HOST } from "@/config/card";
import {
  closeAccount,
  getAccountBackupKey,
  getAccountSettings,
  getAccountWalletId
} from "@/features/account/session";
import { resetCardPayments } from "@/features/card/payments";
import {
  recordCardState,
  resetCardStates,
  withCardAccess,
  withCardAccessOf
} from "@/features/card/states";
import { resetAccountProfile } from "@/features/profiles/account-profile";
import { resetProfileCards } from "@/features/profiles/card-summary";
import { resetChannelSyncs } from "@/features/card/sync";
import { lockTerminal } from "@/features/navigation/lock";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { cardOrderEvent, cardOrderFilter, cardOrderOf } from "@/lib/card/card-order";
import { forgetDeviceKey } from "@/lib/card/device-key";
import { cardIdOf } from "@/lib/card/keys";
import { publishToRelays, queryRelays } from "@/lib/nostr/pool";
import { saveProfileCards } from "@/lib/profiles/card-summary-store";
import {
  addSlot,
  loadDeviceProfiles,
  noteSlotProfile,
  resetDeviceProfiles
} from "@/lib/profiles/registry";
import { setActiveSlot } from "@/lib/profiles/slots";
import { cardRelays, currentRelays } from "@/lib/relays/current";
import { saveMembership } from "@/lib/team/membership-store";
import type { SavedTerminalProfile } from "@/lib/terminal/model";
import { saveTerminalProfile } from "@/lib/terminal/profile";
import { gutter } from "@/theme";

import { OTHER_TEST_MNEMONIC, TEST_WALLET_ID, openTestAccount, testSeed } from "../../jest/account";
import { addRelay } from "../../jest/card-relay";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as NfcFake from "../../jest/nfc-manager";
import type * as RelaysFake from "../../jest/nostr-relays";
import { PasskeyError } from "@/lib/breez/errors";
import { signInWithPasskey } from "@/lib/breez/passkey";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories are synchronous
jest.mock("react-native-nfc-manager", () => require("../../jest/nfc-manager"));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    expoConfig: {
      extra: { breezNetwork: "mainnet", eas: { projectId: "00000000-0000-4000-8000-000000000000" } }
    }
  }
}));
jest.mock("../lib/breez/passkey", () => ({
  createPasskeyWallet: jest.fn(),
  preparePasskeys: jest.fn(async () => undefined),
  passkeysReady: jest.fn(() => true),
  signInWithPasskey: jest.fn()
}));
const mockDesktop = jest.fn(() => false);
jest.mock("@/components/layout/useIsDesktop", () => ({
  ...jest.requireActual("@/components/layout/useIsDesktop"),
  useIsDesktop: () => mockDesktop()
}));

const nfc = jest.requireMock<typeof NfcFake>("react-native-nfc-manager");
const nostr = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const signIn = jest.mocked(signInWithPasskey);

const routes = {
  index: LaunchScreen,
  "(app)/pos/index": AmountScreen,
  "(app)/_layout": AppLayout,
  "(app)/cards/_layout": CardsLayout,
  "(app)/cards/index": CardsRoute,
  "(app)/settings/_layout": SettingsLayout,
  "(app)/settings/index": SettingsIndex
};
/** The cards' screens read the relays and the cards' wallets: more than findBy's default second. */
const SLOW = { timeout: 8000 };

const PHONE_WINDOW = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };

/** The owner's device, unlocked, prepared as a card holder's: a card holder's sign-up done. */
async function ownerDevice() {
  await openTestAccount({ usage: "card", signUp: "done" });
  const profile: SavedTerminalProfile = {
    version: 4,
    walletId: TEST_WALLET_ID,
    backupKey: getAccountBackupKey()!,
    businessName: getAccountSettings()?.businessName ?? "",
    currency: "CHF"
  };
  await saveTerminalProfile(profile);
  resetTerminalProfileCache();
}

/** A card in service named `name`, as its pairing records it; resolves with its id. */
async function activeCard(uid: string, name: string): Promise<string> {
  return withCardAccess(async (access) => {
    const cardId = cardIdOf(access.root, hexToBytes(uid));
    await recordCardState(access, {
      cardId,
      uid,
      keyVersion: 1,
      status: "active",
      relayHost: DEFAULT_CARD_RELAY_HOST,
      lastCounter: 0,
      depositedThrough: 0,
      maxPaymentSats: 20_000n,
      maxDaySats: 50_000n,
      maxPaymentsPerHour: 5,
      suspended: false,
      name,
      look: null,
      issuer: null,
      settingsAt: Date.now(),
      walletGeneration: 1
    });
    return cardId;
  });
}

/** The order a majority of the relays hold, as another device reads it. */
async function orderOnRelays() {
  return withCardAccess(async ({ keys }) =>
    cardOrderOf(
      keys,
      await queryRelays(cardOrderFilter(keys), {
        relays: currentRelays(),
        channel: "account",
        timeoutMs: 1_000
      })
    )
  );
}

/** The account's cards' ids in the order the profiles' list shows them (opened: openList). */
function lines(): string[] {
  return screen
    .getAllByTestId(/^profiles-line-0-/)
    .map((line) => (line.props.testID as string).replace("profiles-line-0-", ""))
    .filter((id) => /^[0-9a-f]{32}$/.test(id));
}

/**
 * Opens the profiles' list: from the side bar's block on a desktop; on a phone, from "Switch
 * profile" of "Settings" (the business's dock, a card's header).
 */
async function openProfiles() {
  if (mockDesktop()) {
    await fireEvent.press(await screen.findByTestId("business-card-profiles", {}, SLOW));
    return;
  }
  if (!screen.queryByTestId("shown-profile-change")) {
    await fireEvent.press(await screen.findByLabelText("Settings", {}, SLOW));
  }
  await fireEvent.press(await screen.findByTestId("shown-profile-change", {}, SLOW));
}

/** The profiles' list, opened (openProfiles). */
async function openList() {
  await openProfiles();
  await screen.findByTestId("profiles-panel", {}, SLOW);
}

/** The list closed again (its scrim). */
async function closeList() {
  await fireEvent.press(screen.getByTestId("profiles-scrim"));
  await waitFor(() => expect(screen.queryByTestId("profiles-panel")).toBeNull(), SLOW);
}

async function open() {
  await renderRouter(routes, { initialUrl: "/cards" });
  await screen.findByTestId("cards-screen", {}, SLOW);
}

/** Three cards of the account, "A", "B" and "C". */
async function threeCards() {
  byName = {
    A: await activeCard("04000000000001", "A"),
    B: await activeCard("04000000000002", "B"),
    C: await activeCard("04000000000003", "C")
  };
  byId = Object.values(byName).sort();
}

/** The account's cards (threeCards). */
let byName: Record<"A" | "B" | "C", string>;
/** The cards' ids as "Cards" shows them without an order: by id. */
let byId: string[];

jest.setTimeout(30_000);

beforeEach(async () => {
  closeAccount();
  process.env.EXPO_PUBLIC_BREEZ_API_KEY = "test-api-key";
  signIn.mockReset().mockResolvedValue({ seed: testSeed(), credentialId: null, userHandle: null });
  nostr.resetRelays();
  fileSystem.resetFileSystem();
  nfc.resetNfcManager();
  resetCardStates();
  resetChannelSyncs();
  resetCardPayments();
  forgetDeviceKey();
  mockDesktop.mockReturnValue(false);
  addRelay(DEFAULT_CARD_RELAY_HOST);
  await ownerDevice();
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(async () => {
  resetCardPayments();
  await lockTerminal();
  await act(async () => Dimensions.set(PHONE_WINDOW));
  jest.restoreAllMocks();
});

describe('"Organise" of the profiles\' list, on a phone', () => {
  it("is offered from two cards only", async () => {
    await activeCard("04000000000009", "Only");
    await open();
    await openList();
    await waitFor(() => expect(lines()).toHaveLength(1), SLOW);
    expect(screen.queryByTestId("profiles-organize")).toBeNull();
  });

  it("orders the cards in its panel, a screen reader's actions included, then saves them for every device", async () => {
    await threeCards();
    await open();
    // Each card a profile of its own: the page shows one, the list all of them.
    expect(screen.queryByTestId("cards-organize")).toBeNull();
    await openList();
    await waitFor(() => expect(lines()).toEqual(byId), SLOW);
    const organize = screen.getByTestId("profiles-organize");
    expect(within(organize).getByText("Organise")).toBeTruthy();
    // The account open: no passkey to ask, no padlock.
    expect(organize).toHaveAccessibleName("Organise");
    expect(within(organize).queryByTestId("profiles-organize-lock")).toBeNull();
    await fireEvent.press(organize);
    // The list closes, "Card order" opens over the page.
    const panel = within(await screen.findByTestId("card-order-sheet", {}, SLOW));
    expect(panel.getByText("Card order")).toBeTruthy();

    // The first row: "Move down" only; the last: "Move up" only.
    const [first, , last] = byId;
    const firstRow = panel.getByTestId(`card-order-row-${first}`);
    expect(firstRow.props.accessibilityActions).toEqual([{ name: "moveDown", label: "Move down" }]);
    expect(panel.getByTestId(`card-order-row-${last}`).props.accessibilityActions).toEqual([
      { name: "moveUp", label: "Move up" }
    ]);
    // The last card up twice: first.
    await fireEvent(panel.getByTestId(`card-order-row-${last}`), "accessibilityAction", {
      nativeEvent: { actionName: "moveUp" }
    });
    await fireEvent(panel.getByTestId(`card-order-row-${last}`), "accessibilityAction", {
      nativeEvent: { actionName: "moveUp" }
    });
    const label = (id: string) =>
      panel.getByTestId(`card-order-row-${id}`).props.accessibilityLabel as string;
    const nameOf = (id: string) => Object.entries(byName).find(([, value]) => value === id)![0];
    expect(label(last!)).toBe(`${nameOf(last!)}, 1 of 3`);
    expect(label(first!)).toBe(`${nameOf(first!)}, 2 of 3`);

    await fireEvent.press(panel.getByTestId("card-order-save"));
    expect(await screen.findByText("Card order saved", {}, SLOW)).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("card-order-sheet")).toBeNull(), SLOW);
    const ordered = [last!, first!, byId[1]!];
    expect((await orderOnRelays()).order?.cards).toEqual(
      ordered.map((cardId) => ({ cardId, walletGeneration: 1 }))
    );
    // The list in that order.
    await openList();
    await waitFor(() => expect(lines()).toEqual(ordered), SLOW);
  });

  it("moves a row dragged by its handle, the others making room", async () => {
    await threeCards();
    await open();
    await openList();
    await fireEvent.press(await screen.findByTestId("profiles-organize", {}, SLOW));
    const panel = within(await screen.findByTestId("card-order-sheet", {}, SLOW));
    const [first, second, third] = byId;
    const grip = panel.getByTestId(`card-order-grip-${first}`);
    // The list takes the panel's padding, its rows take it back: a row taken (wider, its shadow
    // around it) is never clipped by the scroll (Android).
    const inset = StyleSheet.flatten(panel.getByTestId("card-order-bleed").props.style);
    expect(inset.marginHorizontal).toBe(-gutter);
    const content = StyleSheet.flatten(
      panel.getByTestId("card-order-list-scroll").props.contentContainerStyle
    );
    expect(content.paddingHorizontal).toBe(gutter);
    // Taken, then down past the next row's middle (60 pt each), then let go.
    await fireEvent(grip, "responderGrant", { nativeEvent: { pageY: 300 } });
    // Taken, its shadow is the layer under it, faded in by the track (sortable-track.test.tsx):
    // never the row's own, which would show at once.
    const layer = panel.getByTestId(`card-order-row-shadow-${first}`);
    expect(StyleSheet.flatten(layer.props.style).boxShadow).toBeTruthy();
    expect(StyleSheet.flatten(layer.parent?.props.style).boxShadow).toBeUndefined();
    expect(StyleSheet.flatten(layer.parent?.props.style).marginHorizontal).toBe(-8);
    await fireEvent(grip, "responderMove", { nativeEvent: { pageY: 340 } });
    await fireEvent(grip, "responderRelease", { nativeEvent: { pageY: 340 } });
    const label = (id: string) =>
      panel.getByTestId(`card-order-row-${id}`).props.accessibilityLabel as string;
    await waitFor(() => expect(label(first!)).toMatch(/, 2 of 3$/));
    expect(label(second!)).toMatch(/, 1 of 3$/);
    expect(label(third!)).toMatch(/, 3 of 3$/);
    // Nothing saved yet.
    expect((await orderOnRelays()).order).toBeNull();
  });

  it("closes without writing when nothing changed", async () => {
    await threeCards();
    await open();
    await openList();
    await fireEvent.press(await screen.findByTestId("profiles-organize", {}, SLOW));
    const panel = within(await screen.findByTestId("card-order-sheet", {}, SLOW));
    await fireEvent.press(panel.getByTestId("card-order-save"));
    await waitFor(() => expect(screen.queryByTestId("card-order-sheet")).toBeNull(), SLOW);
    expect((await orderOnRelays()).order).toBeNull();
    expect(screen.queryByText("Card order saved")).toBeNull();
  });

  it("stays open, the order kept, when the relays did not take it", async () => {
    await threeCards();
    await open();
    await openList();
    await fireEvent.press(await screen.findByTestId("profiles-organize", {}, SLOW));
    const panel = within(await screen.findByTestId("card-order-sheet", {}, SLOW));
    const last = byId[2]!;
    await fireEvent(panel.getByTestId(`card-order-row-${last}`), "accessibilityAction", {
      nativeEvent: { actionName: "moveUp" }
    });
    for (const relay of currentRelays()) nostr.readOnly.add(relay);
    await fireEvent.press(panel.getByTestId("card-order-save"));
    expect(await screen.findByText("Order not saved", {}, SLOW)).toBeTruthy();
    expect(
      screen.getByText(
        "Your account's relays did not answer: check your connection, then try again"
      )
    ).toBeTruthy();
    expect(screen.getByTestId("card-order-sheet")).toBeTruthy();
    expect(panel.getByTestId(`card-order-row-${last}`).props.accessibilityLabel).toMatch(
      /, 2 of 3$/
    );
    expect((await orderOnRelays()).order).toBeNull();
  });

  it("shows the cards in the order another device saved", async () => {
    await threeCards();
    const ordered = [byName.C, byName.A, byName.B];
    await withCardAccess(async ({ keys }) => {
      await publishToRelays(
        cardOrderEvent(keys, {
          cards: ordered.map((cardId) => ({ cardId, walletGeneration: 1 })),
          updatedAt: Math.floor(Date.now() / 1000)
        }),
        {
          relays: currentRelays(),
          channel: "account",
          timeoutMs: 1_000,
          authKey: keys.nostr.secretKey
        }
      );
    });
    // This device knows nothing of it yet.
    resetCardStates();
    await open();
    await openList();
    await waitFor(() => expect(lines()).toEqual(ordered), SLOW);
    // The page opens on the first of them (back from "Settings", which opened the list).
    await closeList();
    await fireEvent.press(screen.getByTestId("header-cards"));
    expect(await screen.findByTestId(`card-slot-${byName.C}`, {}, SLOW)).toBeTruthy();
  });
});

describe('"Organise" of the profiles\' list, on a desktop', () => {
  beforeEach(async () => {
    mockDesktop.mockReturnValue(true);
    await act(async () =>
      Dimensions.set({
        window: { ...PHONE_WINDOW.window, width: 1440, height: 900 },
        screen: { ...PHONE_WINDOW.screen, width: 1440, height: 900 }
      })
    );
  });

  it("opens the same panel from the tile beside the side bar, no row of cards to order", async () => {
    await threeCards();
    await open();
    expect(screen.queryByTestId("cards-organize-header")).toBeNull();
    expect(screen.queryByTestId("cards-add-header")).toBeNull();
    await openList();
    await waitFor(() => expect(lines()).toEqual(byId), SLOW);
    await fireEvent.press(screen.getByTestId("profiles-organize"));
    const panel = within(await screen.findByTestId("card-order-sheet", {}, SLOW));
    const [first, second, third] = byId;
    await fireEvent(panel.getByTestId(`card-order-row-${first}`), "accessibilityAction", {
      nativeEvent: { actionName: "moveDown" }
    });
    await fireEvent.press(panel.getByTestId("card-order-save"));
    expect(await screen.findByText("Card order saved", {}, SLOW)).toBeTruthy();
    expect((await orderOnRelays()).order?.cards.map(({ cardId }) => cardId)).toEqual([
      second,
      first,
      third
    ]);
  });
});

describe('"Organise" while the account is not open', () => {
  /** The order the relays hold, read with the account's passkey (the account stays closed). */
  async function savedOrder() {
    return withCardAccessOf(testSeed(), TEST_WALLET_ID, async ({ keys }) =>
      cardOrderOf(
        keys,
        await queryRelays(cardOrderFilter(keys), {
          relays: cardRelays(),
          channel: "account",
          timeoutMs: 1_000
        })
      )
    );
  }

  /** The device works for a business too, its employee's profile shown (slot 1). */
  async function employeeProfileShown() {
    await saveProfileCards({
      version: 1,
      account: TEST_WALLET_ID,
      cards: byId.map((cardId) => ({
        cardId,
        name: Object.entries(byName).find(([, id]) => id === cardId)![0],
        uid: "04000000000001",
        look: null,
        issuer: null,
        status: "active",
        suspended: false
      }))
    });
    closeAccount();
    resetDeviceProfiles();
    await loadDeviceProfiles();
    await addSlot("member");
    setActiveSlot(1);
    const team = "b".repeat(64);
    await saveTerminalProfile({
      version: 3,
      team,
      memberName: "Sam",
      lightningAddress: "sattleme0teamaddr@breez.tips",
      businessName: "Café du Port",
      currency: "EUR"
    });
    await saveMembership({
      version: 1,
      team,
      secret: "c".repeat(64),
      name: "Sam",
      deviceId: "d".repeat(32),
      joinedAt: 1_790_000_000,
      holder: "e".repeat(32)
    });
    await noteSlotProfile(1, "member");
    resetTerminalProfileCache();
    resetAccountProfile();
    resetProfileCards();
    resetCardStates();
    await renderRouter(routes, { initialUrl: "/pos" });
  }

  it("shows a padlock in till mode: the passkey opens the account first, then the panel", async () => {
    await threeCards();
    await lockTerminal();
    // The passkey a card holder's launch asks, dismissed: the app stays in till mode.
    signIn.mockClear().mockRejectedValueOnce(new PasskeyError("cancelled", "Dismissed"));
    // The card's page, locked.
    await renderRouter(routes, { initialUrl: "/cards" });
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1), SLOW);
    await openList();
    const organize = await screen.findByTestId("profiles-organize", {}, SLOW);
    expect(within(organize).getByTestId("profiles-organize-lock")).toBeTruthy();
    expect(organize).toHaveAccessibleName("Organise, locked: unlock with your passkey");
    await fireEvent.press(organize);
    await screen.findByTestId("card-order-sheet", {}, SLOW);
    expect(signIn).toHaveBeenCalledTimes(2);
    expect(getAccountWalletId()).toBe(TEST_WALLET_ID);
  });

  it("from an employee's profile, orders the account's cards with its passkey, the account closed", async () => {
    await threeCards();
    await employeeProfileShown();
    signIn.mockClear();
    await openList();
    const organize = await screen.findByTestId("profiles-organize", {}, SLOW);
    expect(within(organize).getByTestId("profiles-organize-lock")).toBeTruthy();
    expect(organize).toHaveAccessibleName("Organise, locked: unlock with your passkey");
    await fireEvent.press(organize);
    const panel = within(await screen.findByTestId("card-order-sheet", {}, SLOW));
    expect(signIn).toHaveBeenCalledTimes(1);
    const [first, second, third] = byId;
    await fireEvent(panel.getByTestId(`card-order-row-${first}`), "accessibilityAction", {
      nativeEvent: { actionName: "moveDown" }
    });
    await fireEvent.press(panel.getByTestId("card-order-save"));
    expect(await screen.findByText("Card order saved", {}, SLOW)).toBeTruthy();
    expect((await savedOrder()).order?.cards.map(({ cardId }) => cardId)).toEqual([
      second,
      first,
      third
    ]);
    // Neither the account nor its wallet opened: the employee's point of sale goes on.
    expect(getAccountWalletId()).toBeNull();
  });

  it("from an employee's profile, opens nothing with another account's passkey", async () => {
    await threeCards();
    await employeeProfileShown();
    signIn.mockReset().mockResolvedValue({
      seed: testSeed(OTHER_TEST_MNEMONIC),
      credentialId: null,
      userHandle: null
    });
    await openList();
    await fireEvent.press(await screen.findByTestId("profiles-organize", {}, SLOW));
    expect(await screen.findByText("Couldn't unlock", {}, SLOW)).toBeTruthy();
    expect(screen.getByText("This passkey opens another account than this device's")).toBeTruthy();
    expect(screen.queryByTestId("card-order-sheet")).toBeNull();
  });
});
