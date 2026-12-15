import {
  initialPromotionForm,
  normalizeHandle,
  normalizeWebsite,
  senderDomain,
  validatePromotionForm,
  type PromotionForm
} from "@/features/promotion/form";

/*
 * The form of "Promote my business for free" (src/features/promotion/form.ts): what it starts
 * from, what it needs, and each value on one line of the mail.
 */

const EMPTY: PromotionForm = { name: "", website: "", x: "", instagram: "" };

const form = (patch: Partial<PromotionForm>): PromotionForm => ({ ...EMPTY, ...patch });

describe("The promotion form", () => {
  it("starts from the business's name and its verified domain, shown without its scheme", () => {
    expect(
      initialPromotionForm({
        businessName: "Café du Lac",
        domain: { name: "cafe-du-lac.ch", provenAt: 1_790_000_000 }
      })
    ).toEqual({ name: "Café du Lac", website: "cafe-du-lac.ch", x: "", instagram: "" });
    // The mail gives it with its scheme.
    expect(
      validatePromotionForm(form({ name: "Café du Lac", website: "cafe-du-lac.ch" })).promotion
        ?.website
    ).toBe("https://cafe-du-lac.ch");
  });

  it("starts without a website when the account has no domain", () => {
    expect(initialPromotionForm({ businessName: "Merchant", domain: null })).toEqual(
      form({ name: "Merchant" })
    );
  });

  it("needs the name, 60 characters at most", () => {
    const link = { x: "@cafe" };
    expect(validatePromotionForm(form(link)).errors).toEqual({ name: "nameMissing" });
    expect(validatePromotionForm(form({ ...link, name: "  \n " })).errors).toEqual({
      name: "nameMissing"
    });
    expect(validatePromotionForm(form({ ...link, name: "a".repeat(61) })).errors).toEqual({
      name: "tooLong"
    });
    expect(validatePromotionForm(form({ ...link, name: "a".repeat(60) })).promotion?.name).toBe(
      "a".repeat(60)
    );
  });

  it("needs one link at least: its website, its X or its Instagram account", () => {
    const named = { name: "Café du Lac" };
    const none = validatePromotionForm(form(named));
    expect(none.errors).toEqual({ links: "linkMissing" });
    expect(none.promotion).toBeNull();
    for (const link of [{ website: "cafe.ch" }, { x: "@cafe" }, { instagram: "@cafe" }]) {
      const checked = validatePromotionForm(form({ ...named, ...link }));
      expect(checked.errors).toEqual({});
      expect(checked.promotion).not.toBeNull();
    }
  });

  it("refuses a link typed that is not one, even beside a good one", () => {
    const named = { name: "Café du Lac", x: "@cafe" };
    expect(validatePromotionForm(form({ ...named, website: "the lake café" })).errors).toEqual({
      website: "websiteInvalid"
    });
    expect(validatePromotionForm(form({ ...named, instagram: "x.com/cafe" })).errors).toEqual({
      instagram: "instagramInvalid"
    });
    expect(validatePromotionForm(form({ ...named, x: "cafe.du.lac" })).errors).toEqual({
      x: "xInvalid"
    });
    expect(
      validatePromotionForm(form({ ...named, website: `cafe.ch/${"a".repeat(100)}` })).errors
    ).toEqual({ website: "tooLong" });
    expect(validatePromotionForm(form({ ...named, x: `x.com/${"a".repeat(100)}` })).errors).toEqual(
      { x: "xInvalid" }
    );
  });

  it("gives the mail what it says: links normalised, empty fields left out", () => {
    expect(
      validatePromotionForm(
        form({
          name: " Café  du Lac ",
          website: "Cafe-Du-Lac.CH",
          x: "https://x.com/cafedulac",
          instagram: "https://www.instagram.com/cafe.du.lac/?igsh=abc"
        })
      )
    ).toEqual({
      errors: {},
      promotion: {
        name: "Café du Lac",
        website: "https://cafe-du-lac.ch",
        x: "cafedulac",
        instagram: "cafe.du.lac"
      }
    });
    expect(validatePromotionForm(form({ name: "Café", x: "cafe" })).promotion).toEqual({
      name: "Café",
      website: null,
      x: "cafe",
      instagram: null
    });
  });

  it("keeps every value on one line: no line break, control nor invisible character", () => {
    const { promotion } = validatePromotionForm(
      form({
        name: "Café\r\nObjet : autre‮\u0007",
        x: "@cafe"
      })
    );
    expect(promotion?.name).toBe("Café Objet : autre");
    // Half of a pair (a field cut inside an emoji): what a mail can carry.
    expect(validatePromotionForm(form({ name: "Café \ud83c", x: "@cafe" })).promotion?.name).toBe(
      "Café �"
    );
    // A link with a line break in it is no link.
    expect(normalizeWebsite("cafe.ch/\nmenu")).toBeNull();
  });
});

describe("The domain of the business's mail address suggested", () => {
  it.each([
    ["cafedulac.ch", "cafedulac.ch"],
    ["https://www.CafeDuLac.ch/fr/menu", "cafedulac.ch"],
    ["http://shop.cafedulac.ch:8443", "shop.cafedulac.ch"],
    // No domain left without its "www.": kept whole.
    ["www.ch", "www.ch"]
  ])("for %s, %s", (website, domain) => {
    expect(senderDomain(website)).toBe(domain);
  });

  it.each(["", "the lake café", "localhost"])("none for %j", (website) => {
    expect(senderDomain(website)).toBeNull();
  });
});

describe("A website typed", () => {
  it.each([
    ["cafe.ch", "https://cafe.ch"],
    ["www.Cafe.ch/", "https://www.cafe.ch"],
    ["http://cafe.ch", "http://cafe.ch"],
    ["HTTPS://cafe.ch/fr/Menu?lang=fr#top", "https://cafe.ch/fr/Menu?lang=fr#top"],
    ["cafe.ch:8443/menu", "https://cafe.ch:8443/menu"],
    ["medium.com/@cafe", "https://medium.com/@cafe"]
  ])("%s is %s", (typed, website) => {
    expect(normalizeWebsite(typed)).toBe(website);
  });

  it.each([
    "",
    "cafe",
    "localhost",
    "localhost:8080",
    "192.168.1.10",
    "ftp://cafe.ch",
    "javascript:alert(1)",
    "mailto:hello@cafe.ch",
    "user@cafe.ch",
    "https://user:pass@cafe.ch",
    "cafe .ch",
    "-cafe.ch"
  ])("%j is refused", (typed) => {
    expect(normalizeWebsite(typed)).toBeNull();
  });
});

describe("An X or Instagram account typed", () => {
  it.each([
    ["x", "@cafe_du_lac", "cafe_du_lac"],
    ["x", "cafe_du_lac", "cafe_du_lac"],
    ["x", "https://x.com/cafe_du_lac", "cafe_du_lac"],
    ["x", "twitter.com/cafe_du_lac/", "cafe_du_lac"],
    ["x", "https://mobile.twitter.com/cafe_du_lac?s=20", "cafe_du_lac"],
    ["instagram", "@cafe.du.lac", "cafe.du.lac"],
    ["instagram", "https://www.instagram.com/cafe.du.lac/", "cafe.du.lac"],
    ["instagram", "instagram.com/cafe.du.lac?igsh=abc", "cafe.du.lac"]
  ] as const)("on %s, %s is %s", (network, typed, handle) => {
    expect(normalizeHandle(typed, network)).toBe(handle);
  });

  it.each([
    ["x", "cafe.du.lac"],
    ["x", "a".repeat(16)],
    ["x", "https://instagram.com/cafe"],
    ["x", "https://facebook.com/cafe"],
    ["x", "@"],
    ["x", "@ cafe"],
    ["instagram", "a".repeat(31)],
    ["instagram", "https://x.com/cafe"],
    ["instagram", "café"],
    ["instagram", "instagram.com/cafe/posts"]
  ] as const)("on %s, %j is refused", (network, typed) => {
    expect(normalizeHandle(typed, network)).toBeNull();
  });
});
