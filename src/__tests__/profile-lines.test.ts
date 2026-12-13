import { summaryOfCards } from "@/features/profiles/card-summary";
import { profileListOf, resolveActive, sameLine, shownCardOf } from "@/features/profiles/lines";
import { loadDeviceRelays, resetDeviceRelays } from "@/features/relays/device-relays";
import type { CardState } from "@/lib/card/card-record";
import {
  PROFILE_CARDS_VERSION,
  parseProfileCards,
  profileCardsValue,
  type ProfileCards
} from "@/lib/profiles/card-summary";
import type { DeviceProfiles } from "@/lib/profiles/registry-format";
import { loadDeviceProfiles, resetDeviceProfiles } from "@/lib/profiles/registry";
import { setActiveSlot } from "@/lib/profiles/slots";
import { cardRelays, currentRelays } from "@/lib/relays/current";
import { saveStoredRelays } from "@/lib/relays/store";
import type {
  CardHolderProfile,
  MemberTerminalProfile,
  OwnerTerminalProfile,
  TerminalProfile
} from "@/lib/terminal/model";
import { saveTerminalProfile } from "@/lib/terminal/profile";
import { DEFAULT_RELAYS } from "@/config/relays";

// Node's types are not loaded (tsconfig `types` only lists jest): only what this test needs.
declare const __dirname: string;
const fs = jest.requireActual<{
  readFileSync(path: string, encoding: string): string;
  readdirSync(path: string): string[];
}>("fs");
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");

/** The images' readers (src/features/media/images.ts), and the place of their relays' argument. */
const IMAGE_READERS = [
  ["useImageUri", 1],
  ["loadImage", 1],
  ["useImageView", 1]
] as const;

/** The top-level arguments of each call of `name` in `code`, as written. */
function callArguments(code: string, name: string): string[][] {
  const calls: string[][] = [];
  const pattern = new RegExp(`\\b${name}\\s*\\(`, "g");
  for (let match = pattern.exec(code); match; match = pattern.exec(code)) {
    const args: string[] = [];
    let depth = 0;
    let start = match.index + match[0].length;
    for (let index = start; index < code.length; index += 1) {
      const char = code[index]!;
      if ("([{".includes(char)) depth += 1;
      else if (")]}".includes(char)) {
        if (depth === 0) {
          args.push(code.slice(start, index).trim());
          break;
        }
        depth -= 1;
      } else if (char === "," && depth === 0) {
        args.push(code.slice(start, index).trim());
        start = index + 1;
      }
    }
    calls.push(args.filter((arg) => arg.length > 0));
  }
  return calls;
}

const WALLET = "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";

const OWNER: OwnerTerminalProfile = {
  version: 2,
  walletId: WALLET,
  backupKey: "a".repeat(64),
  lightningAddress: "sattleme02ab12cd34@breez.tips",
  businessName: "Atelier Lumen",
  currency: "CHF"
};

const HOLDER: CardHolderProfile = {
  version: 4,
  walletId: WALLET,
  backupKey: "a".repeat(64),
  businessName: "Account 9EE5",
  currency: "CHF"
};

const member = (team: string, businessName: string): MemberTerminalProfile => ({
  version: 3,
  team: team.repeat(64),
  memberName: "Sam",
  lightningAddress: "sattleme0teamaddr@breez.tips",
  businessName,
  currency: "EUR"
});

const card = (id: string, name: string): CardState =>
  ({
    cardId: id.repeat(32),
    uid: "04a1b2c3d4e5f6",
    keyVersion: 1,
    status: "active",
    relayHost: "relay.sattle.me",
    lastCounter: 0,
    depositedThrough: 0,
    maxPaymentSats: 50_000n,
    maxDaySats: 100_000n,
    maxPaymentsPerHour: 10,
    suspended: false,
    name,
    look: null,
    issuer: null,
    settingsAt: 0,
    walletGeneration: 1,
    updatedAt: 1_790_000_000
  }) as CardState;

const summary = (...cards: CardState[]): ProfileCards => summaryOfCards(WALLET, cards, null, null);

const profiles = (
  slots: DeviceProfiles["slots"],
  active: DeviceProfiles["active"] = { slot: 0, cardId: null }
) => ({ version: 1, slots, nextSlot: 9, active }) as DeviceProfiles;

describe("the profiles' list", () => {
  it("shows the business, the teams in their order, then the account's cards in theirs", () => {
    const list = profileListOf(
      profiles([
        { slot: 0, kind: "member", state: "ready" },
        { slot: 1, kind: "account", state: "ready" },
        { slot: 3, kind: "member", state: "ready" },
        { slot: 4, kind: "member", state: "wiping" }
      ]),
      new Map<number, TerminalProfile | null>([
        [0, member("b", "Café du Port")],
        [1, OWNER],
        [3, member("c", "Le Kiosque")],
        [4, member("d", "Leaving")]
      ]),
      summary(card("2", "Carte voyage"), card("1", "Carte perso"))
    );
    expect(list.lines.map((line) => [line.kind, line.line])).toEqual([
      ["business", { slot: 1, cardId: null }],
      ["member", { slot: 0, cardId: null }],
      ["member", { slot: 3, cardId: null }],
      ["card", { slot: 1, cardId: "1".repeat(32) }],
      ["card", { slot: 1, cardId: "2".repeat(32) }]
    ]);
    expect(list.hasAccount).toBe(true);
    expect(list.full).toBe(false);
  });

  it("checks the line shown, a card gone checking its slot's first line instead", () => {
    const list = profileListOf(
      profiles([{ slot: 0, kind: "account", state: "ready" }], {
        slot: 0,
        cardId: "1".repeat(32)
      }),
      new Map([[0, OWNER]]),
      summary(card("1", "Carte perso"))
    );
    expect(list.active?.kind).toBe("card");
    expect(resolveActive(list.lines, { slot: 0, cardId: "9".repeat(32) })?.kind).toBe("business");
    expect(resolveActive(list.lines, { slot: 5, cardId: null })).toBeNull();
    expect(sameLine({ slot: 0, cardId: null }, { slot: 0, cardId: null })).toBe(true);
  });

  it("shows a card holder's cards, or its line to add one", () => {
    const empty = profileListOf(
      profiles([{ slot: 0, kind: "account", state: "ready" }]),
      new Map([[0, HOLDER]]),
      null
    );
    expect(empty.lines.map((line) => line.kind)).toEqual(["addCard"]);
    expect(empty.active?.kind).toBe("addCard");
    const held = profileListOf(
      profiles([{ slot: 0, kind: "account", state: "ready" }]),
      new Map([[0, HOLDER]]),
      summary(card("1", "Carte perso"))
    );
    expect(held.lines.map((line) => line.kind)).toEqual(["card"]);
    // Its slot's line without a card: its first card.
    expect(held.active?.line).toEqual({ slot: 0, cardId: "1".repeat(32) });
  });

  it("leaves out another account's summary, and a slot without profile", () => {
    const list = profileListOf(
      profiles([
        { slot: 0, kind: "account", state: "ready" },
        { slot: 1, kind: "member", state: "ready" }
      ]),
      new Map<number, TerminalProfile | null>([
        [0, OWNER],
        [1, null]
      ]),
      { ...summary(card("1", "Carte perso")), account: "03" + "f".repeat(64) }
    );
    expect(list.lines.map((line) => line.kind)).toEqual(["business"]);
  });

  it("says when the device keeps as many profiles as it may", () => {
    const slots = Array.from({ length: 8 }, (_, slot) => ({
      slot,
      kind: slot === 0 ? ("account" as const) : ("member" as const),
      state: "ready" as const
    }));
    expect(profileListOf(profiles(slots), new Map([[0, OWNER]]), null).full).toBe(true);
  });
});

describe("the cards' summary", () => {
  it("keeps the cards shown, in the account's order, without key nor balance", () => {
    const deleted = { ...card("3", "Old"), status: "deleted" } as CardState;
    const read = summaryOfCards(WALLET, [card("2", "B"), card("1", "A"), deleted], null, null);
    expect(read.cards.map((each) => each.name)).toEqual(["A", "B"]);
    expect(Object.keys(read.cards[0]!).sort()).toEqual(
      ["cardId", "issuer", "look", "name", "status", "suspended", "uid"].sort()
    );
    // Without an order read this run, the one it had.
    const before: ProfileCards = { ...read, cards: [read.cards[1]!, read.cards[0]!] };
    expect(
      summaryOfCards(WALLET, [card("1", "A"), card("2", "B")], null, before).cards.map(
        (each) => each.name
      )
    ).toEqual(["B", "A"]);
  });

  it("is read back as written, a card unreadable left out", () => {
    const written = summary(card("1", "Carte perso"));
    const value = profileCardsValue(written) as { cards: unknown[] };
    expect(parseProfileCards(value)).toEqual(written);
    expect(
      parseProfileCards({ ...value, cards: [...value.cards, { cardId: "nope" }] })?.cards
    ).toHaveLength(1);
    expect(parseProfileCards({ ...value, version: PROFILE_CARDS_VERSION + 1 })).toBeNull();
  });
});

describe("the cards' relays", () => {
  afterEach(() => {
    resetDeviceRelays();
  });

  it("are the device's while the account's profile shows", async () => {
    await saveTerminalProfile(OWNER);
    await saveStoredRelays(["wss://relay.atelier.example"]);
    resetDeviceProfiles();
    await loadDeviceProfiles();
    await loadDeviceRelays();
    expect(currentRelays()).toEqual(["wss://relay.atelier.example"]);
    expect(cardRelays()).toEqual(["wss://relay.atelier.example"]);
  });

  it("are the account's while an employee's profile shows, never the employer's", async () => {
    await saveTerminalProfile(OWNER);
    await saveStoredRelays(["wss://relay.atelier.example"]);
    setActiveSlot(1);
    await saveTerminalProfile(member("b", "Café du Port"));
    await saveStoredRelays(["wss://relay.port.example"]);
    setActiveSlot(0);
    resetDeviceProfiles();
    const read = await loadDeviceProfiles();
    // Slot 1 noted as the employee's, and shown.
    const { updateDeviceProfiles } =
      jest.requireActual<typeof import("@/lib/profiles/registry")>("@/lib/profiles/registry");
    await updateDeviceProfiles(() => ({
      ...read,
      slots: [...read.slots, { slot: 1, kind: "member", state: "ready" }],
      nextSlot: 2,
      active: { slot: 1, cardId: null }
    }));
    resetDeviceProfiles();
    await loadDeviceProfiles();
    await loadDeviceRelays();
    expect(currentRelays()).toEqual(["wss://relay.port.example"]);
    expect(cardRelays()).toEqual(["wss://relay.atelier.example"]);
  });

  it("are the default list while the account's slot keeps none", async () => {
    await saveTerminalProfile(OWNER);
    setActiveSlot(1);
    await saveStoredRelays(["wss://relay.port.example"]);
    setActiveSlot(0);
    resetDeviceProfiles();
    const read = await loadDeviceProfiles();
    const { updateDeviceProfiles } =
      jest.requireActual<typeof import("@/lib/profiles/registry")>("@/lib/profiles/registry");
    await updateDeviceProfiles(() => ({
      ...read,
      slots: [...read.slots, { slot: 1, kind: "member", state: "ready" }],
      nextSlot: 2,
      active: { slot: 1, cardId: null }
    }));
    resetDeviceProfiles();
    await loadDeviceProfiles();
    await loadDeviceRelays();
    expect(cardRelays()).toEqual(DEFAULT_RELAYS);
  });

  it("are the only ones the cards' code reads: never the device's list", () => {
    const roots = ["src/features/card", "src/lib/card"].map((dir) =>
      join(__dirname, "..", "..", dir)
    );
    const offenders: string[] = [];
    for (const root of roots) {
      for (const name of fs.readdirSync(root)) {
        if (!/\.(ts|tsx)$/.test(name)) continue;
        const source = fs.readFileSync(join(root, name), "utf8");
        // A call, not a comment's mention.
        const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
        if (/\bcurrentRelays\s*\(/.test(code)) offenders.push(name);
        // The images' readers fall back on the device's list without one (features/media).
        for (const [call, relaysAt] of IMAGE_READERS) {
          for (const args of callArguments(code, call)) {
            if (args.length <= relaysAt) offenders.push(`${name}: ${call}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("are seen missing from an image's read by the check above", () => {
    const code =
      "useImageUri(ref);\nuseImageUri(a ? f(b, c) : null);\nloadImage(ref, cardRelays());";
    expect(callArguments(code, "useImageUri").map((args) => args.length)).toEqual([1, 1]);
    expect(callArguments(code, "loadImage")).toEqual([["ref", "cardRelays()"]]);
  });
});

describe("the shell of the line shown", () => {
  const CARD = "1".repeat(32);
  const summary = (account: string, cards: string[]) => ({
    version: 1 as const,
    account,
    cards: cards.map((cardId) => ({
      cardId,
      name: "",
      uid: "04a39493cc8680",
      look: null,
      issuer: null,
      status: "active" as const,
      suspended: false
    }))
  });

  it("is a card's while the account keeps that card, or before its summary is read", () => {
    const line = { slot: 0, cardId: CARD };
    expect(shownCardOf(line, 0, summary(WALLET, [CARD]), WALLET)).toBe(CARD);
    expect(shownCardOf(line, 0, summary(WALLET.toUpperCase(), [CARD]), WALLET)).toBe(CARD);
    expect(shownCardOf(line, 0, undefined, WALLET)).toBe(CARD);
    // Another account's summary tells nothing of this one's cards.
    expect(shownCardOf(line, 0, summary("03".padEnd(66, "b"), []), WALLET)).toBe(CARD);
  });

  it("is the business's once the card left the account, for its line, or another slot's", () => {
    expect(shownCardOf({ slot: 0, cardId: CARD }, 0, summary(WALLET, []), WALLET)).toBeNull();
    expect(shownCardOf({ slot: 0, cardId: null }, 0, summary(WALLET, [CARD]), WALLET)).toBeNull();
    // A switch to another slot about to reload: this run's shell unchanged.
    expect(shownCardOf({ slot: 2, cardId: CARD }, 0, summary(WALLET, [CARD]), WALLET)).toBeNull();
  });
});
