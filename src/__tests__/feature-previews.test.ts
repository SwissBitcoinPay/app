import { schnorr } from "@noble/curves/secp256k1.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import Constants from "expo-constants";
import { Platform } from "react-native";

import { duePreviews, type DueOptions } from "@/features/feature-previews/due";
import {
  PREVIEWS,
  isPreviewId,
  previewOf,
  type Audience
} from "@/features/feature-previews/registry";
import { PREVIEW_RELEASES } from "@/features/feature-previews/releases.generated";
import { notesOf } from "@/features/release-notes/releases";
import { isSettingAnchor } from "@/features/settings/search/settings-index";
import {
  CARD_HOLDER_DESTINATIONS,
  MERCHANT_DESTINATIONS,
  destinationOf,
  type Destination
} from "@/features/navigation/destinations";
import i18n from "@/i18n";
import { LANGUAGES } from "@/i18n/languages";
import { encodeWalletSecret } from "@/lib/breez/secret";
import {
  FEATURE_PREVIEWS_VERSION,
  MAX_SEEN,
  featurePreviewsEvent,
  featurePreviewsFilter,
  featurePreviewsOf,
  holdsAll,
  mergeKnown,
  parseFeaturePreviews
} from "@/lib/feature-previews/record";
import {
  FEATURE_PREVIEWS_KEY,
  parseStoredPreviews,
  serializePreviews
} from "@/lib/feature-previews/state-format";
import { NewerRecordError, RECORD_KIND, sealRecord } from "@/lib/nostr/record";
import { parseMarkdown } from "@/lib/release-notes/markdown";
import { deriveFeaturePreviewKeys, deriveTeamKeys } from "@/lib/team/keys";

import { installStripeTerminal, uninstallStripeTerminal } from "../../jest/stripe-terminal";

/*
 * Feature previews (src/features/feature-previews/): which ones a version declares, which a device
 * shows, and the record of those seen (src/lib/feature-previews/).
 */

jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

// Node's modules, typed here: the app's TypeScript has no Node types.
const fs = jest.requireActual<{
  readFileSync(path: string, encoding: "utf8"): string;
  writeFileSync(path: string, text: string): void;
  mkdirSync(path: string, options: { recursive: true }): void;
  mkdtempSync(prefix: string): string;
  existsSync(path: string): boolean;
  rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
}>("fs");
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>("os");

const script = jest.requireActual<{
  NOTE_LANGUAGES: string[];
  PREVIEW_ID: RegExp;
  PREVIEWS_MODULE_FILE: string;
  previewsModule(previews: Record<string, string[]>): string;
  readReleaseNotes(dir?: string): Record<string, Record<string, string>>;
  readReleasePreviews(dir?: string): Record<string, string[]>;
}>("../../scripts/release-notes.js");

const AUDIENCE_DESTINATIONS: Record<Audience, readonly Destination[]> = {
  owner: MERCHANT_DESTINATIONS,
  cardHolder: CARD_HOLDER_DESTINATIONS
};

describe("the feature previews declared", () => {
  const declared = Object.values(PREVIEW_RELEASES).flat();

  it("are each in one version's previews.json and in the registry, and the registry's in one", () => {
    expect(new Set(declared).size).toBe(declared.length);
    expect([...declared].sort()).toEqual(Object.keys(PREVIEWS).sort());
    for (const id of declared) expect([id, isPreviewId(id)]).toEqual([id, true]);
  });

  it("are the first two, released in 3.0.10", () => {
    expect(PREVIEW_RELEASES["3.0.10"]).toEqual(["promotion", "settings-search"]);
    expect(PREVIEWS.promotion).toEqual({ audiences: ["owner"], action: "/settings/promotion" });
    expect(PREVIEWS["settings-search"]).toEqual({
      audiences: ["owner"],
      action: "/settings",
      tillMode: true
    });
  });

  it("are those of the bank card, the contacts, the cards and the till, released in 3.1.0", () => {
    expect(PREVIEW_RELEASES["3.1.0"]).toEqual([
      "bank-card",
      "card-links",
      "contacts",
      "card-bank-topup",
      "phone-tap",
      "code-choice"
    ]);
  });

  it("show the search of Wallet to the owner, on both layouts and every platform", () => {
    expect(PREVIEWS["wallet-search"]).toEqual({ audiences: ["owner"], action: "/wallet" });
  });

  it("show the poster of Receive to the owner, on both layouts and every platform", () => {
    expect(PREVIEWS.poster).toEqual({ audiences: ["owner"], action: "/wallet" });
  });

  it("show the contact for the customers to the owner, leading to its setting", () => {
    expect(PREVIEWS["customer-contact"]).toEqual({
      audiences: ["owner"],
      action: "/settings/identity?focus=customer-contact"
    });
  });

  it("show the payment pages to the owner wherever this build's links open", () => {
    const { available, ...targets } = previewOf("payment-page");
    expect(targets).toEqual({ audiences: ["owner"], action: "/integrations" });
    const extra = Constants.expoConfig!.extra!;
    expect(available?.()).toBe(false);
    extra.webAppOrigin = "https://web.example";
    expect(available?.()).toBe(true);
    delete extra.webAppOrigin;
  });

  it("show the receipts to the owner, on both layouts and every platform", () => {
    expect(PREVIEWS.receipts).toEqual({ audiences: ["owner"], action: "/settings/printing" });
  });

  it("are in the app as written: run `npm run release-notes` after changing a previews.json", () => {
    expect(fs.readFileSync(script.PREVIEWS_MODULE_FILE, "utf8")).toBe(
      script.previewsModule(script.readReleasePreviews())
    );
  });

  // The previews' markers in the notes (markdown.ts): their ids, and the version they are in.
  const marked = (language: (typeof LANGUAGES)[number]) => {
    const markers: { id: string; key: string }[] = [];
    for (const [key, markdown] of Object.entries(notesOf(language))) {
      for (const block of parseMarkdown(markdown ?? "")) {
        if (block.kind !== "list") continue;
        for (const item of block.items) {
          for (const id of item.previews ?? []) markers.push({ id, key });
        }
      }
    }
    return markers;
  };

  it("are each marked once in the notes, in one version, in every language", () => {
    const where = new Map(marked("fr").map((marker) => [marker.id, marker.key]));
    for (const language of LANGUAGES) {
      const markers = marked(language);
      // Exactly one marker per preview, none for an id of no previews.json.
      expect([language, markers.map((marker) => marker.id).sort()]).toEqual([
        language,
        [...declared].sort()
      ]);
      for (const { id, key } of markers) {
        expect([language, id, key]).toEqual([language, id, where.get(id)]);
      }
    }
  });

  const textOf = (id: string, part: "title" | "body", language: (typeof LANGUAGES)[number]) => {
    const text: unknown = i18n.getResource(
      language,
      "translation",
      `featurePreviews.items.${id}.${part}`
    );
    return typeof text === "string" ? text : "";
  };

  it("have their title and sentence in every language, within what the cards show", () => {
    for (const language of LANGUAGES) {
      for (const id of declared) {
        for (const [part, most] of [
          ["title", 60],
          ["body", 160]
        ] as const) {
          const text = textOf(id, part, language);
          expect([language, id, part, text.trim().length > 0]).toEqual([language, id, part, true]);
          expect([language, id, part, text.length <= most]).toEqual([language, id, part, true]);
          // Shown as written: no Markdown.
          expect([language, id, part, text.includes("**")]).toEqual([language, id, part, false]);
        }
      }
    }
  });

  it("say what the first two said when released", () => {
    expect(textOf("settings-search", "title", "fr")).toBe("Trouvez un réglage en un mot");
    expect(textOf("settings-search", "body", "fr")).toBe(
      "Tapez un mot en haut des Réglages pour aller droit au bon réglage."
    );
    // Swiss Standard German: German's, in Swiss spelling.
    expect(textOf("promotion", "title", "de-CH")).toBe("Machen Sie Ihr Geschäft kostenlos bekannt");
  });

  it("lead to a screen open to each of their audiences", () => {
    for (const [id, preview] of Object.entries(PREVIEWS)) {
      expect(preview.audiences.length).toBeGreaterThan(0);
      const destination = destinationOf(String(preview.action));
      for (const audience of preview.audiences) {
        expect([id, audience, AUDIENCE_DESTINATIONS[audience].includes(destination!)]).toEqual([
          id,
          audience,
          true
        ]);
      }
      // Its route's file, in src/app/(app)/.
      const routes = join(script.PREVIEWS_MODULE_FILE, "..", "..", "..", "app", "(app)");
      const [path, query] = String(preview.action).split("?");
      // The block of a setting it lights: one that exists.
      const focus = new URLSearchParams(query).get("focus");
      expect([id, focus === null || isSettingAnchor(focus)]).toEqual([id, true]);
      const route = path!.replace(/^\//, "");
      const file = join(routes, `${route}.tsx`);
      const index = join(routes, route, "index.tsx");
      expect([id, fs.existsSync(file) || fs.existsSync(index)]).toEqual([id, true]);
    }
  });
});

describe("a version's previews.json", () => {
  let dir: string;
  const write = (path: string, text = "### New\n\n- A change.\n") => {
    fs.mkdirSync(join(dir, path, ".."), { recursive: true });
    fs.writeFileSync(join(dir, path), text);
  };
  const complete = (folder: string) => {
    for (const language of script.NOTE_LANGUAGES) write(`${folder}/${language}.md`);
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(join(tmpdir(), "release-previews-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("is read in its order, beside the notes, which keep their shape", () => {
    complete("next");
    complete("3.1.0");
    write("next/previews.json", '["promotion", "settings-search"]');
    write("3.1.0/previews.json", "[]");
    expect(script.readReleasePreviews(dir)).toEqual({
      next: ["promotion", "settings-search"],
      "3.1.0": []
    });
    const notes = script.readReleaseNotes(dir);
    expect(Object.keys(notes).sort()).toEqual(["3.1.0", "next"]);
    expect(Object.keys(notes.next!)).toEqual(script.NOTE_LANGUAGES);
  });

  it("is optional", () => {
    complete("next");
    expect(script.readReleasePreviews(dir)).toEqual({});
  });

  it("is refused, named, when it is no JSON array of ids", () => {
    complete("next");
    write("next/previews.json", "[promotion]");
    expect(() => script.readReleasePreviews(dir)).toThrow(
      "release-notes/next/previews.json: not valid JSON"
    );
    write("next/previews.json", '{"promotion": true}');
    expect(() => script.readReleasePreviews(dir)).toThrow(
      "release-notes/next/previews.json: an array of preview ids"
    );
    for (const id of ['"Promotion"', '"1st"', '"a_b"', "3", `"${"a".repeat(33)}"`]) {
      write("next/previews.json", `[${id}]`);
      expect(() => script.readReleasePreviews(dir)).toThrow("is no preview id");
    }
  });

  it("is refused for an id twice, in one folder or in two", () => {
    complete("next");
    complete("3.1.0");
    write("next/previews.json", '["promotion", "promotion"]');
    expect(() => script.readReleasePreviews(dir)).toThrow('"promotion" is in');
    write("next/previews.json", '["promotion"]');
    write("3.1.0/previews.json", '["promotion"]');
    expect(() => script.readReleasePreviews(dir)).toThrow('"promotion" is in');
  });

  it("is the only other file a folder may hold", () => {
    complete("next");
    write("next/previews.json", "[]");
    write("next/previews.txt", "[]");
    expect(() => script.readReleaseNotes(dir)).toThrow("unexpected previews.txt");
  });

  it("is written in the notes' stable order, the next version first, then the latest", () => {
    const module = script.previewsModule({ "2.9.1": ["a"], next: ["b"], "2.10.0": ["c"] });
    const order = ["next", "2.10.0", "2.9.1"].map((key) => module.indexOf(`"${key}":`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("takes the ids the records keep", () => {
    expect(String(script.PREVIEW_ID)).toBe("/^[a-z][a-z0-9-]{0,31}$/");
  });
});

describe("the previews due", () => {
  const releases = {
    next: ["promotion"],
    "3.2.0": ["settings-search"],
    "3.1.0": ["unknown-one"]
  };
  const base: DueOptions = {
    info: { variant: "production", version: "3.2.0" },
    audience: "owner",
    layout: "desktop",
    platform: "web",
    state: { since: null, seen: [] },
    releases
  };

  it("are the released versions' up to the app's, the next one's in the staging app only", () => {
    expect(duePreviews(base)).toEqual(["settings-search"]);
    expect(duePreviews({ ...base, info: { variant: "staging", version: "3.2.0" } })).toEqual([
      "promotion",
      "settings-search"
    ]);
    // A version newer than the app: never.
    expect(duePreviews({ ...base, info: { variant: "production", version: "3.1.5" } })).toEqual([]);
    // An app whose version is no number: every released version.
    expect(duePreviews({ ...base, info: { variant: "development", version: "unknown" } })).toEqual([
      "settings-search"
    ]);
  });

  it("follow their version, the latest first, each in its file's order", () => {
    const order = duePreviews({
      ...base,
      info: { variant: "staging", version: "3.2.0" },
      releases: { "3.1.0": ["promotion"], next: [], "3.2.0": ["settings-search"] }
    });
    expect(order).toEqual(["settings-search", "promotion"]);
    expect(
      duePreviews({ ...base, releases: { "3.2.0": ["settings-search", "promotion"] } })
    ).toEqual(["settings-search", "promotion"]);
  });

  it("are for their audiences only", () => {
    expect(duePreviews({ ...base, audience: "cardHolder" })).toEqual([]);
  });

  it("are where their feature exists: layouts, platforms, and their combinations", () => {
    const registry = PREVIEWS as unknown as Record<string, unknown>;
    const kept = registry["settings-search"];
    try {
      registry["settings-search"] = {
        audiences: ["owner", "cardHolder"],
        layouts: ["mobile"],
        platforms: ["ios", "android"]
      };
      expect(duePreviews(base)).toEqual([]);
      expect(duePreviews({ ...base, layout: "mobile" })).toEqual([]);
      expect(duePreviews({ ...base, layout: "mobile", platform: "ios" })).toEqual([
        "settings-search"
      ]);
      expect(
        duePreviews({ ...base, layout: "mobile", platform: "android", audience: "cardHolder" })
      ).toEqual(["settings-search"]);
      expect(duePreviews({ ...base, layout: "desktop", platform: "android" })).toEqual([]);
      // Its feature missing from this build or device.
      registry["settings-search"] = { audiences: ["owner"], available: () => false };
      expect(duePreviews(base)).toEqual([]);
      registry["settings-search"] = { audiences: ["owner"], available: () => true };
      expect(duePreviews(base)).toEqual(["settings-search"]);
    } finally {
      registry["settings-search"] = kept;
    }
  });

  // Bank cards are taken on a phone whose build has Stripe's SDK and, on an iPhone, Apple's grant
  // (tapToPayUnavailable).
  it("tell bank card payments on the phones that can take them only", () => {
    const { OS, Version } = Platform;
    const phone: DueOptions = {
      ...base,
      layout: "mobile",
      platform: "android",
      releases: { "3.2.0": ["bank-card"] }
    };
    try {
      Platform.OS = "android";
      Object.defineProperty(Platform, "Version", { value: 34, configurable: true });
      installStripeTerminal();
      expect(duePreviews(phone)).toEqual(["bank-card"]);
      expect(duePreviews({ ...phone, layout: "desktop" })).toEqual([]);
      expect(duePreviews({ ...phone, platform: "web" })).toEqual([]);
      expect(duePreviews({ ...phone, audience: "cardHolder" })).toEqual([]);
      uninstallStripeTerminal();
      expect(duePreviews(phone)).toEqual([]);
    } finally {
      Platform.OS = OS;
      Object.defineProperty(Platform, "Version", { value: Version, configurable: true });
      uninstallStripeTerminal();
    }
  });

  it("are not seen, on any device of the account", () => {
    expect(duePreviews({ ...base, state: { since: null, seen: ["settings-search"] } })).toEqual([]);
  });

  it("are new to the account: none of its version nor earlier, the next one's always", () => {
    const staging = { variant: "staging", version: "3.2.0" };
    const at = (since: string | null) =>
      duePreviews({ ...base, info: staging, state: { since, seen: [] } });
    expect(at("3.2.0")).toEqual(["promotion"]);
    expect(at("3.1.0")).toEqual(["promotion", "settings-search"]);
    expect(at(null)).toEqual(["promotion", "settings-search"]);
  });

  it("are every one this device may show, however many (usePreviews shows MAX_PREVIEWS)", () => {
    const many = Array.from({ length: 7 }, (_, i) => `x${i}`);
    const registry = PREVIEWS as unknown as Record<string, unknown>;
    try {
      for (const id of many) registry[id] = { audiences: ["owner"] };
      registry.x0 = { audiences: ["cardHolder"] };
      const due = duePreviews({ ...base, releases: { "3.2.0": many } });
      expect(due).toEqual(["x1", "x2", "x3", "x4", "x5", "x6"]);
    } finally {
      for (const id of many) delete registry[id];
    }
  });

  it("skip an id this app does not know (a newer app's)", () => {
    expect(
      duePreviews({ ...base, info: { variant: "production", version: "3.1.0" }, releases })
    ).toEqual([]);
  });
});

/** BIP-39 test mnemonic (all-zero entropy), never a real wallet's. */
const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const team = deriveTeamKeys(encodeWalletSecret({ mnemonic: MNEMONIC }));
const keys = deriveFeaturePreviewKeys(team);

describe("the record of the previews seen", () => {
  it("has keys of its own, derived from the team's root: never change them", () => {
    const derive = (info: string) =>
      hkdf(sha256, team.root, utf8ToBytes("sattle.me/team"), utf8ToBytes(info), 32);
    expect(keys.nostr.secretKey).toEqual(derive("feature-previews/author/v1"));
    expect(keys.nostr.publicKey).toBe(
      bytesToHex(schnorr.getPublicKey(derive("feature-previews/author/v1")))
    );
    expect(keys.encryptionKey).toEqual(derive("feature-previews/encryption-key/v1"));
    expect(keys.address).toBe(bytesToHex(derive("feature-previews/address/v1")));
    expect(featurePreviewsFilter(keys)).toEqual({
      kinds: [RECORD_KIND],
      authors: [keys.nostr.publicKey],
      "#d": [keys.address]
    });
  });

  it("reads back as written, sealed at its opaque address", () => {
    const record = { since: "3.2.0", seen: ["promotion"], updatedAt: 1_800_000_000 };
    const event = featurePreviewsEvent(keys, record);
    expect(event.created_at).toBe(record.updatedAt);
    expect(event.tags).toContainEqual(["d", keys.address]);
    expect(event.content).not.toContain("promotion");
    const read = featurePreviewsOf(keys, new Map([["wss://a", [event]]]));
    expect(read).toEqual({
      known: { since: "3.2.0", seen: ["promotion"] },
      newer: false,
      newestAt: record.updatedAt,
      copies: new Map([["wss://a", { since: "3.2.0", seen: ["promotion"] }]])
    });
  });

  it("unites every copy: ids of all, `since` of the newest copy that has one", () => {
    const older = featurePreviewsEvent(keys, {
      since: "3.1.0",
      seen: ["promotion", "from-a-newer-app"],
      updatedAt: 100
    });
    const newer = featurePreviewsEvent(keys, {
      since: null,
      seen: ["settings-search"],
      updatedAt: 200
    });
    const read = featurePreviewsOf(
      keys,
      new Map([
        ["wss://a", [older]],
        ["wss://b", [newer]],
        ["wss://c", []]
      ])
    );
    expect(read.known).toEqual({
      since: "3.1.0",
      seen: ["settings-search", "promotion", "from-a-newer-app"]
    });
    expect(read.newestAt).toBe(200);
    expect(read.copies.get("wss://c")).toBeNull();
  });

  it("ignores a damaged copy, another author's, or one dated apart from its value", () => {
    const good = featurePreviewsEvent(keys, { since: null, seen: ["promotion"], updatedAt: 100 });
    const other = deriveFeaturePreviewKeys(
      deriveTeamKeys(
        encodeWalletSecret({ mnemonic: "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong" })
      )
    );
    const foreign = featurePreviewsEvent(
      { ...other, encryptionKey: keys.encryptionKey, address: keys.address },
      { since: null, seen: ["settings-search"], updatedAt: 100 }
    );
    const misdated = sealRecord({
      type: "feature-previews",
      value: { version: 1, since: null, seen: ["settings-search"], updatedAt: 99 },
      signer: keys.nostr.secretKey,
      encryptionKey: keys.encryptionKey,
      address: keys.address,
      createdAt: 100
    });
    const read = featurePreviewsOf(
      keys,
      new Map([["wss://a", [good, foreign, misdated, { kind: 1 }, "junk"]]])
    );
    expect(read.known).toEqual({ since: null, seen: ["promotion"] });
    expect(read.newer).toBe(false);
  });

  it("tells a copy of a newer format, never read as nothing", () => {
    const newer = sealRecord({
      type: "feature-previews",
      value: { version: FEATURE_PREVIEWS_VERSION + 1, seen: {}, updatedAt: 300 },
      signer: keys.nostr.secretKey,
      encryptionKey: keys.encryptionKey,
      address: keys.address,
      createdAt: 300
    });
    const read = featurePreviewsOf(keys, new Map([["wss://a", [newer]]]));
    expect(read).toMatchObject({ known: null, newer: true, newestAt: 300 });
    expect(() => parseFeaturePreviews({ version: 2 })).toThrow(NewerRecordError);
  });

  it("checks its value whole", () => {
    const valid = { version: 1, since: "3.0.0", seen: ["promotion"], updatedAt: 1 };
    expect(parseFeaturePreviews(valid)).toEqual({
      since: "3.0.0",
      seen: ["promotion"],
      updatedAt: 1
    });
    for (const broken of [
      { ...valid, version: 0 },
      { ...valid, since: "v3.0.0" },
      { ...valid, since: "next" },
      { ...valid, seen: ["Promotion"] },
      { ...valid, seen: "promotion" },
      { ...valid, seen: Array.from({ length: MAX_SEEN + 1 }, (_, i) => `p${i}`) },
      { ...valid, updatedAt: -1 },
      { ...valid, updatedAt: 1.5 },
      [valid],
      null
    ]) {
      expect(parseFeaturePreviews(broken)).toBeNull();
    }
  });

  it("keeps MAX_SEEN ids, the latest", () => {
    const many = Array.from({ length: MAX_SEEN + 4 }, (_, i) => `p${i}`);
    const merged = mergeKnown(
      { since: null, seen: many.slice(0, 200) },
      { since: "3.0.0", seen: many }
    );
    expect(merged.seen).toHaveLength(MAX_SEEN);
    expect(merged.seen.at(-1)).toBe(`p${MAX_SEEN + 3}`);
    expect(merged.since).toBe("3.0.0");
    expect(holdsAll({ since: "3.0.0", seen: many }, { since: null, seen: ["p1"] })).toBe(true);
    expect(holdsAll({ since: null, seen: many }, { since: "3.0.0", seen: [] })).toBe(false);
  });
});

describe("the device's copy of the previews seen", () => {
  it("keeps its name and format", () => {
    expect(FEATURE_PREVIEWS_KEY).toBe("feature-previews");
    const text = serializePreviews({ since: "3.2.0", seen: ["promotion"] });
    expect(text).toBe('{"version":1,"since":"3.2.0","seen":["promotion"]}');
    expect(parseStoredPreviews(text)).toEqual({ since: "3.2.0", seen: ["promotion"] });
    expect(parseStoredPreviews(null)).toBeNull();
  });

  it("reads anything else as foreign: another version's, damaged", () => {
    for (const text of [
      '{"version":2,"since":null,"seen":[]}',
      '{"version":1,"since":"soon","seen":[]}',
      '{"version":1,"since":null,"seen":[1]}',
      '{"version":1,"since":null}',
      "not json",
      "null"
    ]) {
      expect(parseStoredPreviews(text)).toBe("foreign");
    }
  });
});
