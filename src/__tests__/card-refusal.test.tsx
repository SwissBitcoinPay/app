import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import type { TestInstance } from "test-renderer";

import { CodePlate } from "@/components/ui/CodePlate";
import { failureMessage } from "@/features/tap-to-pay/BankCardParts";
import {
  cardRefusalOf,
  cleanServiceReason,
  nfcStartRefusal
} from "@/features/terminal/card-refusal";
import {
  CardRefusalVeil,
  REASON_STEPS,
  REFUSAL_SHOWN_MS,
  refusalStep
} from "@/features/terminal/CardRefusalVeil";
import i18n from "@/i18n";
import { LANGUAGES } from "@/i18n/languages";
import { LnurlError } from "@/lib/lightning/lnurl";
import { radius } from "@/theme";

const t = i18n.getFixedT("en");
const NFC_FAILURES = ["refused", "off", "unavailable"] as const;
const ch = (code: number) => String.fromCodePoint(code);

describe("cleanServiceReason", () => {
  it("keeps the service's words as they came", () => {
    const words =
      "New merchant: the cardholder must approve it in their sattle.me app, then present the card again.";
    expect(cleanServiceReason(words)).toBe(words);
    expect(cleanServiceReason("Withdraw link has been used up 🥐")).toBe(
      "Withdraw link has been used up 🥐"
    );
    // Joiners stay: an emoji of several characters, a script that needs them.
    const family = `${ch(0x1f468)}${ch(0x200d)}${ch(0x1f469)}${ch(0x200d)}${ch(0x1f467)}`;
    expect(cleanServiceReason(`Thanks ${family}`)).toBe(`Thanks ${family}`);
  });

  it("drops what prints nothing or reorders the text, and keeps it on one line", () => {
    // A right-to-left override would show "Payment accepted" read backwards, and tags hide text.
    const override = `${ch(0x202e)}detpecca tnemyaP${ch(0x202c)}`;
    expect(cleanServiceReason(override)).toBe("detpecca tnemyaP");
    const tags = [..."hidden"].map((c) => ch(0xe0000 + c.charCodeAt(0))).join("");
    expect(cleanServiceReason(`Refused${tags}`)).toBe("Refused");
    expect(cleanServiceReason(`a${ch(0x200b)}b${ch(0xfeff)}c${ch(0xad)}d${ch(0x2066)}e`)).toBe(
      "abcde"
    );
    expect(cleanServiceReason(`  Balance\n\ntoo low\t${ch(0x2028)}${ch(0)}!  `)).toBe(
      "Balance too low !"
    );
  });

  it("is empty when nothing visible is left", () => {
    expect(cleanServiceReason("")).toBe("");
    expect(cleanServiceReason(` \n${ch(0x200b)}${ch(0x202e)} `)).toBe("");
  });

  it('cuts at 200 UTF-16 code units, never inside a surrogate pair, ending with "…"', () => {
    const long = cleanServiceReason("x".repeat(500));
    expect(long).toBe(`${"x".repeat(199)}…`);
    expect(long.length).toBe(200);
    // 🥐 takes code units 198 and 199: left out whole rather than cut in half.
    expect(cleanServiceReason(`${"x".repeat(198)}🥐${"y".repeat(10)}`)).toBe(`${"x".repeat(198)}…`);
    expect(cleanServiceReason("x".repeat(200))).toBe("x".repeat(200));
  });
});

describe("cardRefusalOf", () => {
  it('shows a service\'s reason under "Card declined", whatever it says', () => {
    expect(
      cardRefusalOf(new LnurlError("service", "GET …", "Insufficient card balance."), t)
    ).toEqual({ title: "Card declined", message: "Insufficient card balance." });
    // Even words that would read as a success stay a refusal: only the invoice's check says paid.
    expect(cardRefusalOf(new LnurlError("service", "GET …", "Payment accepted"), t)).toEqual({
      title: "Card declined",
      message: "Payment accepted"
    });
  });

  it("says so in the point of sale's words when the service gave no reason", () => {
    const noReason = {
      title: "Card declined",
      message: "The card's service gave no reason.",
      next: "Present the card again."
    };
    expect(cardRefusalOf(new LnurlError("service", "GET …", ""), t)).toEqual(noReason);
    expect(cardRefusalOf(new LnurlError("service", "GET …", null), t)).toEqual(noReason);
    expect(cardRefusalOf(new LnurlError("service", "GET …", ` ${ch(0x200b)} `), t)).toEqual(
      noReason
    );
  });

  it("tells what the point of sale knows itself, never as the service's words", () => {
    expect(
      cardRefusalOf(new LnurlError("outOfRange", "Amount outside the card's limits"), t)
    ).toEqual({
      title: "Card declined",
      message: "The amount is outside the card's limits."
    });
    expect(cardRefusalOf(new LnurlError("network", "GET … failed"), t)).toEqual({
      title: "Card payment interrupted",
      message: "The card's service did not answer.",
      next: "Present the card again."
    });
    const unread = {
      title: "Card not read",
      message: "This is not a payment card that can be read here.",
      next: "Present it again."
    };
    expect(cardRefusalOf(new LnurlError("invalidResponse", "not a withdrawRequest"), t)).toEqual(
      unread
    );
    expect(cardRefusalOf(new Error("Not an LNURL"), t)).toEqual(unread);
    expect(cardRefusalOf("tag lost", t)).toEqual(unread);
  });

  it("has every sentence in every language", () => {
    for (const language of LANGUAGES) {
      const lt = i18n.getFixedT(language);
      for (const error of [
        new LnurlError("service", "", ""),
        new LnurlError("outOfRange", ""),
        new LnurlError("network", ""),
        new Error("x")
      ]) {
        const refusal = cardRefusalOf(error, lt);
        expect(refusal.title).not.toMatch(/^pos\./);
        expect(refusal.message).not.toMatch(/^pos\./);
        expect(refusal.next ?? "").not.toMatch(/^pos\./);
      }
      for (const failure of NFC_FAILURES) {
        const { title, message, next } = nfcStartRefusal(failure, lt);
        for (const text of [title, message, next]) expect(text).not.toMatch(/^pos\./);
      }
      expect(lt("pos.boltcard.refusal.showCode")).not.toMatch(/^pos\./);
    }
  });
});

describe("nfcStartRefusal", () => {
  it("says what stops the reader and how to go on, never that a card was not read", () => {
    expect(NFC_FAILURES.map((failure) => nfcStartRefusal(failure, t))).toEqual([
      {
        title: "NFC not allowed",
        message: "The browser does not allow NFC for this site.",
        next: "Tap “BoltCard” again and accept the request. If nothing is asked, allow NFC for this site in the browser's settings."
      },
      {
        title: "NFC is off",
        message: "The phone's NFC is turned off.",
        next: "Turn it on in the phone's settings, then tap “BoltCard” again."
      },
      {
        title: "NFC reading unavailable",
        message: "The NFC reader did not start.",
        next: "Try again."
      }
    ]);
  });
});

describe("the point of sale's refusals", () => {
  // "Show the code" says it already, on the button under them.
  it("never tell to have the code scanned, in any language", () => {
    const scanning = /scan|skann|escane|scansion|ler o código/i;
    for (const language of LANGUAGES) {
      const lt = i18n.getFixedT(language);
      const failures = ["timedOut", "network", "other"] as const;
      const refusals = [
        new LnurlError("service", "", ""),
        new LnurlError("outOfRange", ""),
        new LnurlError("network", ""),
        new Error("x")
      ].map((error) => cardRefusalOf(error, lt));
      const texts = [
        ...refusals.flatMap(({ message, next }) => [message, next ?? ""]),
        ...NFC_FAILURES.map((failure) => nfcStartRefusal(failure, lt)).flatMap(
          ({ message, next }) => [message, next]
        ),
        ...failures.map((failure) => failureMessage(failure, true, lt)),
        lt("bankCard.pos.declined"),
        lt("bankCard.pos.declinedNext"),
        lt("pos.phoneTap.failed")
      ];
      expect([language, texts.filter((text) => scanning.test(text))]).toEqual([language, []]);
    }
  });

  it("read as one text where no code shows (the settings)", () => {
    expect(failureMessage("network", true, t)).toBe(
      "Stripe is not answering. Check the connection, then try again."
    );
  });
});

describe("the refusal over the code", () => {
  const refusal = { title: "Card declined", message: "Insufficient card balance." };

  it("shows the refusal over the blurred code, and the code again after its time", async () => {
    jest.useFakeTimers({ now: Date.now(), doNotFake: ["queueMicrotask", "nextTick"] });
    try {
      const onDone = jest.fn();
      await render(<CardRefusalVeil refusal={refusal} plate={280} onDone={onDone} />);
      expect(screen.getByTestId("card-refusal-message")).toHaveTextContent(
        "Insufficient card balance."
      );
      expect(screen.getByText("Card declined")).toBeTruthy();
      expect(screen.getByText("Show the code")).toBeTruthy();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(REFUSAL_SHOWN_MS - 500);
      });
      expect(onDone).not.toHaveBeenCalled();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(500);
      });
      expect(onDone).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('gives the code back at once when "Show the code" is pressed', async () => {
    const onDone = jest.fn();
    await render(<CardRefusalVeil refusal={refusal} plate={388} onDone={onDone} />);
    fireEvent.press(screen.getByTestId("card-refusal-show-code"));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("goes past the white plate under it on every side, none of its corners seen", async () => {
    await render(<CardRefusalVeil refusal={refusal} plate={268} onDone={() => undefined} />);
    const veil = StyleSheet.flatten(screen.getByTestId("card-refusal").props.style);
    expect(veil.margin).toBeLessThan(0);
    // The same centres of its corners as the plate's.
    expect(veil.borderRadius).toBe(radius.lg - Number(veil.margin));
  });

  /** The veil laid out: its texts as high as `heights` says at each size of the reason. */
  async function layOut(heights: number[], buttons = 44) {
    const texts = () => screen.getByTestId("card-refusal").children[0] as TestInstance;
    const buttonsRow = screen.getByTestId("card-refusal").children[1] as TestInstance;
    await fireEvent(buttonsRow, "layout", { nativeEvent: { layout: { height: buttons } } });
    for (const height of heights) await fireEvent(texts(), "contentSizeChange", 200, height);
  }
  const sizeOf = (testID: string) =>
    StyleSheet.flatten(screen.getByTestId(testID).props.style).fontSize;
  const shown = () =>
    StyleSheet.flatten((screen.getByTestId("card-refusal").children[0] as TestInstance).props.style)
      .opacity !== 0;

  it("writes the reason in the greatest size its plate holds, unseen until it is known", async () => {
    const words = { ...refusal, next: "Try another card." };
    await render(<CardRefusalVeil refusal={words} plate={264} onDone={() => undefined} />);
    expect(shown()).toBe(false);
    await layOut([400]);
    expect(shown()).toBe(false);
    expect(sizeOf("card-refusal-message")).toBe(19);
    await layOut([300, 260]);
    expect(sizeOf("card-refusal-message")).toBe(15);
    expect(sizeOf("card-refusal-next")).toBe(13.5);
    // Never smaller: past it, the texts scroll over the buttons.
    await layOut([240]);
    expect(sizeOf("card-refusal-message")).toBe(15);
    expect(shown()).toBe(true);
  });

  it("keeps the greatest size when all fits, its “what to do” large too", async () => {
    const words = { ...refusal, next: "Try another card." };
    await render(<CardRefusalVeil refusal={words} plate={388} onDone={() => undefined} />);
    await layOut([180]);
    expect(shown()).toBe(true);
    expect(sizeOf("card-refusal-message")).toBe(28);
    expect(sizeOf("card-refusal-next")).toBe(17);
  });

  it("goes one size down at a time, never past the smallest", () => {
    expect(REASON_STEPS.map(({ reason }) => reason.fontSize)).toEqual([28, 19, 17, 15]);
    expect(refusalStep(0, 201, 200)).toBe(1);
    expect(refusalStep(1, 200, 200)).toBe(1);
    expect(refusalStep(3, 500, 200)).toBe(3);
  });

  it("sets the icon over a title of two lines", async () => {
    await render(<CardRefusalVeil refusal={refusal} plate={264} onDone={() => undefined} />);
    const head = () => StyleSheet.flatten(screen.getByText("Card declined").parent!.props.style);
    expect(head().flexDirection).toBe("row");
    await fireEvent(screen.getByText("Card declined"), "layout", {
      nativeEvent: { layout: { height: 48 } }
    });
    expect(head().flexDirection).toBe("column");
  });

  it("leaves no empty line without anything to do, is an alert, and keeps its other action", async () => {
    const onPress = jest.fn();
    await render(
      <CardRefusalVeil
        refusal={refusal}
        plate={264}
        onDone={() => undefined}
        action={{ label: "Send a receipt", icon: "receipt", onPress, testID: "receipt" }}
      />
    );
    expect(screen.queryByTestId("card-refusal-next")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("Insufficient card balance.", {
      exact: false
    });
    await fireEvent.press(screen.getByTestId("receipt"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("is drawn over a code only, and gives way to a payment seen", async () => {
    const notice = <CardRefusalVeil refusal={refusal} plate={264} onDone={() => undefined} />;
    const view = await render(<CodePlate value="lnbc1test" size={216} notice={notice} />);
    expect(screen.getByTestId("card-refusal")).toBeTruthy();
    expect(screen.getByTestId("qr-blurred", { includeHiddenElements: true })).toBeTruthy();
    // The code is no longer offered to screen readers: the refusal is.
    expect(
      screen.getByTestId("qr-code", { includeHiddenElements: true }).props["aria-hidden"]
    ).toBe(true);
    // A payment seen: its own blur and spinner, the refusal gone.
    await view.rerender(<CodePlate value="lnbc1test" size={216} blurred notice={notice} />);
    expect(screen.queryByTestId("card-refusal")).toBeNull();
    expect(screen.getByTestId("qr-spinner", { includeHiddenElements: true })).toBeTruthy();
    // No code (an invoice being made): nothing to say over it.
    await view.rerender(<CodePlate value={null} size={216} notice={notice} />);
    expect(screen.queryByTestId("card-refusal")).toBeNull();
  });
});
