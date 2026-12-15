import i18n from "@/i18n";

import { Linking } from "react-native";

import { BTC_MAP_ADD_URL, PROMOTION_EMAIL } from "@/config/promotion";
import { openBtcMap } from "@/features/promotion/btc-map";
import type { Promotion } from "@/features/promotion/form";
import { openPromotionMail, promotionMailto } from "@/features/promotion/mail";
import { promotionMail, promotionMailText } from "@/features/promotion/mail-text";
import { supportMailto } from "@/features/support/mail.web";
import { LANGUAGES, type Language } from "@/i18n/languages";
import { readLog } from "@/lib/log/log";

/*
 * The mail of "Promote my business for free" (src/features/promotion/): its text in each language,
 * its `mailto:` link, and how it opens in the apps; BTC Map's page too.
 */

/** A business as most fill in the form: every field. */
const FULL: Promotion = {
  name: "Café du Lac",
  website: "https://cafe-du-lac.ch",
  x: "cafedulac",
  instagram: "cafe.du.lac"
};

const mailIn = (language: Language, promotion: Promotion = FULL) =>
  promotionMail(promotion, i18n.getFixedT(language));

/** The subject and the body a `mailto:` link carries, decoded. */
function decode(link: string): { to: string; subject: string; body: string } {
  const [to, query] = link.replace(/^mailto:/, "").split("?") as [string, string];
  const params = Object.fromEntries(
    query.split("&").map((pair) => {
      const [key, value] = pair.split("=") as [string, string];
      return [key, decodeURIComponent(value)];
    })
  );
  return { to, subject: params.subject!, body: params.body! };
}

describe("The promotion mail", () => {
  it("writes the merchant's consent, then what it gave, in the app's language", () => {
    const mail = mailIn("fr");
    expect(mail.subject).toBe("[Promotion] Café du Lac");
    expect(mail.body).toBe(
      [
        "Bonjour,",
        "",
        "Je représente ce commerce et j'accepte que sattle.me publie les informations ci-dessous, ainsi que le logo ou la photo joints, sur ses réseaux sociaux (X, LinkedIn, Instagram) et sur sattle.me, pour annoncer qu'il accepte le bitcoin.",
        "",
        "Commerce : Café du Lac",
        "Site web : https://cafe-du-lac.ch",
        "X : @cafedulac",
        "Instagram : @cafe.du.lac",
        "",
        "Je joins, si je le souhaite, un logo ou une photo de mon commerce.",
        "",
        "Ce mail doit être envoyé depuis l'adresse e-mail du commerce."
      ].join("\n")
    );
  });

  it("leaves out what the merchant did not give", () => {
    const { body } = mailIn("en", { ...FULL, x: null, instagram: null });
    expect(body).toContain("Business: Café du Lac\nWebsite: https://cafe-du-lac.ch\n\n");
    expect(body).not.toMatch(/^(X|Instagram):/m);
    expect(mailIn("en", { ...FULL, website: null }).body).toContain(
      "Business: Café du Lac\nX: @cafedulac\nInstagram: @cafe.du.lac\n\n"
    );
  });

  it("keeps the subject's tag in every language: what sorts the mail once received", () => {
    for (const language of LANGUAGES) {
      expect([language, mailIn(language).subject]).toEqual([language, "[Promotion] Café du Lac"]);
    }
  });

  it("is written in every language, never a key", () => {
    const keys = ["greeting", "consent", "attach", "sender", "to", "subject"] as const;
    for (const language of LANGUAGES) {
      const t = i18n.getFixedT(language);
      const english = i18n.getFixedT("en");
      const { body } = mailIn(language);
      expect(body).not.toMatch(/settings\.promotion|\{\{/);
      // Each line given, and the consent in the language's own words but in English.
      expect(body.split("\n").filter((line) => line !== "")).toHaveLength(8);
      for (const key of keys) {
        const text = t(`settings.promotion.mail.${key}`);
        expect(text).not.toMatch(/^settings\./);
        if (language !== "en") {
          expect([language, key, text]).not.toEqual([
            language,
            key,
            english(`settings.promotion.mail.${key}`)
          ]);
        }
      }
    }
  });

  it("gives its text to copy with where it goes and its subject", () => {
    const mail = mailIn("en");
    expect(promotionMailText(mail, i18n.getFixedT("en"))).toBe(
      `To: hello@sattle.me\nSubject: [Promotion] Café du Lac\n\n${mail.body}`
    );
    expect(promotionMailText(mailIn("fr"), i18n.getFixedT("fr"))).toMatch(
      /^À : hello@sattle\.me\nObjet : \[Promotion\] Café du Lac\n\nBonjour,\n/
    );
  });
});

describe("The promotion mail's link", () => {
  it("writes to hello@sattle.me, its line breaks as CRLF", () => {
    const { subject, body } = mailIn("fr");
    const link = promotionMailto(subject, body);
    expect(link.startsWith("mailto:hello@sattle.me?subject=%5BPromotion%5D%20Caf%C3%A9")).toBe(
      true
    );
    expect(link).toContain("%0D%0A");
    expect(link.replace(/%0D%0A/g, "")).not.toMatch(/%0A|%0D/);
    expect(decode(link)).toEqual({
      to: PROMOTION_EMAIL,
      subject,
      body: body.replace(/\n/g, "\r\n")
    });
  });

  it("stays under the 2,000 characters some mail apps cut, in every language", () => {
    for (const language of LANGUAGES) {
      const { subject, body } = mailIn(language);
      const length = promotionMailto(subject, body).length;
      expect([language, length < 2000]).toEqual([language, true]);
    }
  });

  it("is built as the support's, to its own address", () => {
    expect(promotionMailto("A", "b\nc")).toBe(
      supportMailto("A", "b\nc").replace("support@sattle.me", "hello@sattle.me")
    );
  });
});

describe("Opening the promotion mail in the apps", () => {
  afterEach(() => jest.restoreAllMocks());

  it("hands its link to the system", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const mail = mailIn("en");
    await expect(openPromotionMail(mail)).resolves.toBe("opened");
    expect(open).toHaveBeenCalledWith(promotionMailto(mail.subject, mail.body));
  });

  it("says there is no mail app when the system refuses it, the failure noted", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("No activity found"));
    await expect(openPromotionMail(mailIn("en"))).resolves.toBe("noMailApp");
    expect(
      readLog().entries.some((entry) => entry.event === "Opening the promotion mail failed")
    ).toBe(true);
  });
});

describe("Opening BTC Map in the apps", () => {
  afterEach(() => jest.restoreAllMocks());

  it("hands its map to the system, without waiting for it", () => {
    const open = jest.spyOn(Linking, "openURL").mockReturnValue(new Promise(() => undefined));
    expect(openBtcMap()).toBe("opened");
    expect(open).toHaveBeenCalledWith(BTC_MAP_ADD_URL);
    expect(BTC_MAP_ADD_URL).toBe("https://btcmap.org/map?add=nav");
  });

  it("notes the failure when the system refuses it", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("No activity found"));
    expect(openBtcMap()).toBe("opened");
    await new Promise((done) => setTimeout(done, 0));
    expect(readLog().entries.some((entry) => entry.event === "Opening BTC Map failed")).toBe(true);
  });
});
