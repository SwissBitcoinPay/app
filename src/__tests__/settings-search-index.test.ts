import i18n from "@/i18n";

import {
  isSettingAnchor,
  searchSettings,
  searchRubrics,
  settingsIndex,
  SETTING_ANCHORS,
  type IndexedSetting,
  type SearchAudience,
  type SettingsSearchContext
} from "@/features/settings/search/settings-index";
import { LANGUAGES } from "@/i18n/languages";
import type { MerchantSettings } from "@/lib/settings/merchant";

const fr = i18n.getFixedT("fr");
const en = i18n.getFixedT("en");

/** A merchant's settings: what the index reads of them (the country of the company numbers). */
const SETTINGS = {
  detectedCountry: "CH",
  businessAddress: null,
  companyNumber: "",
  vatNumber: ""
} as unknown as MerchantSettings;

/** Everything shown: an app (its lock, its crash reports), a browser that installs it. */
function context(
  audience: SearchAudience,
  patch: Partial<SettingsSearchContext> = {}
): SettingsSearchContext {
  return {
    audience,
    settings: audience === "member" ? null : SETTINGS,
    appLockVisible: true,
    crashReportsVisible: true,
    installOffered: true,
    ...patch
  };
}

const ids = (index: readonly IndexedSetting[]) => index.map((setting) => setting.id);

/** The titles found for `query`, in the order shown. */
function titles(index: readonly IndexedSetting[], query: string): string[] {
  return searchSettings(index, query).map((match) => match.setting.title);
}

describe("The index of Settings", () => {
  it("lists each holder's settings in the order of its rubrics, each id once", () => {
    for (const audience of ["merchant", "cardHolder", "member"] as const) {
      const index = settingsIndex(en, context(audience));
      expect(new Set(ids(index)).size).toBe(index.length);
      const rubrics = searchRubrics(audience);
      const positions = index.map((setting) => rubrics.indexOf(setting.rubric));
      expect(positions.every((position) => position >= 0)).toBe(true);
      expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    }
  });

  it("gives a card holder and an employee none of the business's settings", () => {
    const business = [
      "business-name",
      "avatar",
      "full-logo",
      "customer-contact",
      "domain",
      "domain-name",
      "address",
      "vat",
      "numbers",
      "promotion",
      "btc-map",
      "methods",
      "lightning",
      "onchain",
      "bank-card",
      "tolerance",
      "split",
      "bank-account",
      "split-share",
      "payout-currency",
      "iban",
      "node",
      "node-own",
      "node-fallback",
      "node-payers",
      "product-lookup",
      "app-lock"
    ];
    const merchant = ids(settingsIndex(en, context("merchant")));
    expect(merchant).toEqual(expect.arrayContaining(business));
    for (const audience of ["cardHolder", "member"] as const) {
      const index = ids(settingsIndex(en, context(audience)));
      for (const id of business) expect(index).not.toContain(id);
    }
    // A card holder's own: its display currency, "Create my merchant profile", its passkey, its phrase.
    expect(ids(settingsIndex(en, context("cardHolder")))).toEqual([
      "merchant-profile",
      "currency",
      "amount-unit",
      "theme",
      "install",
      "relays",
      "relays-add",
      "passkey",
      "recovery",
      "recovery-check",
      "support",
      "support-attach",
      "crash-reports",
      "delete-account",
      "logout"
    ]);
    // An employee's: its profile, its device's theme, the relays read only, help, leaving.
    expect(ids(settingsIndex(en, context("member")))).toEqual([
      "profile",
      "theme",
      "install",
      "printer",
      "relays",
      "support",
      "support-attach",
      "crash-reports",
      "leave"
    ]);
  });

  it('gives "Promotion" to a merchant\'s account open only: its form starts from it', () => {
    const promotion = settingsIndex(en, context("merchant")).filter(
      (setting) => setting.rubric === "promotion"
    );
    expect(promotion.map((setting) => [setting.id, setting.title, setting.to])).toEqual([
      ["promotion", "Promote my business for free", { kind: "anchor", anchor: "promotion" }],
      ["btc-map", "BTC Map", { kind: "anchor", anchor: "btc-map" }]
    ]);
    // Right after "Billing", as its card and its tab.
    const rubrics = searchRubrics("merchant");
    expect(rubrics.indexOf("promotion")).toBe(rubrics.indexOf("billing") + 1);
    // Till mode reads no account: no "Promotion" to find there.
    const till = ids(settingsIndex(en, context("merchant", { settings: null })));
    expect(till).not.toContain("promotion");
    expect(till).not.toContain("btc-map");
  });

  it('orders a merchant\'s "Display" as its page: the theme first', () => {
    const display = settingsIndex(en, context("merchant")).filter(
      (setting) => setting.rubric === "display"
    );
    expect(ids(display)).toEqual(["theme", "amount-unit", "install"]);
  });

  it("leaves out what its screens do not show: the app's lock, crash reports, install", () => {
    const index = ids(
      settingsIndex(
        en,
        context("merchant", {
          appLockVisible: false,
          crashReportsVisible: false,
          installOffered: false
        })
      )
    );
    expect(index).not.toContain("app-lock");
    expect(index).not.toContain("crash-reports");
    expect(index).not.toContain("install");
    // A card holder never has the app's lock in its settings.
    expect(ids(settingsIndex(en, context("cardHolder")))).not.toContain("app-lock");
  });

  it("names every setting in every language, never a missing key", () => {
    for (const language of LANGUAGES) {
      const t = i18n.getFixedT(language);
      for (const audience of ["merchant", "cardHolder", "member"] as const) {
        for (const setting of settingsIndex(t, context(audience))) {
          for (const text of [setting.title, setting.path, ...setting.hidden]) {
            // A missing translation is its key ("settings.vatRate").
            expect(text).not.toMatch(
              /^(settings|split|bank|relays|install|recoveryCheck|currencyPicker)\./
            );
            expect(text.trim()).not.toBe("");
          }
        }
      }
    }
  });

  it("names the sub-screen in the path of what it opens", () => {
    const index = settingsIndex(fr, context("merchant"));
    const path = (id: string) => index.find((setting) => setting.id === id)?.path;
    expect(path("iban")).toBe("Virements › Compte bancaire");
    expect(path("bank-account")).toBe("Virements");
    expect(path("node-own")).toBe("Réseau › Nœud Bitcoin");
    expect(path("domain-name")).toBe("Identité › Domaine vérifié");
    expect(path("relays-add")).toBe("Réseau › Relais Nostr");
  });

  it('never leads to the recovery phrase\'s screen: its result lights "Security"', () => {
    const index = settingsIndex(en, context("merchant"));
    for (const id of ["recovery", "recovery-check"]) {
      expect(index.find((setting) => setting.id === id)?.to).toEqual({
        kind: "anchor",
        anchor: "recovery"
      });
    }
  });

  it("holds no value of the account: names only", () => {
    const index = settingsIndex(en, {
      ...context("merchant"),
      settings: {
        ...SETTINGS,
        businessName: "Fine Bakery",
        companyNumber: "CHE-123.456.789",
        vatNumber: "CHE-123.456.789 MWST"
      } as unknown as MerchantSettings
    });
    const texts = index.flatMap((setting) => [setting.title, setting.path, ...setting.hidden]);
    expect(texts.join("\n")).not.toMatch(/Fine Bakery|CHE-123/);
  });

  it("searches the company numbers by the names of the business's country, with the account open", () => {
    const french = { ...SETTINGS, detectedCountry: "FR" } as MerchantSettings;
    const index = settingsIndex(fr, { ...context("merchant"), settings: french });
    expect(titles(index, "siret")).toEqual(["Numéros d'entreprise"]);
    // Till mode: the account closed, its country unknown.
    expect(titles(settingsIndex(fr, context("merchant", { settings: null })), "siret")).toEqual([]);
  });

  it("tells the anchors of a link from anything else", () => {
    for (const anchor of SETTING_ANCHORS) expect(isSettingAnchor(anchor)).toBe(true);
    for (const value of ["", "seed", "recovery-phrase", undefined, null, 3, ["theme"]]) {
      expect(isSettingAnchor(value)).toBe(false);
    }
  });
});

describe("The search of Settings", () => {
  const index = settingsIndex(fr, context("merchant"));

  it("finds nothing for an empty query, or spaces", () => {
    expect(searchSettings(index, "")).toEqual([]);
    expect(searchSettings(index, "   ")).toEqual([]);
  });

  it("ignores case and accents", () => {
    expect(titles(index, "reference")).toEqual(["Devise de référence"]);
    expect(titles(index, "RÉFÉRENCE")).toEqual(["Devise de référence"]);
    // The node's title first, then the node's sub-screen's settings, by their path.
    expect(titles(index, "noeud")).toEqual([
      "Nœud Bitcoin",
      "Mon nœud",
      "Quand il ne répond pas",
      "Pages de paiement de vos clients"
    ]);
  });

  it("searches the descriptions and the sub-screens", () => {
    // "IBAN" leads to the bank account, a sub-screen of "Payouts".
    const [iban] = searchSettings(index, "iban");
    expect(iban?.setting.to).toEqual({ kind: "screen", screen: "bank" });
    // "Clair": the theme's choice and the logo's light version, not their titles.
    expect(titles(index, "clair")).toEqual(["Logo", "Thème"]);
  });

  it("finds every word, in any order", () => {
    expect(titles(index, "compte bancaire")).toEqual(["Compte bancaire", "IBAN"]);
    expect(titles(index, "bancaire compte")).toEqual(["Compte bancaire", "IBAN"]);
    expect(titles(index, "compte pourboire")).toEqual([]);
  });

  it("ranks the titles first, then title and path, then the rest, each in the index's order", () => {
    // "Bank account" and "Delete account" by their title, "IBAN" and
    // "Log out" by their path ("Payouts › Bank account", "Account").
    // Then by a description: the tolerance's ("…du montant compte comme payé…"), the passkey's.
    expect(titles(index, "compte")).toEqual([
      "Compte bancaire",
      "Supprimer le compte",
      "IBAN",
      "Déconnexion",
      "Tolérance de sous-paiement",
      "Passkey"
    ]);
  });

  it("highlights what matched in the title only, in the original's indices", () => {
    const [bank, deletion, iban] = searchSettings(index, "compte");
    expect(bank?.highlights).toEqual([[0, 6]]);
    expect(deletion?.highlights).toEqual([[13, 19]]);
    // Found by its path only: nothing to highlight.
    expect(iban?.highlights).toEqual([]);
    const [currency] = searchSettings(index, "devise reference");
    expect(currency?.highlights).toEqual([
      [0, 6],
      [10, 19]
    ]);
    const [node] = searchSettings(index, "noeud");
    expect(node?.setting.title.slice(...node.highlights[0]!)).toBe("Nœud");
  });

  it("searches in the app's language", () => {
    const english = settingsIndex(en, context("merchant"));
    expect(titles(english, "reference currency")).toEqual(["Reference currency"]);
    expect(titles(english, "devise")).toEqual([]);
  });
});
