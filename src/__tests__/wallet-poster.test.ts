import { render } from "@testing-library/react-native";
import { createElement } from "react";
import { Platform } from "react-native";

import { printPdf, sharePdf } from "@/features/invoices/pdf";
import {
  PHRASE_MAX_LENGTH,
  POSTER_MARGINS,
  posterFileName,
  posterHtml,
  type PosterOptions
} from "@/features/wallet/poster/poster-html";
import { PosterPreview } from "@/features/wallet/poster/PosterPreview.web";
import i18n from "@/i18n";
import { LANGUAGES } from "@/i18n/languages";
import { readLog, resetLog } from "@/lib/log/log";
import { leavingForSystemUi, resetSystemUi } from "@/lib/system-ui";

import type * as PrintFake from "../../jest/expo-print";
import type * as SharingFake from "../../jest/expo-sharing";

/* The poster of "Receive": its document, its file, and how the apps print it. */

const print = jest.requireMock<typeof PrintFake>("expo-print");
const sharing = jest.requireMock<typeof SharingFake>("expo-sharing");

const ADDRESS = "sattleme02c6047f94@breez.tips";
const LOGO = "data:image/png;base64,iVBORw0KGgo=";

function html(patch: Partial<PosterOptions> = {}): string {
  const language = patch.language ?? "en";
  const t = i18n.getFixedT(language);
  return posterHtml({
    businessName: "Fine Bakery",
    address: ADDRESS,
    logo: null,
    phrase: t("wallet.poster.printed.tip"),
    format: "a4",
    language,
    t,
    fontFaces: "",
    ...patch
  });
}

/** The document without its head (its title and its CSS). */
function body(document: string): string {
  return document.slice(document.indexOf("<body>"));
}

describe("posterHtml", () => {
  it("lays out the business, the phrase, the code, the address, then how to pay", () => {
    const page = body(html());
    const order = [
      "Fine Bakery",
      "Leave a tip in bitcoin",
      '<div class="qr"><svg',
      "Lightning</div>",
      ADDRESS,
      "Scan with your Lightning wallet and choose the amount.",
      "Powered by"
    ].map((part) => page.indexOf(part));
    expect(order).not.toContain(-1);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("holds two posters alike on its two halves", () => {
    const halves = body(html({ format: "a5" }))
      .split('<section class="half">')
      .slice(1);
    expect(halves).toHaveLength(2);
    for (const half of halves) {
      expect(half.match(/<div class="qr"><svg/g)).toHaveLength(1);
      for (const part of ["Fine Bakery", "Leave a tip in bitcoin", ADDRESS, "Powered by"]) {
        expect(half).toContain(part);
      }
    }
  });

  it("is written in its language, for tips and donations, never asking to pay", () => {
    const pages = LANGUAGES.map((language) => {
      const t = i18n.getFixedT(language);
      for (const phrase of ["tip", "donation"] as const) {
        const page = html({ language, phrase: t(`wallet.poster.printed.${phrase}`) });
        expect(page).toContain(`<html lang="${language}">`);
        expect(body(page)).toMatch(/bitcoin/i);
        expect(body(page)).not.toMatch(/\b(pay|payez|payer|zahlen|paga|pagar|pague|maksa)\b/i);
      }
      return body(html({ language }));
    });
    // Each its own, but Switzerland's German, which is Germany's here.
    expect(new Set(pages).size).toBe(LANGUAGES.length - 1);
  });

  it("escapes what the merchant typed", () => {
    const page = html({ businessName: "<b>Bob</b> & Co", phrase: '"Thanks" <script>' });
    expect(page).not.toContain("<b>");
    expect(page).not.toContain("<script");
    expect(body(page)).toContain("&lt;b&gt;Bob&lt;/b&gt; &amp; Co");
    expect(body(page)).toContain("&lt;script&gt;");
  });

  it("leaves the phrase out when there is none", () => {
    expect(body(html({ phrase: "" }))).not.toContain('<p class="phrase');
  });

  it("sizes the phrase to its room, capitals counted wider", () => {
    const size = (phrase: string) => /<p class="phrase (p\d)">/.exec(html({ phrase }))?.[1];
    expect(size("Thank you")).toBe("p1");
    expect(size("Leave a tip in bitcoin")).toBe("p2");
    expect(size("x".repeat(PHRASE_MAX_LENGTH))).toBe("p4");
    expect(size("X".repeat(PHRASE_MAX_LENGTH))).toBe("p5");
  });

  it("shows the full logo, an image of the app's alone", () => {
    expect(body(html({ logo: LOGO }))).toContain(`<img class="mark" src="${LOGO}"`);
    for (const logo of [null, "https://example.com/logo.png", 'data:image/png;base64,"onerror=']) {
      expect(body(html({ logo }))).not.toContain("<img");
    }
  });

  it("draws the same page as its preview, at the width of its view", () => {
    const preview = html({ preview: true });
    expect(body(preview)).toBe(body(html()));
    expect(preview).toContain("--m: calc(100vw / 210)");
    expect(html()).toContain("--m: 1mm");
  });

  it("names its file after the poster and the business", () => {
    const t = i18n.getFixedT("en");
    expect(posterFileName("Fine Bakery / Geneva", t)).toBe("Poster-Fine-Bakery-Geneva.pdf");
  });
});

describe("the preview on the web", () => {
  it("is a frame without script nor navigation, out of the keyboard's reach", async () => {
    const frame = await render(createElement(PosterPreview, { html: "<p>x</p>" }));
    expect(frame.toJSON()).toMatchObject({
      type: "iframe",
      props: {
        srcDoc: "<p>x</p>",
        sandbox: "allow-same-origin",
        tabIndex: -1,
        "aria-hidden": true
      }
    });
  });
});

describe("printing the poster in the apps", () => {
  const logged = () => readLog().entries.map((entry) => entry.event);
  const run = () => printPdf("<html><head></head></html>", "Poster.pdf", POSTER_MARGINS);

  beforeEach(() => {
    print.resetPrint();
    sharing.resetSharing();
    resetLog();
    resetSystemUi();
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("opens the print dialog with the PDF made, without margins", async () => {
    await run();
    expect(print.printed).toHaveLength(1);
    expect(print.printed[0]!.uri).toMatch(/Poster\.pdf$/);
    expect(sharing.shared).toHaveLength(0);
    jest.replaceProperty(Platform, "OS", "android");
    await run();
    expect(print.files.at(-1)!.html).toContain("margin: 0mm 0mm 0mm 0mm");
  });

  it.each([
    ["android", "trip"],
    ["ios", null]
  ] as const)("once the dialog is asked for on %s, leaving the app is: %s", async (os, left) => {
    jest.replaceProperty(Platform, "OS", os);
    await run();
    expect(leavingForSystemUi()).toBe(left);
  });

  it("says nothing of a dialog dismissed, and rejects with any other failure", async () => {
    const asked = jest.spyOn(print, "printAsync");
    asked.mockRejectedValueOnce(
      Object.assign(new Error("Printing did not complete"), { code: "ERR_PRINT_INCOMPLETE" })
    );
    await expect(run()).resolves.toBeUndefined();
    asked.mockRejectedValueOnce(new Error("No printer"));
    await expect(run()).rejects.toThrow("No printer");
  });

  it.each([
    ["printed", run],
    ["shared", () => sharePdf("<html></html>", "Poster", "Poster.pdf", POSTER_MARGINS, true)]
  ])("logs a poster %s that took more than its page, and goes on", async (_, make) => {
    await make();
    expect(logged()).toEqual([]);
    jest
      .spyOn(print, "printToFileAsync")
      .mockResolvedValueOnce({ uri: "file:///cache/Print/1.pdf", numberOfPages: 2 });
    await make();
    expect(logged()).toContain("A document of one page took more");
    expect(print.printed.length + sharing.shared.length).toBe(2);
  });
});
