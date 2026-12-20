import { useEffect, useState, useSyncExternalStore } from "react";

import { getTerminalProfile } from "@/features/terminal/profile-cache";
import { MAX_PROFILE_SLOTS } from "@/config/profiles";
import type { CardSummary, ProfileCards } from "@/lib/profiles/card-summary";
import {
  accountSlotOf,
  readySlots,
  type DeviceProfiles,
  type ProfileLine
} from "@/lib/profiles/registry-format";
import {
  deviceProfiles,
  loadDeviceProfiles,
  profilesOfNewerApp,
  shownLine,
  subscribeDeviceProfiles
} from "@/lib/profiles/registry";
import { activeSlot } from "@/lib/profiles/slots";
import { isCardHolderProfile, isMemberProfile, type TerminalProfile } from "@/lib/terminal/model";
import { loadTerminalProfile } from "@/lib/terminal/profile";

import { getProfileCards, subscribeProfileCards, useProfileCards } from "./card-summary";

/*
 * The lines of the profiles' list (src/features/profiles/ProfilesList.tsx), from each slot's
 * profile and the summary of the account's cards (card-summary.ts), in a fixed order: the account's
 * business, the businesses the device works for (in the order they were added), then the
 * account's cards in the account's order. No passkey: a business's name, a card's name and face.
 */

export type ProfileLineView =
  /** The account's point of sale ("My business"). */
  | { kind: "business"; line: ProfileLine; name: string }
  /** A team's point of sale ("Employee"). */
  | { kind: "member"; line: ProfileLine; name: string; team: string }
  | { kind: "card"; line: ProfileLine; card: CardSummary }
  /** A card holder's account without a card yet: its page leads to adding one. */
  | { kind: "addCard"; line: ProfileLine };

export type ProfileList = {
  lines: ProfileLineView[];
  /** The line shown (resolveActive). */
  active: ProfileLineView | null;
  /** The device keeps an account (a passkey's): its own entries of "Add a profile" go then. */
  hasAccount: boolean;
  /** MAX_PROFILE_SLOTS reached: nothing can be added. */
  full: boolean;
  /** A newer app's record: neither added nor switched (registry.ts). */
  frozen: boolean;
  /**
   * The account's cards are known: the summary read is the account's (card-summary.ts), its lines
   * listed (none when it holds none). False while the device keeps no account, or before the
   * account first opened since the summary existed.
   */
  cardsKnown: boolean;
};

/** Whether two lines are the same: one slot, one card (or none). */
export function sameLine(a: ProfileLine, b: ProfileLine): boolean {
  return a.slot === b.slot && a.cardId === b.cardId;
}

/** The lines of `slot`, holding `profile`, and `cards` for the account's. */
function linesOf(
  slot: number,
  profile: TerminalProfile | null,
  cards: readonly CardSummary[]
): ProfileLineView[] {
  if (!profile) return [];
  if (isMemberProfile(profile)) {
    return [
      {
        kind: "member",
        line: { slot, cardId: null },
        name: profile.businessName,
        team: profile.team
      }
    ];
  }
  const own: ProfileLineView[] = cards.map((card) => ({
    kind: "card",
    line: { slot, cardId: card.cardId },
    card
  }));
  if (isCardHolderProfile(profile)) {
    return own.length > 0 ? own : [{ kind: "addCard", line: { slot, cardId: null } }];
  }
  return [{ kind: "business", line: { slot, cardId: null }, name: profile.businessName }, ...own];
}

/** Rank of a line in the list: the business, the employees', the cards. */
function rankOf(line: ProfileLineView): number {
  switch (line.kind) {
    case "business":
      return 0;
    case "member":
      return 1;
    case "card":
    case "addCard":
      return 2;
  }
}

/**
 * The line `active` names among `lines`: the card it names, else (a card deleted, or none named)
 * its slot's first line (the business, or a card holder's first card); null when its slot has
 * none (a profile being added).
 */
export function resolveActive(
  lines: readonly ProfileLineView[],
  active: ProfileLine
): ProfileLineView | null {
  const exact = lines.find((line) => sameLine(line.line, active));
  if (exact) return exact;
  return lines.find((line) => line.line.slot === active.slot) ?? null;
}

/** The list from the device's profiles, its slots' profiles and the cards' summary. */
export function profileListOf(
  profiles: DeviceProfiles,
  slotProfiles: ReadonlyMap<number, TerminalProfile | null>,
  summary: ProfileCards | null,
  frozen = false,
  shown: ProfileLine = profiles.active
): ProfileList {
  const account = accountSlotOf(profiles);
  const accountProfile = account === null ? null : (slotProfiles.get(account) ?? null);
  const cardsKnown =
    !!accountProfile &&
    !isMemberProfile(accountProfile) &&
    summary?.account === accountProfile.walletId;
  const cards = cardsKnown ? summary.cards : [];
  const lines = readySlots(profiles)
    .flatMap((entry) =>
      linesOf(entry.slot, slotProfiles.get(entry.slot) ?? null, entry.slot === account ? cards : [])
    )
    .map((line, index) => ({ line, index }))
    .sort((a, b) => rankOf(a.line) - rankOf(b.line) || a.index - b.index)
    .map(({ line }) => line);
  return {
    lines,
    active: resolveActive(lines, shown),
    // An account's slot left before its account was set up (no profile) is none: its own ways in
    // are offered again (add.ts removes it first).
    hasAccount: account !== null && accountProfile !== null,
    full: readySlots(profiles).length >= MAX_PROFILE_SLOTS,
    frozen,
    cardsKnown
  };
}

/** Each ready slot's profile: the active one's as the app holds it, the others' as stored. */
async function slotProfilesOf(
  profiles: DeviceProfiles
): Promise<Map<number, TerminalProfile | null>> {
  const entries = await Promise.all(
    readySlots(profiles).map(
      async (entry) =>
        [
          entry.slot,
          entry.slot === activeSlot()
            ? await getTerminalProfile()
            : await loadTerminalProfile(entry.slot)
        ] as const
    )
  );
  return new Map(entries);
}

/** The profiles' list now. Never rejects. */
export async function loadProfileList(): Promise<ProfileList> {
  const profiles = await loadDeviceProfiles();
  const [slotProfiles, summary] = await Promise.all([
    slotProfilesOf(deviceProfiles() ?? profiles),
    getProfileCards()
  ]);
  return profileListOf(
    deviceProfiles() ?? profiles,
    slotProfiles,
    summary,
    profilesOfNewerApp(),
    shownLine()
  );
}

/** The device's profiles, followed (null until read at launch). */
export function useDeviceProfiles(): DeviceProfiles | null {
  return useSyncExternalStore(subscribeDeviceProfiles, deviceProfiles, deviceProfiles);
}

/**
 * The card `line` names, `slot` being the one this run works in, for `walletId`'s account: null
 * for the business's line, for another slot's (a switch about to reload), and for a card the
 * account's summary no longer holds (deleted meanwhile: its profile is gone, as the list shows).
 */
export function shownCardOf(
  line: ProfileLine,
  slot: number,
  summary: ProfileCards | null | undefined,
  walletId: string
): string | null {
  const card = line.slot === slot ? line.cardId : null;
  if (
    card !== null &&
    summary?.account.toLowerCase() === walletId.toLowerCase() &&
    !summary.cards.some((each) => each.cardId === card)
  ) {
    return null;
  }
  return card;
}

/** The line this run shows (registry.ts, shownLine), followed. */
export function useShownLine(): ProfileLine {
  return useSyncExternalStore(subscribeDeviceProfiles, shownLine, shownLine);
}

/**
 * The card of the line shown (shownCardOf), followed: the account's shell shows its page, and
 * "Settings" the account's and the app's only (OwnerSettings.tsx).
 */
export function useShownCard(walletId: string): string | null {
  return shownCardOf(useShownLine(), activeSlot(), useProfileCards(), walletId);
}

/**
 * The list read last, with the device's profiles it was read from: a list opened again shows it at
 * once (its height kept), then the one read anew.
 */
let lastList: { profiles: DeviceProfiles | null; list: ProfileList } | null = null;

/**
 * The profiles' list, read again whenever the device's profiles or the cards' summary change, and
 * when `round` changes (the list opened again). The one read last meanwhile, for the same device's
 * profiles; undefined until read.
 */
export function useProfileList(round = 0): ProfileList | undefined {
  const profiles = useDeviceProfiles();
  const [list, setList] = useState<ProfileList | undefined>(() =>
    lastList && lastList.profiles === deviceProfiles() ? lastList.list : undefined
  );
  const [cardsRound, setCardsRound] = useState(0);
  useEffect(() => subscribeProfileCards(() => setCardsRound((value) => value + 1)), []);
  useEffect(() => {
    let alive = true;
    const from = deviceProfiles();
    void loadProfileList().then((read) => {
      lastList = { profiles: from, list: read };
      if (alive) setList(read);
    });
    return () => {
      alive = false;
    };
  }, [profiles, cardsRound, round]);
  return list;
}
