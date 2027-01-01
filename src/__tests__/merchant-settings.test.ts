import { MAX_SAVED_MEMBERSHIPS } from "@/config/profiles";
import {
  FORMER_SPLITS_MAX,
  MAX_FORMER_ADDRESS_METADATA,
  MAX_LEGACY_TRANSFERS,
  NewerSettingsFormatError,
  SPLIT_RELEASES_MAX,
  businessName,
  fullLogoViews,
  initialSettings,
  isMerchantSettings,
  parseMerchantSettings,
  shownFullLogoOnDark,
  splitAt,
  touchSettings,
  wereConverted,
  type MerchantSettings
} from "@/lib/settings/merchant";
import { imageViewOf } from "@/lib/media/image";
import { DEFAULT_RELAYS } from "@/config/relays";
import { MAX_OWNER_DEVICES } from "@/config/team";
import { loadMerchantSettings, saveMerchantSettings } from "@/lib/settings/store";

import type * as FileSystemFake from "../../jest/expo-file-system";
import { fakeStripeKey } from "../../jest/stripe-keys";

// The in-memory expo-file-system of jest.setup.ts.
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");

// Wallet ids: the public keys of the private keys 2 and 3, well-known test values.
const WALLET = "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";
const OTHER_WALLET = "02f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9";
const SETTINGS_DIR =
  "file:///data/user/0/ch.swissbitcoinpay.checkout.staging/files/merchant-settings";

const allBitcoin: MerchantSettings = {
  version: 27,
  supportEmail: "",
  supportWebsite: "",
  formerSplits: [],
  saleMode: "auto",
  splitReleases: [],
  withCards: false,
  memberships: [],
  bankCard: null,
  bankCardLinks: false,
  domain: null,
  fullLogo: null,
  fullLogoOnDark: null,
  passkeyUserHandle: null,
  recoveryCheck: { verifiedAt: null, dueSince: null },
  bitcoinNode: null,
  productLookup: true,
  splitSince: 1790000000,
  legacyTransfers: [],
  businessAddress: null,
  companyNumber: "",
  vatNumber: "",
  vatRate: null,
  onchainTolerance: 0,
  formerAddressMetadata: [],
  updatedAt: 1790000000,
  signUp: "done",
  businessName: "Merchant 9EE5",
  usage: "merchant",
  bitcoinPercent: 100,
  payoutCurrency: "CHF",
  displayCurrency: "CHF",
  detectedCountry: "CH",
  payoutAccountId: null,
  onchainPayments: true,
  relays: [...DEFAULT_RELAYS],
  devices: [],
  logo: null
};

/** A Mt Pelerin bank account's id (`beneficiary_id`), fictitious. */
const ACCOUNT_ID = "64a0c0de0000000000000004";

const halfFiat: MerchantSettings = {
  ...allBitcoin,
  bitcoinPercent: 50,
  payoutAccountId: ACCOUNT_ID
};

/** `settings` as a format before 27 wrote them: no contact for the customers. */
function before27({
  supportEmail: _email,
  supportWebsite: _website,
  ...settings
}: MerchantSettings): Omit<MerchantSettings, "supportEmail" | "supportWebsite"> {
  return settings;
}

/** `settings` as a format before 26 wrote them: no former share, sale mode nor release. */
function before26(settings: MerchantSettings) {
  const {
    formerSplits: _former,
    saleMode: _mode,
    splitReleases: _releases,
    ...rest
  } = before27(settings);
  return rest;
}

/** halfFiat read back from there: how it is sold is asked once, what was left unsold stays. */
const halfFiat26: MerchantSettings = {
  ...halfFiat,
  saleMode: "unset",
  splitReleases: [{ since: 0, through: halfFiat.splitSince, at: halfFiat.splitSince }]
};
const allBitcoin26: MerchantSettings = {
  ...allBitcoin,
  splitReleases: halfFiat26.splitReleases
};

/**
 * The bank details formats 12 to 17 kept (format 13 to 17's holder; format 12 said it otherwise).
 * Clearly fake details: the IBAN is the example of the Swiss IBAN documentation.
 */
const BANK_17 = {
  country: "CH",
  iban: "CH9300762011623852957",
  holder: { kind: "company", name: "Fine Bakery LLC" },
  address: "1 Bourg Street",
  postalCode: "1003",
  city: "Lausanne",
  addressComplement: null,
  transferReference: "SATTLEME"
};

/**
 * `settings` as a format before 18 wrote them: their bank details, no Mt Pelerin account's id;
 * read back, the details are dropped and the account is to choose again (`expected`).
 */
function before18(settings: MerchantSettings): {
  value: Omit<
    MerchantSettings,
    | "payoutAccountId"
    | "passkeyUserHandle"
    | "fullLogo"
    | "fullLogoOnDark"
    | "domain"
    | "withCards"
    | "memberships"
    | "bankCard"
    | "bankCardLinks"
    | "formerSplits"
    | "saleMode"
    | "splitReleases"
    | "supportEmail"
    | "supportWebsite"
    | "version"
  > & {
    version: number;
    bank: unknown;
  };
  expected: MerchantSettings;
} {
  const {
    payoutAccountId: _id,
    passkeyUserHandle: _handle,
    fullLogo: _logo,
    fullLogoOnDark: _onDark,
    domain: _domain,
    withCards: _cards,
    memberships: _memberships,
    bankCard: _bankCard,
    bankCardLinks: _links,
    ...rest
  } = before26(settings);
  return {
    value: { ...rest, bank: settings.bitcoinPercent < 100 ? BANK_17 : null },
    expected: {
      ...settings,
      saleMode: settings.bitcoinPercent < 100 ? "unset" : "auto",
      splitReleases: halfFiat26.splitReleases,
      payoutAccountId: null,
      passkeyUserHandle: null,
      domain: null,
      withCards: false,
      memberships: [],
      bankCard: null,
      bankCardLinks: false
    }
  };
}

beforeEach(() => fileSystem.resetFileSystem());

describe("businessName", () => {
  it("adds the last 4 hex digits of the wallet id, uppercased", () => {
    expect(businessName("Merchant", WALLET)).toBe("Merchant 9EE5");
    expect(businessName("Merchant", OTHER_WALLET)).toBe("Merchant 36F9");
  });
});

/** The metadata breez.tips served for the address under its generated name. */
const FORMER =
  '[["text/plain","Merchant 9EE5"],["text/identifier","sattleme02c6047f94@breez.tips"]]';

describe("isMerchantSettings", () => {
  it("accepts complete settings", () => {
    expect(isMerchantSettings(allBitcoin)).toBe(true);
    expect(isMerchantSettings(halfFiat)).toBe(true);
  });

  it("accepts the state of each step of an unfinished sign-up, without bank details", () => {
    const created = initialSettings(
      {
        businessName: "Merchant 9EE5",
        payoutCurrency: "CHF",
        detectedCountry: null,
        relays: ["wss://relay.example.ch"],
        passkeyUserHandle: null
      },
      1790000000123
    );
    expect(created).toEqual({
      version: 27,
      supportEmail: "",
      supportWebsite: "",
      formerSplits: [],
      saleMode: "auto",
      splitReleases: [],
      withCards: false,
      memberships: [],
      bankCard: null,
      bankCardLinks: false,
      domain: null,
      fullLogo: null,
      fullLogoOnDark: null,
      passkeyUserHandle: null,
      recoveryCheck: { verifiedAt: null, dueSince: null },
      bitcoinNode: null,
      productLookup: true,
      splitSince: 1790000000,
      legacyTransfers: [],
      businessAddress: null,
      companyNumber: "",
      vatNumber: "",
      vatRate: null,
      onchainTolerance: 0,
      formerAddressMetadata: [],
      updatedAt: 1790000000,
      signUp: "usage",
      businessName: "Merchant 9EE5",
      usage: null,
      bitcoinPercent: 100,
      payoutCurrency: "CHF",
      displayCurrency: "CHF",
      detectedCountry: null,
      payoutAccountId: null,
      onchainPayments: true,
      relays: ["wss://relay.example.ch"],
      devices: [],
      logo: null
    });
    expect(isMerchantSettings(created)).toBe(true);
    const merchant = { ...created, usage: "merchant" } as const;
    expect(isMerchantSettings({ ...merchant, signUp: "split" })).toBe(true);
    expect(isMerchantSettings({ ...merchant, signUp: "bank", bitcoinPercent: 50 })).toBe(true);
    expect(isMerchantSettings({ ...created, signUp: "card", usage: "card" })).toBe(true);

    // The step follows the path of the usage chosen.
    expect(isMerchantSettings({ ...created, signUp: "split" })).toBe(false);
    expect(isMerchantSettings({ ...created, signUp: "card", usage: "merchant" })).toBe(false);
    // The bank details step only comes with a fiat share.
    expect(isMerchantSettings({ ...merchant, signUp: "bank" })).toBe(false);
    // The bank account is only saved when the sign-up ends.
    expect(isMerchantSettings({ ...halfFiat, signUp: "bank" })).toBe(false);
    // The card path ends once the card is paired (format 11); its holder may choose a split in
    // "Settings" later, under the same rule as a merchant.
    expect(isMerchantSettings({ ...allBitcoin, usage: "card" })).toBe(true);
    expect(isMerchantSettings({ ...halfFiat, usage: "card" })).toBe(true);
    expect(isMerchantSettings({ ...halfFiat, usage: "card", bitcoinPercent: 100 })).toBe(false);
    expect(isMerchantSettings({ ...allBitcoin, usage: null })).toBe(false);
    expect(isMerchantSettings({ ...allBitcoin, signUp: "welcome" })).toBe(false);
  });

  it("keeps a Mt Pelerin bank account's id only, and only with a fiat share", () => {
    // At 100 % bitcoin, none.
    expect(isMerchantSettings({ ...halfFiat, bitcoinPercent: 100 })).toBe(false);
    // With a fiat share, none only for an account of format 17 (its account to choose again).
    expect(isMerchantSettings({ ...allBitcoin, bitcoinPercent: 99 })).toBe(true);
    expect(isMerchantSettings({ ...halfFiat, payoutAccountId: "a-1" })).toBe(true);
    for (const payoutAccountId of ["", "6adf 8ad9", "6adf/8ad9", "x".repeat(129), 42, undefined]) {
      expect(isMerchantSettings({ ...halfFiat, payoutAccountId })).toBe(false);
    }
    // Never a bank account's details: settings holding them,
    // were it null, are refused, so never written nor read.
    expect(isMerchantSettings({ ...halfFiat, bank: BANK_17 })).toBe(false);
    expect(isMerchantSettings({ ...allBitcoin, bank: null })).toBe(false);
  });

  it("rejects a share that is not an integer percentage, or malformed codes", () => {
    for (const bitcoinPercent of [-1, 101, 50.5, Number.NaN]) {
      expect(isMerchantSettings({ ...halfFiat, bitcoinPercent })).toBe(false);
    }
    expect(isMerchantSettings({ ...allBitcoin, payoutCurrency: "chf" })).toBe(false);
    expect(isMerchantSettings({ ...allBitcoin, displayCurrency: undefined })).toBe(false);
    expect(isMerchantSettings({ ...allBitcoin, businessName: "" })).toBe(false);
    expect(isMerchantSettings({ ...allBitcoin, version: 1 })).toBe(false);
    expect(isMerchantSettings({ ...allBitcoin, detectedCountry: "che" })).toBe(false);
    for (const updatedAt of [-1, 1.5, "1790000000", undefined]) {
      expect(isMerchantSettings({ ...allBitcoin, updatedAt })).toBe(false);
    }
    expect(isMerchantSettings(null)).toBe(false);
  });
});

describe("touchSettings", () => {
  it("dates the change, always after the previous one", () => {
    expect(touchSettings(allBitcoin, { bitcoinPercent: 80 }, 1790000100999)).toMatchObject({
      bitcoinPercent: 80,
      updatedAt: 1790000100
    });
    // A clock behind the previous change, or two changes in the same second.
    expect(touchSettings(allBitcoin, {}, 1700000000000).updatedAt).toBe(1790000001);
    expect(touchSettings(allBitcoin, {}, 1790000000500).updatedAt).toBe(1790000001);
  });
});

describe("parseMerchantSettings", () => {
  it("reads the settings of the current format only", () => {
    expect(parseMerchantSettings(halfFiat)).toEqual(halfFiat);
    expect(parseMerchantSettings("settings")).toBeNull();
    expect(parseMerchantSettings(null)).toBeNull();
    // A format before 12 is not converted (no data of before is kept): its settings are invalid,
    // even holding every field of the current format.
    for (const version of [1, 2, 10, 11]) {
      expect(parseMerchantSettings({ ...halfFiat, version })).toBeNull();
    }
    const { formerAddressMetadata: _former, ...v11 } = { ...halfFiat, version: 11 };
    expect(parseMerchantSettings(v11)).toBeNull();
    // A newer one still throws: it is never replaced.
    expect(() => parseMerchantSettings({ ...v11, version: 28 })).toThrow(NewerSettingsFormatError);
  });

  it("keeps the former metadata of the address only as the payee's metadata, each once", () => {
    const other =
      '[["text/plain","Fine Bakery"],["text/identifier","sattleme02c6047f94@breez.tips"]]';
    expect(isMerchantSettings({ ...halfFiat, formerAddressMetadata: [FORMER, other] })).toBe(true);
    for (const formerAddressMetadata of [
      [FORMER, FORMER],
      ["not metadata"],
      ['[["text/plain","A"]]'],
      [42],
      FORMER,
      Array.from({ length: MAX_FORMER_ADDRESS_METADATA + 1 }, (_, index) =>
        JSON.stringify([
          ["text/plain", `Name ${index}`],
          ["text/identifier", "sattleme02c6047f94@breez.tips"]
        ])
      ),
      [`[["text/plain","${"x".repeat(2100)}"],["text/identifier","a@b.example"]]`]
    ]) {
      expect(isMerchantSettings({ ...halfFiat, formerAddressMetadata })).toBe(false);
    }
  });

  it("checks the on-chain tolerance: basis points from 0 to 10 %", () => {
    for (const onchainTolerance of [0, 10, 250, 500, 1000]) {
      expect(isMerchantSettings({ ...halfFiat, onchainTolerance })).toBe(true);
    }
    for (const onchainTolerance of [-1, 1001, 10_000, 2.5, "500", null, undefined]) {
      expect(isMerchantSettings({ ...halfFiat, onchainTolerance })).toBe(false);
    }
  });

  it("checks the VAT rate: none (the country's), or basis points from 0 to 100 %", () => {
    for (const vatRate of [null, 0, 260, 810, 2550, 10_000]) {
      expect(isMerchantSettings({ ...halfFiat, vatRate })).toBe(true);
    }
    for (const vatRate of [-1, 8.1, 10_001, "810", undefined]) {
      expect(isMerchantSettings({ ...halfFiat, vatRate })).toBe(false);
    }
  });

  it("checks the relays, the owner's devices and the logo", () => {
    const own = { ...halfFiat, relays: ["wss://relay.bakery.example"] };
    expect(isMerchantSettings(own)).toBe(true);
    expect(isMerchantSettings({ ...halfFiat, relays: [] })).toBe(false);
    expect(isMerchantSettings({ ...halfFiat, relays: ["https://relay.bakery.example"] })).toBe(
      false
    );
    const device = { id: "a".repeat(32), addedAt: 1790000000 };
    expect(isMerchantSettings({ ...halfFiat, devices: [device] })).toBe(true);
    expect(isMerchantSettings({ ...halfFiat, devices: [device, device] })).toBe(false);
    expect(isMerchantSettings({ ...halfFiat, devices: [{ ...device, id: "xyz" }] })).toBe(false);
    expect(isMerchantSettings({ ...halfFiat, devices: undefined })).toBe(false);
    const many = Array.from({ length: MAX_OWNER_DEVICES + 1 }, (_, index) => ({
      ...device,
      id: index.toString(16).padStart(32, "0")
    }));
    expect(isMerchantSettings({ ...halfFiat, devices: many.slice(1) })).toBe(true);
    expect(isMerchantSettings({ ...halfFiat, devices: many })).toBe(false);
    const logo = { key: "ab".repeat(32), hash: "cd".repeat(32) };
    expect(isMerchantSettings({ ...halfFiat, logo })).toBe(true);
    expect(isMerchantSettings({ ...halfFiat, logo: { key: "ab", hash: "cd" } })).toBe(false);
  });

  it("keeps on-chain payments as saved", () => {
    expect(parseMerchantSettings({ ...halfFiat, onchainPayments: false })).toEqual({
      ...halfFiat,
      onchainPayments: false
    });
  });

  it("refuses settings of a newer format", () => {
    expect(() => parseMerchantSettings({ ...halfFiat, version: 28 })).toThrow(
      NewerSettingsFormatError
    );
  });

  it("keeps the passkey's user handle as 1 to 64 bytes in lowercase hex, or nothing", () => {
    // Fictitious handles: the Breez SDK draws 16 random bytes.
    for (const passkeyUserHandle of [
      null,
      "00",
      "0f1e2d3c4b5a69788796a5b4c3d2e1f0",
      "ab".repeat(64)
    ]) {
      expect(parseMerchantSettings({ ...halfFiat, passkeyUserHandle })).toEqual({
        ...halfFiat,
        passkeyUserHandle
      });
    }
    for (const passkeyUserHandle of [
      undefined,
      "",
      "0",
      "0F1E",
      "0g",
      " 00",
      "ab".repeat(65),
      42,
      [0, 1]
    ]) {
      expect(isMerchantSettings({ ...halfFiat, passkeyUserHandle })).toBe(false);
    }
    const { passkeyUserHandle: _handle, ...without } = halfFiat;
    expect(isMerchantSettings(without)).toBe(false);
  });

  it("reads format 26: no contact for the customers", () => {
    const v26 = { ...before27(halfFiat), version: 26 };
    expect(parseMerchantSettings(v26)).toEqual(halfFiat);
    // Its date kept: the newest copy still wins.
    expect(parseMerchantSettings(v26)?.updatedAt).toBe(halfFiat.updatedAt);
    // Format 26 holding a field of format 27: not a file format 26 ever wrote, refused.
    expect(parseMerchantSettings({ ...v26, supportEmail: "" })).toBeNull();
    expect(parseMerchantSettings({ ...v26, supportWebsite: "" })).toBeNull();
  });

  it("keeps the contact for the customers in its one spelling, each part without the other", () => {
    for (const contact of [
      { supportEmail: "contact@maboutique.ch" },
      { supportWebsite: "https://maboutique.ch" },
      { supportEmail: "contact@maboutique.ch", supportWebsite: "https://maboutique.ch/aide" }
    ]) {
      const settings = { ...halfFiat, ...contact };
      expect(parseMerchantSettings(settings)).toEqual(settings);
    }
    for (const invalid of [
      { supportEmail: undefined },
      { supportEmail: null },
      { supportEmail: "maboutique.ch" },
      { supportEmail: " contact@maboutique.ch" },
      { supportWebsite: undefined },
      { supportWebsite: "maboutique.ch" },
      { supportWebsite: "http://maboutique.ch" }
    ]) {
      expect(isMerchantSettings({ ...halfFiat, ...invalid })).toBe(false);
    }
  });

  it("reads format 25: the sale mode asked for a share to convert, what was unsold released", () => {
    const v25 = { ...before26(halfFiat), version: 25 };
    const read = parseMerchantSettings(v25)!;
    expect(read).toEqual(halfFiat26);
    expect(wereConverted(read)).toBe(true);
    expect(wereConverted(parseMerchantSettings(halfFiat)!)).toBe(false);
    expect(parseMerchantSettings({ ...before26(allBitcoin), version: 25 })).toEqual(allBitcoin26);
    // A sign-up under way, or a card holder's account, had nothing to sell.
    for (const none of [
      { ...v25, signUp: "bank", payoutAccountId: null },
      { ...before26(allBitcoin), version: 25, usage: "card" }
    ]) {
      expect(parseMerchantSettings(none)).toMatchObject({
        saleMode: "auto",
        splitReleases: []
      });
    }
    // Format 25 holding a field of format 26: not a file format 25 ever wrote, refused.
    expect(parseMerchantSettings({ ...v25, formerSplits: [] })).toBeNull();
    expect(parseMerchantSettings({ ...v25, saleMode: "auto" })).toBeNull();
    expect(parseMerchantSettings({ ...v25, splitReleases: [] })).toBeNull();
  });

  it("keeps a merchant's former shares, the split's start never going back", () => {
    const first = touchSettings(halfFiat, { bitcoinPercent: 80 }, 1_795_000_000_000);
    expect(first).toMatchObject({
      bitcoinPercent: 80,
      splitSince: 1_795_000_000,
      formerSplits: [{ since: 1_790_000_000, bitcoinPercent: 50 }]
    });
    // A clock behind the last change: one second after it.
    const second = touchSettings(first, { bitcoinPercent: 20 }, 1_792_000_000_000);
    expect(second.splitSince).toBe(1_795_000_001);
    expect(second.formerSplits).toHaveLength(2);
    expect(isMerchantSettings(second)).toBe(true);
    // The same share, or another change: nothing to keep.
    expect(touchSettings(second, { bitcoinPercent: 20 }).formerSplits).toBe(second.formerSplits);
    expect(touchSettings(second, { businessName: "Bakery" }).splitSince).toBe(second.splitSince);
    // During the sign-up, nothing was received yet.
    expect(
      touchSettings({ ...halfFiat, signUp: "bank" }, { bitcoinPercent: 80 }).formerSplits
    ).toEqual([]);
    let many = halfFiat;
    for (let change = 0; change < FORMER_SPLITS_MAX + 5; change += 1) {
      many = touchSettings(many, { bitcoinPercent: change % 2 ? 50 : 60 }, 1_795_000_000_000);
    }
    expect(many.formerSplits).toHaveLength(FORMER_SPLITS_MAX);
    expect(many.formerSplits[0]!.since).toBeGreaterThan(halfFiat.splitSince);
    expect(isMerchantSettings(many)).toBe(true);
  });

  it("gives the share of a payment's time, its first second the former one's", () => {
    const splits = {
      bitcoinPercent: 20,
      splitSince: 3_000,
      formerSplits: [
        { since: 1_000, bitcoinPercent: 50 },
        { since: 2_000, bitcoinPercent: 80 }
      ]
    };
    expect(
      [500, 1_000, 1_001, 2_000, 2_001, 3_000, 3_001].map((at) => splitAt(splits, at))
    ).toEqual([50, 50, 50, 50, 80, 80, 20]);
    expect(splitAt({ ...splits, formerSplits: [] }, 10)).toBe(20);
  });

  it("checks the former shares, the sale mode and the releases", () => {
    const since = halfFiat.splitSince;
    for (const valid of [
      { formerSplits: [{ since: 1, bitcoinPercent: 0 }] },
      { saleMode: "manual" },
      { splitReleases: [{ since: 0, through: 10, at: 10 }] },
      {
        splitReleases: [
          { since: 0, through: 10, at: 12 },
          { since: 10, through: 20, at: 20 }
        ]
      }
    ]) {
      expect(isMerchantSettings({ ...halfFiat, ...valid })).toBe(true);
    }
    for (const invalid of [
      { formerSplits: undefined },
      { formerSplits: [{ since, bitcoinPercent: 50 }] },
      { formerSplits: [{ since: 1, bitcoinPercent: 101 }] },
      { formerSplits: [{ since: 1, bitcoinPercent: 1.5 }] },
      {
        formerSplits: [
          { since: 2, bitcoinPercent: 50 },
          { since: 2, bitcoinPercent: 60 }
        ]
      },
      {
        formerSplits: Array.from({ length: FORMER_SPLITS_MAX + 1 }, (_, index) => ({
          since: index,
          bitcoinPercent: 50
        }))
      },
      { saleMode: undefined },
      { saleMode: "never" },
      { splitReleases: undefined },
      { splitReleases: [{ since: 10, through: 10, at: 10 }] },
      { splitReleases: [{ since: 0, through: 10, at: 9 }] },
      {
        splitReleases: [
          { since: 0, through: 10, at: 10 },
          { since: 9, through: 20, at: 20 }
        ]
      },
      {
        splitReleases: Array.from({ length: SPLIT_RELEASES_MAX + 1 }, (_, index) => ({
          since: index,
          through: index + 1,
          at: 1_000
        }))
      }
    ]) {
      expect(isMerchantSettings({ ...halfFiat, ...invalid })).toBe(false);
    }
  });

  it("reads format 24: no bank card on the payment links", () => {
    const { bankCardLinks: _links, ...v24 } = { ...before26(halfFiat), version: 24 };
    expect(parseMerchantSettings(v24)).toEqual(halfFiat26);
    expect(parseMerchantSettings(v24)?.updatedAt).toBe(halfFiat.updatedAt);
    // Format 24 holding a field of format 25: not a file format 24 ever wrote, refused.
    expect(parseMerchantSettings({ ...v24, bankCardLinks: false })).toBeNull();
  });

  it("reads format 23: Stripe not linked", () => {
    const {
      bankCard: _bankCard,
      bankCardLinks: _links,
      ...v23
    } = { ...before26(halfFiat), version: 23 };
    expect(parseMerchantSettings(v23)).toEqual(halfFiat26);
    // Its date kept: the newest copy still wins (and a backup's date is its event's).
    expect(parseMerchantSettings(v23)?.updatedAt).toBe(halfFiat.updatedAt);
    // Format 23 holding a field of format 24: not a file format 23 ever wrote, refused.
    expect(parseMerchantSettings({ ...v23, bankCard: null })).toBeNull();
  });

  it("keeps a Stripe link whole: its key, location, country and team switch only", () => {
    const bankCard = {
      key: fakeStripeKey("rk", "live", "51Abcdefghijklmnop"),
      locationId: "tml_FakeLocation1",
      locationName: "Boulangerie du Lac",
      country: "CH",
      team: true
    };
    expect(isMerchantSettings({ ...halfFiat, bankCard })).toBe(true);
    expect(isMerchantSettings({ ...halfFiat, bankCard: { ...bankCard, team: false } })).toBe(true);
    // The payment links take a bank card only with Stripe linked.
    expect(isMerchantSettings({ ...halfFiat, bankCard, bankCardLinks: true })).toBe(true);
    expect(isMerchantSettings({ ...halfFiat, bankCardLinks: true })).toBe(false);
    expect(isMerchantSettings({ ...halfFiat, bankCard, bankCardLinks: "yes" })).toBe(false);
    for (const invalid of [
      { ...bankCard, key: fakeStripeKey("sk", "live", "51Abcdefghijklmnop") },
      { ...bankCard, key: fakeStripeKey("pk", "live", "51Abcdefghijklmnop") },
      { ...bankCard, locationId: "loc_1" },
      { ...bankCard, locationName: "" },
      { ...bankCard, country: "ch" },
      { ...bankCard, team: "yes" },
      { ...bankCard, extra: 1 },
      (({ team: _team, ...link }) => link)(bankCard)
    ]) {
      expect(isMerchantSettings({ ...halfFiat, bankCard: invalid })).toBe(false);
    }
    const { bankCard: _none, ...without } = halfFiat;
    expect(isMerchantSettings(without)).toBe(false);
  });

  it("reads format 22: no employee's profile kept", () => {
    const {
      memberships: _kept,
      bankCard: _bankCard,
      bankCardLinks: _links,
      ...v22
    } = { ...before26(halfFiat), version: 22 };
    expect(parseMerchantSettings(v22)).toEqual({ ...halfFiat26, memberships: [] });
    // Its date kept: the newest copy still wins (and a backup's date is its event's).
    expect(parseMerchantSettings(v22)?.updatedAt).toBe(halfFiat.updatedAt);
    // Format 22 holding a field of format 23: not a file format 22 ever wrote, refused.
    expect(parseMerchantSettings({ ...v22, memberships: [] })).toBeNull();
  });

  it("keeps an employee's profiles each whole, a team once, at most MAX_SAVED_MEMBERSHIPS", () => {
    const saved = {
      team: "a".repeat(64),
      secret: "b".repeat(64),
      name: "Sam",
      deviceId: "c".repeat(32),
      joinedAt: 1_790_000_000,
      businessName: "Café du Port",
      relays: ["wss://relay.example.ch"],
      holder: "d".repeat(32),
      savedAt: 1_790_000_100
    };
    expect(parseMerchantSettings({ ...halfFiat, memberships: [saved] })).toEqual({
      ...halfFiat,
      memberships: [saved]
    });
    // One joined before holders.
    expect(
      parseMerchantSettings({ ...halfFiat, memberships: [{ ...saved, holder: null }] })
    ).not.toBeNull();
    // A team twice, a field missing, one more, a secret that is not one, too many: refused.
    expect(parseMerchantSettings({ ...halfFiat, memberships: [saved, saved] })).toBeNull();
    const { holder: _holder, ...partial } = saved;
    expect(parseMerchantSettings({ ...halfFiat, memberships: [partial] })).toBeNull();
    expect(
      parseMerchantSettings({ ...halfFiat, memberships: [{ ...saved, extra: true }] })
    ).toBeNull();
    expect(
      parseMerchantSettings({ ...halfFiat, memberships: [{ ...saved, secret: "zz" }] })
    ).toBeNull();
    const many = Array.from({ length: MAX_SAVED_MEMBERSHIPS + 1 }, (_, index) => ({
      ...saved,
      team: index.toString(16).padStart(64, "0")
    }));
    expect(parseMerchantSettings({ ...halfFiat, memberships: many })).toBeNull();
    expect(
      parseMerchantSettings({ ...halfFiat, memberships: many.slice(0, MAX_SAVED_MEMBERSHIPS) })
    ).not.toBeNull();
  });

  it("reads format 21: no cards said to be held", () => {
    const {
      withCards: _cards,
      memberships: _memberships,
      bankCard: _bankCard,
      bankCardLinks: _links,
      ...v21
    } = { ...before26(halfFiat), version: 21 };
    expect(parseMerchantSettings(v21)).toEqual({ ...halfFiat26, withCards: false });
    // Its date kept: the newest copy still wins (and a backup's date is its event's).
    expect(parseMerchantSettings(v21)?.updatedAt).toBe(halfFiat.updatedAt);
    // Format 21 holding a field of format 22: not a file format 21 ever wrote, refused.
    expect(parseMerchantSettings({ ...v21, withCards: false })).toBeNull();
    expect(parseMerchantSettings({ ...v21, withCards: true })).toBeNull();
  });

  it("keeps whether cards are held as a boolean only", () => {
    expect(parseMerchantSettings({ ...halfFiat, withCards: true })).toEqual({
      ...halfFiat,
      withCards: true
    });
    for (const withCards of [undefined, null, "true", 1, 0, {}]) {
      expect(isMerchantSettings({ ...halfFiat, withCards })).toBe(false);
    }
    const { withCards: _cards, memberships: _memberships, ...without } = halfFiat;
    expect(isMerchantSettings(without)).toBe(false);
  });

  it("reads format 20: no verified domain", () => {
    const {
      domain: _domain,
      withCards: _cards,
      memberships: _memberships,
      bankCard: _bankCard,
      bankCardLinks: _links,
      ...v20
    } = { ...before26(halfFiat), version: 20 };
    expect(parseMerchantSettings(v20)).toEqual({ ...halfFiat26, domain: null });
    // Its date kept: the newest copy still wins (and a backup's date is its event's).
    expect(parseMerchantSettings(v20)?.updatedAt).toBe(halfFiat.updatedAt);
    // Format 20 holding a field of format 21: not a file format 20 ever wrote, refused.
    expect(parseMerchantSettings({ ...v20, domain: null })).toBeNull();
    expect(
      parseMerchantSettings({ ...v20, domain: { name: "example.ch", provenAt: null } })
    ).toBeNull();
  });

  it("keeps a domain as parseDomain gives it, with when its proof was first found", () => {
    const domain = { name: "cafedulac.ch", provenAt: null };
    expect(parseMerchantSettings({ ...halfFiat, domain })).toEqual({ ...halfFiat, domain });
    const proven = { name: "xn--caf-dma.ch", provenAt: 1790000100 };
    expect(isMerchantSettings({ ...halfFiat, domain: proven })).toBe(true);
    for (const invalid of [
      "cafedulac.ch",
      { name: "CafeDuLac.ch", provenAt: null },
      { name: "https://cafedulac.ch", provenAt: null },
      { name: "café.ch", provenAt: null },
      { name: "localhost", provenAt: null },
      { name: "cafedulac.ch", provenAt: -1 },
      { name: "cafedulac.ch", provenAt: 1.5 },
      { name: "cafedulac.ch" },
      { name: "cafedulac.ch", provenAt: null, verified: true }
    ]) {
      expect(isMerchantSettings({ ...halfFiat, domain: invalid })).toBe(false);
    }
    const { domain: _domain, ...without } = halfFiat;
    expect(isMerchantSettings(without)).toBe(false);
  });

  it("reads format 19: no full logo nor its light version", () => {
    const {
      fullLogo: _logo,
      fullLogoOnDark: _onDark,
      domain: _domain,
      withCards: _cards,
      memberships: _memberships,
      bankCard: _bankCard,
      bankCardLinks: _links,
      ...v19
    } = { ...before26(halfFiat), version: 19 };
    expect(parseMerchantSettings(v19)).toEqual(halfFiat26);
    // Its date kept: the newest copy still wins (and a backup's date is its event's).
    expect(parseMerchantSettings(v19)?.updatedAt).toBe(halfFiat.updatedAt);
    // Format 19 holding a field of format 20: not a file format 19 ever wrote, refused.
    expect(parseMerchantSettings({ ...v19, fullLogo: null })).toBeNull();
    expect(parseMerchantSettings({ ...v19, fullLogoOnDark: null })).toBeNull();
  });

  it("keeps the full logo and its light version as references, or none", () => {
    const logo = { key: "ab".repeat(32), hash: "cd".repeat(32) };
    const onDark = { key: "ef".repeat(32), hash: "01".repeat(32) };
    expect(parseMerchantSettings({ ...halfFiat, fullLogo: logo, fullLogoOnDark: onDark })).toEqual({
      ...halfFiat,
      fullLogo: logo,
      fullLogoOnDark: onDark
    });
    for (const value of [undefined, "ab", { key: "ab", hash: "cd" }, 42]) {
      expect(isMerchantSettings({ ...halfFiat, fullLogo: value })).toBe(false);
      expect(isMerchantSettings({ ...halfFiat, fullLogo: logo, fullLogoOnDark: value })).toBe(
        false
      );
    }
    // A light version without the logo is never written, but read it stays valid: never shown.
    const alone = { ...halfFiat, fullLogo: null, fullLogoOnDark: onDark };
    expect(parseMerchantSettings(alone)).toEqual(alone);
    expect(shownFullLogoOnDark(alone)).toBeNull();
    expect(shownFullLogoOnDark({ fullLogo: logo, fullLogoOnDark: onDark })).toEqual(onDark);
    // What the team, the links and the integrations get: views, never the references.
    const views = fullLogoViews({ fullLogo: logo, fullLogoOnDark: onDark });
    expect(views.fullLogo).toEqual(imageViewOf(logo));
    expect(views.fullLogoOnDark).toEqual(imageViewOf(onDark));
    expect(JSON.stringify(views)).not.toContain(logo.key);
    expect(fullLogoViews(alone)).toEqual({ fullLogo: null, fullLogoOnDark: null });
  });

  it("reads format 18: the passkey's user handle not known", () => {
    const {
      passkeyUserHandle: _handle,
      fullLogo: _logo,
      fullLogoOnDark: _onDark,
      domain: _domain,
      withCards: _cards,
      memberships: _memberships,
      bankCard: _bankCard,
      bankCardLinks: _links,
      ...v18
    } = { ...before26(halfFiat), version: 18 };
    expect(parseMerchantSettings(v18)).toEqual({ ...halfFiat26, passkeyUserHandle: null });
    // Its date kept: the newest copy still wins (and a backup's date is its event's).
    expect(parseMerchantSettings(v18)?.updatedAt).toBe(halfFiat.updatedAt);
    // Format 18 holding a field of format 19: not a file format 18 ever wrote, refused.
    expect(parseMerchantSettings({ ...v18, passkeyUserHandle: null })).toBeNull();
    expect(parseMerchantSettings({ ...v18, passkeyUserHandle: "00ff" })).toBeNull();
  });

  it("keeps the Bitcoin node only in its one spelling, and the product lookup as saved", () => {
    const node = { url: "http://192.168.1.20:3006", fallback: "mempool", payers: false } as const;
    expect(parseMerchantSettings({ ...halfFiat, bitcoinNode: node })).toEqual({
      ...halfFiat,
      bitcoinNode: node
    });
    expect(
      isMerchantSettings({
        ...halfFiat,
        bitcoinNode: { url: "https://mempool.example.ch/mempool", fallback: "none", payers: false }
      })
    ).toBe(true);
    expect(isMerchantSettings({ ...halfFiat, productLookup: false })).toBe(true);
    expect(
      isMerchantSettings({
        ...halfFiat,
        bitcoinNode: { url: "https://node.example.ch", fallback: "none", payers: true }
      })
    ).toBe(true);
    for (const bitcoinNode of [
      // Plain HTTP outside the local network: it would travel in clear.
      { url: "http://mempool.example.ch", fallback: "mempool", payers: false },
      // Another spelling of a valid address: never repaired.
      { url: "http://192.168.1.20:3006/", fallback: "mempool", payers: false },
      { url: "HTTP://192.168.1.20:3006", fallback: "mempool", payers: false },
      { url: "http://192.168.1.20:3006/api", fallback: "mempool", payers: false },
      { url: "https://localhost:3006", fallback: "mempool", payers: false },
      { url: "http://192.168.1.20:3006", fallback: "blockstream", payers: false },
      // Named to the payers' pages: HTTPS only, and said either way.
      { url: "http://192.168.1.20:3006", fallback: "none", payers: true },
      { url: "http://192.168.1.20:3006", fallback: "none" },
      { url: "http://192.168.1.20:3006" },
      "http://192.168.1.20:3006",
      undefined
    ]) {
      expect(isMerchantSettings({ ...halfFiat, bitcoinNode })).toBe(false);
    }
    for (const productLookup of [undefined, null, "true", 1]) {
      expect(isMerchantSettings({ ...halfFiat, productLookup })).toBe(false);
    }
  });

  it("counts the split from the account's creation, then from each change of its share", () => {
    const created = initialSettings(
      {
        businessName: "Merchant 9EE5",
        payoutCurrency: "CHF",
        detectedCountry: "CH",
        relays: [],
        passkeyUserHandle: null
      },
      1_790_000_000_000
    );
    expect(created).toMatchObject({ splitSince: 1_790_000_000, legacyTransfers: [] });
    // Another setting changed: the split goes on from where it was.
    const renamed = touchSettings(halfFiat, { businessName: "Fine Bakery" }, 1_795_000_000_000);
    expect(renamed.splitSince).toBe(halfFiat.splitSince);
    // The same share saved again changes nothing either.
    const same = touchSettings(halfFiat, { bitcoinPercent: 50 }, 1_795_000_000_000);
    expect(same.splitSince).toBe(halfFiat.splitSince);
    // A new share starts from nothing: what came under the former one is never sold at the new.
    const changed = touchSettings(halfFiat, { bitcoinPercent: 80 }, 1_795_000_000_000);
    expect(changed).toMatchObject({ bitcoinPercent: 80, splitSince: 1_795_000_000 });
    expect(isMerchantSettings(changed)).toBe(true);
    // Unless the change says since when itself.
    const told = touchSettings(
      halfFiat,
      { bitcoinPercent: 80, splitSince: 1_794_000_000 },
      1_795_000_000_000
    );
    expect(told.splitSince).toBe(1_794_000_000);
    for (const splitSince of [undefined, null, -1, 1.5, "1790000000"]) {
      expect(isMerchantSettings({ ...halfFiat, splitSince })).toBe(false);
    }
  });

  it("keeps the transfers of the v2 wallet's coins: transaction ids, each once", () => {
    const txid = "ab".repeat(32);
    const other = "cd".repeat(32);
    expect(isMerchantSettings({ ...halfFiat, legacyTransfers: [txid, other] })).toBe(true);
    const full = Array.from({ length: MAX_LEGACY_TRANSFERS }, (_, index) =>
      index.toString(16).padStart(64, "0")
    );
    expect(isMerchantSettings({ ...halfFiat, legacyTransfers: full })).toBe(true);
    for (const legacyTransfers of [
      undefined,
      null,
      "",
      [txid, txid],
      [txid.toUpperCase()],
      [txid.slice(2)],
      [`${txid}00`],
      [42],
      [...full, txid]
    ]) {
      expect(isMerchantSettings({ ...halfFiat, legacyTransfers })).toBe(false);
    }
  });

  it("reads format 17: its bank details dropped, the Mt Pelerin account to choose again", () => {
    const { value, expected } = before18(halfFiat);
    const v17 = { ...value, version: 17 };
    expect(parseMerchantSettings(v17)).toEqual(expected);
    expect(parseMerchantSettings(v17)).not.toHaveProperty("bank");
    // Its date kept: the newest copy still wins (and a backup's date is its event's).
    expect(parseMerchantSettings(v17)?.updatedAt).toBe(halfFiat.updatedAt);
    // At 100 % bitcoin, the same settings.
    expect(parseMerchantSettings({ ...before18(allBitcoin).value, version: 17 })).toEqual(
      allBitcoin26
    );
    // Its bank details, whatever they held, dropped all the same.
    expect(parseMerchantSettings({ ...v17, bank: { iban: "not one" } })).toEqual(expected);
    // Format 17 holding a field of format 18: not a file format 17 ever wrote, refused.
    expect(parseMerchantSettings({ ...v17, payoutAccountId: ACCOUNT_ID })).toBeNull();
    expect(parseMerchantSettings({ ...v17, payoutAccountId: null })).toBeNull();
  });

  it("reads format 16: no check of the recovery phrase done nor due", () => {
    const { value, expected } = before18(halfFiat);
    const { recoveryCheck: _check, ...v16 } = { ...value, version: 16 };
    expect(parseMerchantSettings(v16)).toEqual({
      ...expected,
      recoveryCheck: { verifiedAt: null, dueSince: null }
    });
    // Its date kept: the newest copy still wins (and a backup's date is its event's).
    expect(parseMerchantSettings(v16)?.updatedAt).toBe(halfFiat.updatedAt);
    // Format 16 holding a field of format 17: not a file format 16 ever wrote, refused.
    expect(
      parseMerchantSettings({ ...v16, recoveryCheck: { verifiedAt: null, dueSince: null } })
    ).toBeNull();
  });

  it("keeps the recovery phrase's check as Unix seconds or nothing, when it was seen above the threshold or nothing, and nothing else", () => {
    for (const recoveryCheck of [
      { verifiedAt: null, dueSince: null },
      { verifiedAt: 1_790_000_000, dueSince: null },
      { verifiedAt: null, dueSince: 1_790_000_000 },
      { verifiedAt: 1_790_000_000, dueSince: 1_795_000_000 },
      { verifiedAt: 1_790_000_000, dueSince: null, aboveThresholdAt: 1_790_000_000 }
    ]) {
      expect(isMerchantSettings({ ...halfFiat, recoveryCheck })).toBe(true);
    }
    for (const recoveryCheck of [
      undefined,
      null,
      [],
      {},
      { verifiedAt: null },
      { verifiedAt: -1, dueSince: null },
      { verifiedAt: 1.5, dueSince: null },
      { verifiedAt: null, dueSince: "1790000000" },
      { verifiedAt: null, dueSince: null, words: "legal winner" },
      { verifiedAt: null, dueSince: null, aboveThresholdAt: null },
      { verifiedAt: null, dueSince: null, aboveThresholdAt: -1 },
      { verifiedAt: null, dueSince: null, aboveThresholdAt: "1790000000" },
      { verifiedAt: null, aboveThresholdAt: 1_790_000_000 }
    ]) {
      expect(isMerchantSettings({ ...halfFiat, recoveryCheck })).toBe(false);
    }
  });

  it("reads format 15: the split counted from its last change, no transfer of the v2 wallet", () => {
    const {
      splitSince: _since,
      legacyTransfers: _transfers,
      recoveryCheck: _check15,
      ...v15
    } = {
      ...before18(halfFiat).value,
      version: 15,
      updatedAt: 1_791_234_567
    };
    expect(parseMerchantSettings(v15)).toEqual({
      ...before18(halfFiat).expected,
      updatedAt: 1_791_234_567,
      splitSince: 1_791_234_567,
      splitReleases: [{ since: 0, through: 1_791_234_567, at: 1_791_234_567 }]
    });
    // Format 15 holding a field of format 16: not a file format 15 ever wrote, refused.
    expect(parseMerchantSettings({ ...v15, splitSince: 1_790_000_000 })).toBeNull();
    expect(parseMerchantSettings({ ...v15, legacyTransfers: [] })).toBeNull();
  });

  it("reads format 14, with mempool.space and the product lookup on, as the app did then", () => {
    const {
      bitcoinNode: _node,
      productLookup: _lookup,
      splitSince: _since,
      legacyTransfers: _transfers,
      recoveryCheck: _check14,
      ...v14
    } = { ...before18(halfFiat).value, version: 14 };
    expect(parseMerchantSettings(v14)).toEqual(before18(halfFiat).expected);
    // Its date kept: the newest copy still wins (and a backup's date is its event's).
    expect(parseMerchantSettings(v14)?.updatedAt).toBe(halfFiat.updatedAt);
    // Format 14 holding a field of format 15: not a file format 14 ever wrote, refused.
    expect(parseMerchantSettings({ ...v14, bitcoinNode: null })).toBeNull();
    expect(parseMerchantSettings({ ...v14, productLookup: false })).toBeNull();
  });

  it("keeps the business's address, each line trimmed and at most 120 characters", () => {
    const address = {
      street: "4 Market Street",
      postalCode: "1204",
      city: "Geneva",
      country: "CH"
    };
    expect(isMerchantSettings({ ...halfFiat, businessAddress: address })).toBe(true);
    // Lines not typed yet, no country known: still an address.
    expect(
      isMerchantSettings({
        ...halfFiat,
        businessAddress: { street: "", postalCode: "", city: "", country: null }
      })
    ).toBe(true);
    for (const businessAddress of [
      { ...address, street: " 4 Market Street" },
      { ...address, city: "G".repeat(121) },
      { ...address, country: "che" },
      { ...address, country: "" },
      { street: "4 Market Street", postalCode: "1204", city: "Geneva" },
      { ...address, postalCode: 1204 },
      "4 Market Street, 1204 Geneva",
      undefined
    ]) {
      expect(isMerchantSettings({ ...halfFiat, businessAddress })).toBe(false);
    }
  });

  it("keeps the business's company and VAT numbers, trimmed and at most 40 characters", () => {
    expect(
      isMerchantSettings({
        ...halfFiat,
        companyNumber: "CHE-123.456.789",
        vatNumber: "CHE-123.456.789 MWST"
      })
    ).toBe(true);
    for (const companyNumber of [" CHE-123.456.789", "1".repeat(41), null, undefined, 123]) {
      expect(isMerchantSettings({ ...halfFiat, companyNumber })).toBe(false);
      expect(isMerchantSettings({ ...halfFiat, vatNumber: companyNumber })).toBe(false);
    }
  });

  it("reads format 13, without the business's address nor its numbers", () => {
    const {
      businessAddress: _none,
      companyNumber: _noCompany,
      vatNumber: _noVat,
      bitcoinNode: _node,
      productLookup: _lookup,
      splitSince: _since1,
      legacyTransfers: _transfers1,
      recoveryCheck: _check13,
      ...v13
    } = { ...before18(halfFiat).value, version: 13 };
    expect(parseMerchantSettings(v13)).toEqual(before18(halfFiat).expected);
    // Its date kept: the newest copy still wins (and a backup's date is its event's).
    expect(parseMerchantSettings(v13)?.updatedAt).toBe(halfFiat.updatedAt);
    // Format 13 holding an address: not a file format 13 ever wrote, refused.
    const address = {
      street: "4 Market Street",
      postalCode: "1204",
      city: "Geneva",
      country: "CH"
    };
    expect(parseMerchantSettings({ ...v13, businessAddress: address })).toBeNull();
    expect(parseMerchantSettings({ ...v13, businessAddress: null })).toBeNull();
    expect(parseMerchantSettings({ ...v13, companyNumber: "" })).toBeNull();
    expect(parseMerchantSettings({ ...v13, vatNumber: "CHE-123.456.789 MWST" })).toBeNull();
  });

  it("reads format 12, its bank details (its holder one name) dropped as format 17's", () => {
    const { holder: _holder, ...bank } = BANK_17;
    const {
      businessAddress: _a,
      companyNumber: _c,
      vatNumber: _v,
      bitcoinNode: _n,
      productLookup: _l,
      splitSince: _since2,
      legacyTransfers: _transfers2,
      recoveryCheck: _check12,
      ...halfFiat12
    } = before18(halfFiat).value;
    const {
      businessAddress: _a2,
      companyNumber: _c2,
      vatNumber: _v2,
      bitcoinNode: _n2,
      productLookup: _l2,
      splitSince: _since3,
      legacyTransfers: _transfers3,
      recoveryCheck: _checkAll12,
      ...allBitcoin12
    } = before18(allBitcoin).value;
    const v12 = {
      ...halfFiat12,
      version: 12,
      bank: { ...bank, holderName: "Fine Bakery LLC" }
    };
    expect(parseMerchantSettings(v12)).toEqual(before18(halfFiat).expected);
    // Its date kept: the newest copy still wins (and a backup's date is its event's).
    expect(parseMerchantSettings(v12)?.updatedAt).toBe(halfFiat.updatedAt);
    // Without a bank account (100 % bitcoin): the same settings.
    expect(parseMerchantSettings({ ...allBitcoin12, version: 12 })).toEqual(allBitcoin26);
    // Format 12 holding a field of a later format: not a file format 12 ever wrote, refused.
    expect(parseMerchantSettings({ ...v12, businessAddress: null })).toBeNull();
  });
});

describe("merchant settings store", () => {
  it("keeps one file per wallet in the documents directory, and reads it back", async () => {
    await saveMerchantSettings(WALLET, halfFiat);

    expect([...fileSystem.files.keys()]).toEqual([`${SETTINGS_DIR}/${WALLET}.json`]);
    await expect(loadMerchantSettings(WALLET)).resolves.toEqual(halfFiat);
    // Another account on the same device sees nothing.
    await expect(loadMerchantSettings(OTHER_WALLET)).resolves.toBeNull();
  });

  it("replaces the previous settings of the wallet", async () => {
    await saveMerchantSettings(WALLET, halfFiat);
    await saveMerchantSettings(WALLET, allBitcoin);

    await expect(loadMerchantSettings(WALLET)).resolves.toEqual(allBitcoin);
    expect(fileSystem.files.size).toBe(1);
  });

  it("never writes invalid settings", async () => {
    await expect(
      // A bank account at 100 % bitcoin.
      saveMerchantSettings(WALLET, { ...allBitcoin, payoutAccountId: ACCOUNT_ID })
    ).rejects.toThrow(/Invalid merchant settings/);
    expect(fileSystem.files.size).toBe(0);
  });

  it("only takes hex wallet ids, which cannot leave the directory", async () => {
    await expect(saveMerchantSettings("../settings", allBitcoin)).rejects.toThrow(/wallet id/);
    await expect(loadMerchantSettings("")).rejects.toThrow(/wallet id/);
  });

  it("rejects a file it cannot trust", async () => {
    await saveMerchantSettings(WALLET, allBitcoin);
    fileSystem.files.set(`${SETTINGS_DIR}/${WALLET}.json`, JSON.stringify({ version: 2 }));

    await expect(loadMerchantSettings(WALLET)).rejects.toThrow(/Unexpected merchant settings/);
    // A file of a format before 12 too: none is converted.
    fileSystem.files.set(
      `${SETTINGS_DIR}/${WALLET}.json`,
      JSON.stringify({ ...allBitcoin, version: 11 })
    );
    await expect(loadMerchantSettings(WALLET)).rejects.toThrow(/Unexpected merchant settings/);
  });
});
