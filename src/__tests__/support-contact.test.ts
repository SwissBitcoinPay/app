import {
  SUPPORT_CONTACT_MAX_LENGTH,
  normalizeSupportEmail,
  normalizeSupportWebsite,
  parseSupportEmail,
  parseSupportWebsite,
  supportContactFields,
  supportContactOf
} from "@/lib/contact/support-contact";

/** An email address and a website of `length` characters, valid but for it. */
const emailOf = (length: number) => {
  const domain = `${"b".repeat(60)}.${"c".repeat(60)}.ch`;
  const local = "a".repeat(length - domain.length - 1 - 20);
  return `${local}@${"d".repeat(19)}.${domain}`;
};
const websiteOf = (length: number) => "https://maboutique.ch/".padEnd(length, "a");

describe("the contact read", () => {
  it("takes an email address in its one spelling only", () => {
    for (const email of [
      "contact@maboutique.ch",
      "Jean.Dupont+site_1-a@shop.example.co.uk",
      "a@xn--caf-dma.ch",
      `${"a".repeat(64)}@maboutique.ch`
    ]) {
      expect(parseSupportEmail(email)).toBe(email);
    }
    for (const invalid of [
      "",
      "contact",
      "@maboutique.ch",
      "contact@",
      "contact@maboutique",
      "contact@localhost",
      "contact@192.168.1.1",
      "contact@MaBoutique.ch",
      "contact@café.ch",
      "contact@maboutique.ch ",
      "a@b@maboutique.ch",
      ".a@maboutique.ch",
      "a.@maboutique.ch",
      "a..b@maboutique.ch",
      `${"a".repeat(65)}@maboutique.ch`,
      // What a mailto: link would read as more than one recipient.
      "contact@maboutique.ch?bcc=other@example.ch",
      "contact,other@maboutique.ch",
      "contact%2Cother@maboutique.ch",
      "a&b@maboutique.ch",
      "contact\n@maboutique.ch",
      "mailto:contact@maboutique.ch",
      7,
      null,
      undefined
    ]) {
      expect([invalid, parseSupportEmail(invalid)]).toEqual([invalid, null]);
    }
  });

  it("takes an https website only, with the host shown", () => {
    for (const [url, host] of [
      ["https://maboutique.ch", "maboutique.ch"],
      ["https://www.maboutique.ch/aide?lang=fr#faq", "www.maboutique.ch"],
      ["https://maboutique.ch:443/", "maboutique.ch"],
      ["https://maboutique.ch:8443/", "maboutique.ch:8443"]
    ]) {
      expect(parseSupportWebsite(url)).toEqual({ url, host });
    }
    for (const invalid of [
      "",
      "maboutique.ch",
      "http://maboutique.ch",
      "javascript:alert(1)",
      "data:text/html,hello",
      "mailto:contact@maboutique.ch",
      "https://",
      "https://localhost",
      "https://192.168.1.1",
      "https://MaBoutique.ch",
      "https://café.ch",
      // The host before the @ is not the one opened.
      "https://maboutique.ch@example.com",
      "https://maboutique.ch\\@example.com",
      "https://maboutique.ch/a b",
      "https://maboutique.ch/\n",
      " https://maboutique.ch",
      7,
      null,
      undefined
    ]) {
      expect([invalid, parseSupportWebsite(invalid)]).toEqual([invalid, null]);
    }
  });

  it("takes 200 characters at most", () => {
    expect(SUPPORT_CONTACT_MAX_LENGTH).toBe(200);
    expect(emailOf(200)).toHaveLength(200);
    expect(parseSupportEmail(emailOf(200))).not.toBeNull();
    expect(parseSupportEmail(emailOf(201))).toBeNull();
    expect(parseSupportWebsite(websiteOf(200))).not.toBeNull();
    expect(parseSupportWebsite(websiteOf(201))).toBeNull();
  });

  it("leaves out the part that is not valid, the other kept", () => {
    const email = "contact@maboutique.ch";
    const url = "https://maboutique.ch";
    const website = { url, host: "maboutique.ch" };
    expect(supportContactOf(email, url)).toEqual({ email, website });
    expect(supportContactOf(email, "maboutique.ch")).toEqual({ email, website: null });
    expect(supportContactOf(7, url)).toEqual({ email: null, website });
    expect(supportContactOf("", undefined)).toBeNull();
    expect(supportContactFields({ supportEmail: email, supportWebsite: url })).toEqual({
      supportEmail: email,
      supportWebsite: url
    });
    expect(supportContactFields({ supportEmail: "", supportWebsite: url })).toEqual({
      supportWebsite: url
    });
    expect(supportContactFields({})).toEqual({});
  });
});

describe("the contact typed", () => {
  it("is saved as an email address in its one spelling, or refused", () => {
    for (const [typed, saved] of [
      ["  Contact@MaBoutique.CH ", "Contact@maboutique.ch"],
      ["mailto:contact@maboutique.ch", "contact@maboutique.ch"],
      ["   ", ""],
      ["maboutique.ch", null],
      ["contact@maboutique", null],
      ["contact@maboutique.ch, autre@maboutique.ch", null]
    ]) {
      expect([typed, normalizeSupportEmail(typed!)]).toEqual([typed, saved]);
    }
  });

  it("is saved as an https website, its scheme added, or refused", () => {
    for (const [typed, saved] of [
      ["maboutique.ch", "https://maboutique.ch"],
      [" HTTPS://MaBoutique.ch/Aide ", "https://maboutique.ch/Aide"],
      ["maboutique.ch:8443", "https://maboutique.ch:8443"],
      ["MaBoutique.ch?Ref=A", "https://maboutique.ch?Ref=A"],
      ["", ""],
      ["http://maboutique.ch", null],
      ["ftp://maboutique.ch", null],
      ["javascript:alert(1)", null],
      ["contact@maboutique.ch", null],
      ["maboutique", null],
      ["ma boutique.ch", null]
    ]) {
      expect([typed, normalizeSupportWebsite(typed!)]).toEqual([typed, saved]);
    }
    // Too long is refused, never cut: a cut address would open another page.
    expect(normalizeSupportWebsite(websiteOf(201))).toBeNull();
  });
});
