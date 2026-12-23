import { fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { CodeRing, ringLeft, ringPath } from "@/features/terminal/CodeRing";
import { EndedRequest, lateCheckTime, SettlingPayment } from "@/features/terminal/LateCheck";
import { waitingLayout } from "@/features/terminal/waiting-layout";
import { qr } from "@/theme";

/*
 * A phone's charge screen: its rows and code by the window (waiting-layout.ts), the time left
 * around the code (CodeRing.tsx), and what its plate says once the request ended (LateCheck.tsx).
 */

describe("the charge screen's rows and code, by the window", () => {
  const COLUMN = 440;
  const android = { column: COLUMN, buttons: "round" } as const;
  const iphone = { column: COLUMN, buttons: "pair" } as const;

  it("closes the rows up before the code gets small", () => {
    expect(waitingLayout({ ...android, width: 390, height: 796 }).density).toBe("regular");
    expect(waitingLayout({ ...android, width: 360, height: 732 })).toEqual({
      density: "medium",
      code: 232
    });
    expect(waitingLayout({ ...iphone, width: 375, height: 647 })).toEqual({
      density: "compact",
      code: 242
    });
  });

  it("gives the code the room left, within the window's width and its own bounds", () => {
    const tall = waitingLayout({ ...android, width: 360, height: 1200 });
    expect(tall.code + 2 * 32).toBeLessThanOrEqual(360);
    expect(waitingLayout({ ...android, width: 1000, height: 1200 }).code).toBe(340);
    // A smaller phone scrolls, its code never under the size a phone reads.
    expect(waitingLayout({ ...iphone, width: 320, height: 480 }).code).toBe(qr.size);
  });

  it("leaves room for what else shows", () => {
    const plain = waitingLayout({ ...iphone, width: 390, height: 760 });
    const more = waitingLayout({ ...iphone, width: 390, height: 760, extra: 31 });
    expect(more).toEqual({ density: plain.density, code: plain.code - 31 });
  });

  it("counts the domain and note's row, its gap the density's, only when it shows", () => {
    const sized = (height: number, saleRow: boolean) =>
      waitingLayout({ ...android, width: 390, height, saleRow });
    expect(sized(796, false)).toEqual({ density: "regular", code: 280 });
    expect(sized(796, true)).toEqual({ density: "regular", code: 236 });
    // Its 30 and the medium rows' gap of 11.
    expect(sized(780, true)).toEqual({ density: "medium", code: 239 });
    // Small phones: the code fills the room left (or the width), not raised to its floor, which
    // would scroll.
    expect(waitingLayout({ ...android, width: 360, height: 732, saleRow: true })).toEqual({
      density: "compact",
      code: 252
    });
    expect(waitingLayout({ ...iphone, width: 375, height: 647, saleRow: true })).toEqual({
      density: "compact",
      code: 206
    });
  });
});

describe("the time left around the code", () => {
  it("draws the ring clockwise, from the right of its break to the left", () => {
    const { d } = ringPath(296, 100);
    // Rounded corners of 34 (their line's middle), the break of 100 in the middle of the top.
    expect(d).toMatch(/^M198 2H260A34 34 0 0 1 294 36V260/);
    expect(d).toMatch(/H98$/);
  });

  it("measures it", () => {
    // The top's two parts, three sides and four quarter circles.
    expect(ringPath(296, 100).length).toBeCloseTo(2 * 62 + 3 * 224 + 2 * Math.PI * 34, 5);
    // A break wider than the top's straight part goes into the corners: shorter, still drawn.
    const wide = ringPath(296, 250);
    expect(wide.length).toBeLessThan(3 * 224 + 2 * Math.PI * 34);
    expect(wide.length).toBeGreaterThan(3 * 224);
  });

  it("empties from the right of the time: what is left is the path's end", () => {
    expect(ringLeft(1000, 1)).toEqual({ strokeDasharray: [1000, 1000], strokeDashoffset: 0 });
    // A quarter gone, at the start; 750 left, up to the end.
    expect(ringLeft(1000, 0.75)).toEqual({
      strokeDasharray: [750, 1000],
      strokeDashoffset: -250
    });
    expect(ringLeft(1000, 0)).toBeNull();
    expect(ringLeft(1000, 2)).toEqual(ringLeft(1000, 1));
  });

  it("tells the time to screen readers with its label, written only when asked", async () => {
    const view = await render(
      <CodeRing size={232} label="Expires in" seconds={582} progress={0.97}>
        {null}
      </CodeRing>
    );
    expect(screen.getByRole("timer", { name: "Expires in 09:42" })).toBeTruthy();
    expect(screen.queryByText("Expires in")).toBeNull();
    await view.rerender(
      <CodeRing size={232} label="Check ends in" caption seconds={90} progress={0.75}>
        {null}
      </CodeRing>
    );
    expect(screen.getByText("Check ends in")).toBeTruthy();
    await view.rerender(
      <CodeRing size={232} label="Expires in" seconds={582} progress={0.97} hidden>
        {null}
      </CodeRing>
    );
    expect(screen.queryByRole("timer")).toBeNull();
  });
});

describe("the check of an ended request", () => {
  it("counts down to its end, waits for its last answer at zero, then is hidden", () => {
    expect(lateCheckTime(1000, 940)).toEqual({ seconds: 60, progress: 0.5, hidden: false });
    expect(lateCheckTime(1000, 1001)).toEqual({ seconds: 0, progress: 0, hidden: false });
    expect(lateCheckTime(1000, 1060).hidden).toBe(true);
    expect(lateCheckTime(null, 940).hidden).toBe(true);
  });
});

describe("a request ended, in the code's plate", () => {
  const sizeOf = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style).fontSize;

  it.each([
    ["expired", EndedRequest, "Request expired", "request-ended"],
    ["being checked", SettlingPayment, "Payment received, being checked", "payment-settling"]
  ])("is written large at the point of sale only (%s)", async (_, Ended, title, testID) => {
    const payer = await render(<Ended desktop={false} />);
    const small = sizeOf(title);
    await payer.unmount();
    await render(<Ended desktop={false} plate={264} />);
    expect(small).toBeLessThan(28);
    expect(sizeOf(title)).toBe(28);
    // Too high for its plate in a long language: the title one size down.
    await fireEvent(screen.getByTestId(testID), "layout", {
      nativeEvent: { layout: { height: 263 } }
    });
    expect(sizeOf(title)).toBe(19);
  });
});
