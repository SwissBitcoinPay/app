import "@/i18n";

import { hexToBytes } from "@noble/hashes/utils.js";
import { act, renderHook, waitFor } from "@testing-library/react-native";

import {
  DEFAULT_CARD_DAY_SATS,
  DEFAULT_CARD_PAYMENTS_PER_HOUR,
  DEFAULT_CARD_PAYMENT_SATS,
  DEFAULT_CARD_RELAY_HOST
} from "@/config/card";
import { closeAccount } from "@/features/account/session";
import {
  knownCardsConclusive,
  knownCardsWallet,
  recordCardState,
  refreshCardStates,
  resetCardStates,
  withCardAccess
} from "@/features/card/states";

import {
  HINT_BUBBLE_MS,
  hintEligibility,
  useHintBubbleShown,
  markProfilesHintDone,
  resetProfilesHint,
  useProfilesHint,
  useProfilesHintState
} from "@/features/profiles/hint";
import { parseStoredHint, PROFILES_HINT_KEY, serializeHint } from "@/features/profiles/hint-format";
import {
  profileCardsNow,
  resetProfileCards,
  useCardSummaryKeeper
} from "@/features/profiles/card-summary";
import type { ProfileLineView, ProfileList } from "@/features/profiles/lines";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { CARD_STATES_KEY } from "@/lib/card/card-store";
import { cardIdOf } from "@/lib/card/keys";
import { PROFILE_CARDS_KEY, type CardSummary } from "@/lib/profiles/card-summary";
import { cardRelays } from "@/lib/relays/current";
import { saveProfileCards } from "@/lib/profiles/card-summary-store";
import { clearLog, readLog } from "@/lib/log/log";
import { saveTerminalProfile } from "@/lib/terminal/profile";

import { openMerchantAccount, testBackupKey } from "../../jest/account";
import type * as SecureStoreFake from "../../jest/expo-secure-store";
import type * as RelaysFake from "../../jest/nostr-relays";

const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

const WALLET = "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";
const CARD = "1".repeat(32);
const OTHER = "2".repeat(32);

function summaryOf(cardId: string): CardSummary {
  return {
    cardId,
    name: "",
    uid: "04a39493cc8680",
    look: null,
    issuer: null,
    status: "active",
    suspended: false
  };
}

/** The state stored on the device, null when none. */
const stored = () => parseStoredHint(secureStore.items.get(PROFILES_HINT_KEY) ?? null);

/** The saves of the hint, chained after its read (hint.ts). */
async function settle() {
  await act(async () => {
    for (let round = 0; round < 5; round += 1) await Promise.resolve();
  });
}

describe("the hint's record", () => {
  it("keeps its state in a format of its own", () => {
    expect(PROFILES_HINT_KEY).toBe("profiles-hint");
    expect(serializeHint("shown")).toBe('{"version":1,"state":"shown"}');
    expect(parseStoredHint(serializeHint("shown"))).toBe("shown");
    expect(parseStoredHint(serializeHint("done"))).toBe("done");
    expect(parseStoredHint(null)).toBeNull();
  });

  it("reads anything else as foreign: another version's, damaged, an unknown state", () => {
    expect(parseStoredHint('{"version":2,"state":"shown"}')).toBe("foreign");
    expect(parseStoredHint('{"version":1,"state":"later"}')).toBe("foreign");
    expect(parseStoredHint("not json")).toBe("foreign");
    expect(parseStoredHint("null")).toBe("foreign");
  });
});

describe("who the hint is for", () => {
  const business = (cards: string[], active = 0): ProfileList => {
    const lines: ProfileLineView[] = [
      { kind: "business", line: { slot: 0, cardId: null }, name: "Fine Bakery" },
      ...cards.map((cardId): ProfileLineView => ({
        kind: "card",
        line: { slot: 0, cardId },
        card: summaryOf(cardId)
      }))
    ];
    return {
      lines,
      active: lines[active]!,
      hasAccount: true,
      full: false,
      frozen: false,
      cardsKnown: true
    };
  };
  const holder = (cards: string[]): ProfileList => {
    const lines = cards.map((cardId): ProfileLineView => ({
      kind: "card",
      line: { slot: 0, cardId },
      card: summaryOf(cardId)
    }));
    return { ...business([]), lines, active: lines[0]! };
  };

  it("a business with one card at least: its cards are to be found in the list", () => {
    expect(hintEligibility(business([CARD]))).toBe(true);
    // A card's profile shown: the business and the other cards.
    expect(hintEligibility(business([CARD, OTHER], 1))).toBe(true);
  });

  it("a card holder with two cards, not with one: that one shows already", () => {
    expect(hintEligibility(holder([CARD]))).toBe(false);
    expect(hintEligibility(holder([CARD, OTHER]))).toBe(true);
  });

  it("no account's card: none", () => {
    expect(hintEligibility(business([]))).toBe(false);
  });

  it("not known: the list not read, the cards not known yet, a newer app's profiles", () => {
    expect(hintEligibility(undefined)).toBeUndefined();
    expect(hintEligibility({ ...business([]), cardsKnown: false })).toBeUndefined();
    expect(hintEligibility({ ...business([CARD]), frozen: true })).toBeUndefined();
  });
});

describe("the hint's state on the device", () => {
  beforeEach(() => {
    clearLog();
  });

  it("is over for good once the profiles' list opened: done, saved", async () => {
    secureStore.items.set(PROFILES_HINT_KEY, serializeHint("shown"));
    const { result } = await renderHook(() => useProfilesHintState());
    await settle();
    expect(result.current).toBe("shown");
    await act(async () => markProfilesHintDone());
    await settle();
    expect(result.current).toBe("done");
    expect(stored()).toBe("done");
  });

  it("counts a record it cannot read as done, and never writes over it", async () => {
    const newer = '{"version":2,"state":"later"}';
    secureStore.items.set(PROFILES_HINT_KEY, newer);
    const { result } = await renderHook(() => useProfilesHintState());
    await settle();
    expect(result.current).toBe("done");
    await act(async () => markProfilesHintDone());
    await settle();
    expect(secureStore.items.get(PROFILES_HINT_KEY)).toBe(newer);
  });

  it("never writes over such a record when the list opens before it is read", async () => {
    const newer = '{"version":2,"state":"later"}';
    secureStore.items.set(PROFILES_HINT_KEY, newer);
    await act(async () => markProfilesHintDone());
    await settle();
    expect(secureStore.items.get(PROFILES_HINT_KEY)).toBe(newer);
  });

  it("counts a failed read as done (no hint rather than one shown again), logged", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const read = secureStore.getItemAsync.getMockImplementation()!;
    secureStore.getItemAsync.mockImplementation(async (key, options) => {
      if (key === PROFILES_HINT_KEY) throw new Error("Keychain unavailable");
      return read(key, options);
    });
    try {
      const { result } = await renderHook(() => useProfilesHintState());
      await settle();
      expect(result.current).toBe("done");
      expect(readLog().entries.map((entry) => entry.event)).toContain(
        "Reading the profiles' hint failed"
      );
    } finally {
      secureStore.getItemAsync.mockImplementation(read);
    }
  });
});

describe("the hint's bubble", () => {
  /** A business on the device, its account's cards known (`cards`, null: not known yet). */
  async function business(cards: string[] | null) {
    await saveTerminalProfile({
      version: 2,
      walletId: WALLET,
      backupKey: testBackupKey(),
      lightningAddress: "sattleme02c6047f94@breez.tips",
      businessName: "Fine Bakery",
      currency: "CHF"
    });
    resetTerminalProfileCache();
    if (cards !== null) {
      await saveProfileCards({ version: 1, account: WALLET, cards: cards.map(summaryOf) });
    }
    resetProfileCards();
  }

  /** Lets the list and the hint's state be read (fake timers: only promises to run). */
  async function read() {
    for (let round = 0; round < 10; round += 1) await settle();
  }

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows once the cards are known and the navigation calm, for a while, noted at once", async () => {
    await business([CARD]);
    const { result, rerender } = await renderHook(
      ({ allowed }: { allowed: boolean }) => useProfilesHint(allowed),
      { initialProps: { allowed: false } }
    );
    await read();
    // Waiting for the navigation to be calm: nothing shown, nothing noted.
    expect(result.current.bubble).toBe(false);
    expect(stored()).toBeNull();

    await rerender({ allowed: true });
    await read();
    expect(result.current.bubble).toBe(true);
    expect(stored()).toBe("shown");

    await act(async () => {
      jest.advanceTimersByTime(HINT_BUBBLE_MS - 1);
    });
    expect(result.current.bubble).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current.bubble).toBe(false);
  });

  it("tells what waits for it (the feature previews) while its bubble shows", async () => {
    await business([CARD]);
    const { result, rerender } = await renderHook(
      ({ allowed }: { allowed: boolean }) => ({
        hint: useProfilesHint(allowed),
        shown: useHintBubbleShown()
      }),
      { initialProps: { allowed: true } }
    );
    await read();
    expect(result.current).toMatchObject({ hint: { bubble: true }, shown: true });
    await rerender({ allowed: false });
    expect(result.current).toMatchObject({ hint: { bubble: false }, shown: false });
  });

  it("leaves as soon as the navigation is no longer calm, never to come back", async () => {
    await business([CARD]);
    const { result, rerender } = await renderHook(
      ({ allowed }: { allowed: boolean }) => useProfilesHint(allowed),
      { initialProps: { allowed: true } }
    );
    await read();
    expect(result.current.bubble).toBe(true);
    // An invoice shown, "What's new", a panel opened.
    await rerender({ allowed: false });
    expect(result.current.bubble).toBe(false);
    await rerender({ allowed: true });
    await read();
    expect(result.current.bubble).toBe(false);
  });

  it("is shown once per device: not again at the next launch", async () => {
    await business([CARD]);
    const first = await renderHook(() => useProfilesHint(true));
    await read();
    expect(first.result.current.bubble).toBe(true);
    await first.unmount();

    // The app launched again: its state read from the store.
    resetProfilesHint();
    const second = await renderHook(() => useProfilesHint(true));
    await read();
    expect(second.result.current.bubble).toBe(false);
  });

  it("leaves when pressed", async () => {
    await business([CARD]);
    const { result } = await renderHook(() => useProfilesHint(true));
    await read();
    await act(async () => result.current.dismiss());
    expect(result.current.bubble).toBe(false);
    expect(stored()).toBe("shown");
  });

  it("never shows on a device known to hold no card, even once one is added", async () => {
    await business([]);
    const first = await renderHook(() => useProfilesHint(true));
    await read();
    expect(first.result.current.bubble).toBe(false);
    expect(stored()).toBe("done");
    await first.unmount();

    // A card added later: the summary holds it, the hint stays over.
    await saveProfileCards({ version: 1, account: WALLET, cards: [summaryOf(CARD)] });
    resetProfileCards();
    resetProfilesHint();
    const second = await renderHook(() => useProfilesHint(true));
    await read();
    expect(second.result.current.bubble).toBe(false);
  });

  it("waits while the account's cards are not known: nothing shown, nothing noted", async () => {
    await business(null);
    const { result } = await renderHook(() => useProfilesHint(true));
    await read();
    expect(result.current.bubble).toBe(false);
    expect(stored()).toBeNull();
  });

  it("is over once the profiles' list opened, before or while it shows", async () => {
    await business([CARD]);
    const { result } = await renderHook(() => useProfilesHint(true));
    await read();
    expect(result.current.bubble).toBe(true);
    await act(async () => markProfilesHintDone());
    expect(result.current.bubble).toBe(false);
    await settle();
    expect(stored()).toBe("done");
  });
});

describe("the hint, from the account's cards as the relays tell them", () => {
  beforeEach(async () => {
    relays.resetRelays();
    resetCardStates();
    await openMerchantAccount();
    await saveTerminalProfile({
      version: 2,
      walletId: WALLET,
      backupKey: testBackupKey(),
      lightningAddress: "sattleme02c6047f94@breez.tips",
      businessName: "Fine Bakery",
      currency: "CHF"
    });
    resetTerminalProfileCache();
  });

  afterEach(() => {
    relays.resetRelays();
    resetCardStates();
    closeAccount();
  });

  /** A card of the account the relays hold, which this device knows nothing of. */
  async function cardOnTheRelaysOnly(): Promise<void> {
    await withCardAccess(async (access) => {
      const uid = "04aabbccddeeff";
      await recordCardState(access, {
        cardId: cardIdOf(access.root, hexToBytes(uid)),
        uid,
        keyVersion: 1,
        status: "active",
        relayHost: DEFAULT_CARD_RELAY_HOST,
        lastCounter: 0,
        depositedThrough: 0,
        maxPaymentSats: DEFAULT_CARD_PAYMENT_SATS,
        maxDaySats: DEFAULT_CARD_DAY_SATS,
        maxPaymentsPerHour: DEFAULT_CARD_PAYMENTS_PER_HOUR,
        suspended: false,
        name: "",
        look: null,
        issuer: null,
        settingsAt: Date.now(),
        walletGeneration: 1
      });
    });
    resetCardStates();
    secureStore.items.delete(CARD_STATES_KEY);
    resetProfileCards();
  }

  /** The app's summary keeper (the app's layout) and a navigation's hint, allowed. */
  const useKeeperAndHint = () => {
    useCardSummaryKeeper();
    return useProfilesHint(true);
  };

  it("concludes nothing from a read the relays left unanswered, then shows once they answer", async () => {
    await cardOnTheRelaysOnly();
    // A new device: its first read of the cards, a majority of the relays unreachable.
    for (const relay of cardRelays()) relays.unreachable.add(relay);
    const { result } = await renderHook(useKeeperAndHint);
    // Read: nothing known of a card, from no majority.
    await waitFor(() => expect(knownCardsWallet()).toBe(WALLET));
    for (let round = 0; round < 10; round += 1) await settle();
    expect(knownCardsConclusive(WALLET)).toBe(false);
    expect(profileCardsNow()).toBeNull();
    expect(secureStore.items.has(PROFILE_CARDS_KEY)).toBe(false);
    expect(result.current.bubble).toBe(false);
    expect(stored()).toBeNull();

    // A later read the relays answer: the card, the hint at last.
    relays.unreachable.clear();
    await act(async () => {
      const read = await withCardAccess(refreshCardStates);
      expect(read.conclusive).toBe(true);
    });
    await waitFor(() => expect(result.current.bubble).toBe(true));
    expect(profileCardsNow()?.cards).toHaveLength(1);
    expect(stored()).toBe("shown");
  });

  it("is over for good once a read a majority answered finds no card", async () => {
    const { result } = await renderHook(useKeeperAndHint);
    await waitFor(() => expect(profileCardsNow()?.cards).toEqual([]));
    await waitFor(() => expect(stored()).toBe("done"));
    expect(result.current.bubble).toBe(false);
  });
});
