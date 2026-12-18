import { act, renderHook } from "@testing-library/react-native";

import { DEFAULT_RELAYS } from "@/config/relays";
import { closeAccount, getAccountTeamKeys } from "@/features/account/session";
import {
  copyFeaturePreviews,
  holdFeaturePreviews,
  markPreviewSeen,
  resetFeaturePreviews,
  syncFeaturePreviews,
  useKnownPreviews
} from "@/features/feature-previews/sync";
import { wipeSlot } from "@/features/settings/device-wipe";
import { type AppInfo, getAppInfo } from "@/lib/app-info";
import { notePreviewsArrival } from "@/lib/feature-previews/arrival";
import {
  featurePreviewsEvent,
  featurePreviewsOf,
  type PreviewsKnown
} from "@/lib/feature-previews/record";
import {
  FEATURE_PREVIEWS_KEY,
  parseStoredPreviews,
  serializePreviews
} from "@/lib/feature-previews/state-format";
import type { NostrEvent } from "@/lib/nostr/event";
import { RECORD_KIND, sealRecord } from "@/lib/nostr/record";
import { slotKey } from "@/lib/profiles/slots";
import { deriveFeaturePreviewKeys } from "@/lib/team/keys";

import { openTestAccount } from "../../jest/account";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as SecureStoreFake from "../../jest/expo-secure-store";
import type * as RelaysFake from "../../jest/nostr-relays";
import { majorityOf, minorityOf } from "../../jest/relay-lists";

/*
 * The feature previews seen, kept with the account (src/features/feature-previews/sync.ts): read
 * from a majority of its relays before any shows, the union of every copy and of the device's,
 * published again when a majority lacks some of it.
 */

jest.mock("../lib/app-info", () => ({
  ...jest.requireActual("../lib/app-info"),
  getAppInfo: jest.fn()
}));

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");

function appVersion(version: string) {
  jest.mocked(getAppInfo).mockReturnValue({
    version,
    variant: "production",
    buildNumber: null,
    commit: null,
    updates: null
  } satisfies AppInfo);
}

const keys = () => deriveFeaturePreviewKeys(getAccountTeamKeys()!);

/** The device's copy, in the slot in use (or `slot`). */
const onDevice = (slot?: number) =>
  parseStoredPreviews(secureStore.items.get(slotKey(FEATURE_PREVIEWS_KEY, slot)) ?? null);

/** What `relay` holds of the record (null: nothing). */
function onRelay(relay: string): PreviewsKnown | null {
  return featurePreviewsOf(keys(), new Map([[relay, relays.stored.get(relay) ?? []]])).known;
}

/** The relays that hold every id of `seen`. */
const holding = (seen: string[]) =>
  DEFAULT_RELAYS.filter((relay) => seen.every((id) => onRelay(relay)?.seen.includes(id)));

const published = () =>
  relays.calls.filter(
    ({ operation, event }) => operation === "publish" && event?.kind === RECORD_KIND
  ).length;

/** Puts `event` on `on`, as another device would have. */
function store(event: NostrEvent, on: readonly string[]) {
  for (const relay of on) relays.stored.set(relay, [...(relays.stored.get(relay) ?? []), event]);
}

/** What the account's previews are known as, as the screens read them. */
async function known() {
  const { result, unmount } = await renderHook(() => useKnownPreviews());
  const value = result.current;
  await unmount();
  return value;
}

/** Another device of the account: the relays stay, nothing of this device's storage does. */
function anotherDevice() {
  secureStore.items.delete(FEATURE_PREVIEWS_KEY);
  resetFeaturePreviews();
}

beforeEach(async () => {
  closeAccount();
  relays.resetRelays();
  // A new account each time: no settings left on the device by the test before.
  fileSystem.resetFileSystem();
  // The relays out of reach log their failures (src/lib/log/).
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  appVersion("3.2.0");
  await openTestAccount({ signUp: "done", usage: "merchant" });
  relays.calls.length = 0;
});

afterAll(() => closeAccount());

describe("the previews seen, kept with the account", () => {
  it("start from the app's version for an account created now, published once read", async () => {
    expect(onDevice()).toEqual({ since: "3.2.0", seen: [] });
    await expect(known()).resolves.toBeNull();
    await syncFeaturePreviews();
    await expect(known()).resolves.toEqual({ since: "3.2.0", seen: [] });
    expect(DEFAULT_RELAYS.filter((relay) => onRelay(relay)?.since === "3.2.0").length).toBe(
      DEFAULT_RELAYS.length
    );
  });

  it("show from any version for an account of before them: no `since` anywhere", async () => {
    anotherDevice();
    await syncFeaturePreviews();
    await expect(known()).resolves.toEqual({ since: null, seen: [] });
    expect(onDevice()).toEqual({ since: null, seen: [] });
  });

  it("are the union of every copy and of the device's, an id of a newer app's kept", async () => {
    const at = Math.floor(Date.now() / 1000) - 600;
    store(
      featurePreviewsEvent(keys(), {
        since: null,
        seen: ["promotion", "later-app"],
        updatedAt: at
      }),
      [DEFAULT_RELAYS[0]!]
    );
    store(
      featurePreviewsEvent(keys(), {
        since: "3.1.0",
        seen: ["settings-search"],
        updatedAt: at + 1
      }),
      [DEFAULT_RELAYS[1]!]
    );
    secureStore.items.set(
      FEATURE_PREVIEWS_KEY,
      serializePreviews({ since: "3.2.0", seen: ["mine"] })
    );
    await syncFeaturePreviews();
    const all = { since: "3.1.0", seen: ["settings-search", "promotion", "later-app", "mine"] };
    await expect(known()).resolves.toEqual(all);
    expect(onDevice()).toEqual(all);
    // Published again, dated after the newest copy: a majority holds all of it.
    expect(holding(all.seen).length).toBeGreaterThanOrEqual(majorityOf(DEFAULT_RELAYS).length);
    for (const relay of holding(all.seen)) {
      const event = relays.stored.get(relay)!.find((value) => value.kind === RECORD_KIND)!;
      expect(event.created_at).toBeGreaterThan(at + 1);
    }
    // Nothing written again once a majority holds it.
    relays.calls.length = 0;
    await syncFeaturePreviews();
    expect(published()).toBe(0);
  });

  it("stay unknown, nothing shown nor written, until a majority of the relays answers", async () => {
    for (const relay of majorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    await syncFeaturePreviews();
    await expect(known()).resolves.toBeNull();
    expect(published()).toBe(0);
    // A preview closed meanwhile cannot be: none shows.
    await markPreviewSeen("promotion");
    expect(onDevice()).toEqual({ since: "3.2.0", seen: [] });

    relays.unreachable.clear();
    for (const relay of minorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    await syncFeaturePreviews();
    await expect(known()).resolves.toEqual({ since: "3.2.0", seen: [] });
  });

  it("stay unknown beside a copy of a newer format, never written over", async () => {
    const newer = sealRecord({
      type: "feature-previews",
      value: { version: 2, seen: { promotion: 1 }, updatedAt: 1_800_000_000 },
      signer: keys().nostr.secretKey,
      encryptionKey: keys().encryptionKey,
      address: keys().address,
      createdAt: 1_800_000_000
    });
    store(newer, DEFAULT_RELAYS);
    await syncFeaturePreviews();
    await expect(known()).resolves.toBeNull();
    expect(published()).toBe(0);
    expect(relays.stored.get(DEFAULT_RELAYS[0]!)).toContainEqual(newer);
  });

  it("stay unknown beside a device's copy this app cannot read, never written over", async () => {
    secureStore.items.set(FEATURE_PREVIEWS_KEY, '{"version":2}');
    await syncFeaturePreviews();
    await expect(known()).resolves.toBeNull();
    expect(secureStore.items.get(FEATURE_PREVIEWS_KEY)).toBe('{"version":2}');
    expect(published()).toBe(0);
  });

  it("take a preview closed at once, on the device, then on the relays", async () => {
    await syncFeaturePreviews();
    const closing = markPreviewSeen("promotion");
    await expect(known()).resolves.toEqual({ since: "3.2.0", seen: ["promotion"] });
    await closing;
    expect(onDevice()).toEqual({ since: "3.2.0", seen: ["promotion"] });
    expect(holding(["promotion"]).length).toBeGreaterThanOrEqual(majorityOf(DEFAULT_RELAYS).length);
  });

  it("keep a preview closed offline on the device, published at the next sync", async () => {
    await syncFeaturePreviews();
    for (const relay of DEFAULT_RELAYS) relays.unreachable.add(relay);
    await markPreviewSeen("promotion");
    await expect(known()).resolves.toEqual({ since: "3.2.0", seen: ["promotion"] });
    expect(onDevice()).toEqual({ since: "3.2.0", seen: ["promotion"] });
    expect(holding(["promotion"])).toEqual([]);

    // The app launched again, the relays back.
    resetFeaturePreviews();
    relays.unreachable.clear();
    await syncFeaturePreviews();
    await expect(known()).resolves.toEqual({ since: "3.2.0", seen: ["promotion"] });
    expect(holding(["promotion"]).length).toBeGreaterThanOrEqual(majorityOf(DEFAULT_RELAYS).length);
  });

  it("never show again on another device a preview closed on one", async () => {
    await syncFeaturePreviews();
    await markPreviewSeen("settings-search");
    anotherDevice();
    await syncFeaturePreviews();
    await expect(known()).resolves.toEqual({ since: "3.2.0", seen: ["settings-search"] });
    expect(onDevice()).toEqual({ since: "3.2.0", seen: ["settings-search"] });
  });

  it("end with the union when two devices wrote at once", async () => {
    const at = Math.floor(Date.now() / 1000);
    const [some, others] = [minorityOf(DEFAULT_RELAYS), majorityOf(DEFAULT_RELAYS)];
    store(
      featurePreviewsEvent(keys(), { since: "3.2.0", seen: ["promotion"], updatedAt: at }),
      some
    );
    store(
      featurePreviewsEvent(keys(), { since: "3.2.0", seen: ["settings-search"], updatedAt: at }),
      DEFAULT_RELAYS.filter((relay) => !some.includes(relay)).slice(0, others.length)
    );
    anotherDevice();
    await syncFeaturePreviews();
    await expect(known()).resolves.toEqual({
      since: "3.2.0",
      seen: expect.arrayContaining(["promotion", "settings-search"]) as unknown as string[]
    });
    expect(holding(["promotion", "settings-search"]).length).toBeGreaterThanOrEqual(
      majorityOf(DEFAULT_RELAYS).length
    );
  });

  it("are written nowhere while the account's deletion holds them, then again", async () => {
    const resume = await holdFeaturePreviews();
    await syncFeaturePreviews();
    await markPreviewSeen("promotion");
    await expect(known()).resolves.toEqual({ since: "3.2.0", seen: ["promotion"] });
    expect(published()).toBe(0);
    resume();
    await syncFeaturePreviews();
    expect(holding(["promotion"]).length).toBeGreaterThanOrEqual(majorityOf(DEFAULT_RELAYS).length);
  });

  it("follow the account to its new relays", async () => {
    await syncFeaturePreviews();
    await markPreviewSeen("promotion");
    const fresh = "wss://new.example";
    await expect(
      copyFeaturePreviews(getAccountTeamKeys()!, DEFAULT_RELAYS, [...DEFAULT_RELAYS, fresh])
    ).resolves.toBe(true);
    expect(onRelay(fresh)).toEqual({ since: "3.2.0", seen: ["promotion"] });
    await expect(
      copyFeaturePreviews(getAccountTeamKeys()!, DEFAULT_RELAYS, DEFAULT_RELAYS)
    ).resolves.toBe(true);
  });
});

describe("the previews seen, the account closed (till mode)", () => {
  /** The account's record's author: never read nor written while the account is closed. */
  let author = "";
  const authorCalls = () =>
    relays.calls.filter(
      ({ filter, event }) => filter?.authors?.includes(author) || event?.pubkey === author
    );

  beforeEach(() => {
    author = keys().nostr.publicKey;
    closeAccount();
    relays.calls.length = 0;
  });

  it("are unknown without the device's copy, or with one this app cannot read", async () => {
    secureStore.items.delete(FEATURE_PREVIEWS_KEY);
    await syncFeaturePreviews();
    await expect(known()).resolves.toBeNull();
    secureStore.items.set(FEATURE_PREVIEWS_KEY, "{damaged");
    await syncFeaturePreviews();
    await expect(known()).resolves.toBeNull();
  });

  it("are the device's copy, read and written without any relay", async () => {
    const { result } = await renderHook(() => useKnownPreviews());
    expect(result.current).toBeNull();
    await act(() => syncFeaturePreviews());
    expect(result.current).toEqual({ since: "3.2.0", seen: [] });
    await act(() => markPreviewSeen("promotion"));
    expect(result.current).toEqual({ since: "3.2.0", seen: ["promotion"] });
    expect(onDevice()).toEqual({ since: "3.2.0", seen: ["promotion"] });
    expect(authorCalls()).toEqual([]);
  });

  it("stay known as the account opens, then take its relays' and publish what they lack", async () => {
    await syncFeaturePreviews();
    await markPreviewSeen("promotion");
    const { result } = await renderHook(() => useKnownPreviews());
    const seen: (PreviewsKnown | null)[] = [];
    seen.push(result.current);
    await act(() => openTestAccount({ signUp: "done", usage: "merchant" }));
    seen.push(result.current);
    await act(() => syncFeaturePreviews());
    seen.push(result.current);
    // Never unknown in between: the card neither leaves nor comes back.
    expect(seen).toEqual([
      { since: "3.2.0", seen: ["promotion"] },
      { since: "3.2.0", seen: ["promotion"] },
      { since: "3.2.0", seen: ["promotion"] }
    ]);
    expect(holding(["promotion"])).toEqual(DEFAULT_RELAYS);
  });

  it("stay known as the account closes", async () => {
    await openTestAccount({ signUp: "done", usage: "merchant" });
    await syncFeaturePreviews();
    const { result } = await renderHook(() => useKnownPreviews());
    expect(result.current).toEqual({ since: "3.2.0", seen: [] });
    await act(async () => closeAccount());
    expect(result.current).toEqual({ since: "3.2.0", seen: [] });
    await act(() => syncFeaturePreviews());
    expect(result.current).toEqual({ since: "3.2.0", seen: [] });
  });
});

describe("an account's arrival", () => {
  beforeEach(() => {
    closeAccount();
    secureStore.items.delete(FEATURE_PREVIEWS_KEY);
  });

  it("starts the previews from the app's version, kept once there", async () => {
    await notePreviewsArrival();
    expect(onDevice()).toEqual({ since: "3.2.0", seen: [] });
    appVersion("3.3.0");
    await notePreviewsArrival();
    expect(onDevice()).toEqual({ since: "3.2.0", seen: [] });
    // An app of no version number: no `since`, every preview new.
    secureStore.items.delete(FEATURE_PREVIEWS_KEY);
    appVersion("unknown");
    await notePreviewsArrival();
    expect(onDevice()).toEqual({ since: null, seen: [] });
  });

  it("leaves the device's copy with a profile removed from the device", async () => {
    secureStore.items.set(
      slotKey(FEATURE_PREVIEWS_KEY, 2),
      serializePreviews({ since: null, seen: [] })
    );
    await wipeSlot(2);
    expect(onDevice(2)).toBeNull();
  });
});
