import createQrCode from "qrcode-generator";

import { KEPT, prepareQrCodes, qrRuns, type QrLevel } from "@/components/ui/qr-modules";
import { logFailure } from "@/lib/log/log";
import { paymentUri } from "@/lib/onchain/bip21";

import { taprootAddress } from "../../jest/bitcoin";
import { encodeBech32 } from "../../jest/lightning";

/*
 * The modules of the QR codes (qr-modules.ts): which codes are kept, their path, and those made
 * ahead of their drawing.
 */

// The real generator, its codes counted.
jest.mock("qrcode-generator", () => jest.fn(jest.requireActual("qrcode-generator")));
jest.mock("../lib/log/log", () => ({
  ...jest.requireActual("../lib/log/log"),
  logFailure: jest.fn()
}));

const made = jest.mocked(createQrCode);

type Code = { value: string; level: QrLevel };

/** Codes no other test asks for: the codes kept outlive a test. */
let asked = 0;
function codes(count: number): Code[] {
  asked += 1;
  return Array.from({ length: count }, (_, n) => ({ value: `test-${asked}-${n}`, level: "M" }));
}

/** A sale's three codes, as saleCodes gives them. */
function saleOf(): Code[] {
  const [{ value }] = codes(1);
  return [
    { value: `lightning:${value}`, level: "Q" },
    { value: `bitcoin:${value}?lightning=${value}`, level: "M" },
    { value: `bitcoin:${value}`, level: "Q" }
  ];
}

const draw = (all: Code[]) => all.map(({ value, level }) => qrRuns(value, level));

beforeEach(() => {
  made.mockClear();
  jest.mocked(logFailure).mockClear();
});

describe("the codes kept", () => {
  it("makes a sale's three codes once, whatever the order they are chosen in", () => {
    const [lightning, both, onchain] = saleOf();
    draw([both, lightning, onchain, both, onchain, lightning, both, lightning]);
    expect(made).toHaveBeenCalledTimes(3);
  });

  it("tells apart the levels of a value", () => {
    const [{ value }] = codes(1);
    expect(qrRuns(value, "Q")).not.toBe(qrRuns(value, "M"));
    expect(made).toHaveBeenCalledTimes(2);
  });

  it("drops the code unused for the longest", () => {
    const [first, second, ...others] = codes(KEPT + 1);
    draw([first, second, ...others.slice(1)]);
    // Used again: the second is now the oldest.
    draw([first, others[0]]);
    expect(made).toHaveBeenCalledTimes(KEPT + 1);
    draw([first, ...others]);
    expect(made).toHaveBeenCalledTimes(KEPT + 1);
    draw([second]);
    expect(made).toHaveBeenCalledTimes(KEPT + 2);
  });
});

it("draws each run of dark modules as a part of the path", () => {
  const [{ value }] = codes(1);
  const { count, rows, path } = qrRuns(value);
  const parts = [...path.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)];
  // Nothing else in it.
  expect(parts.map(([part]) => part).join("")).toBe(path);
  expect(
    parts.map(([, start, row, length]) => ({ row: +row, start: +start, length: +length }))
  ).toEqual(rows.flatMap((runs, row) => runs.map((run) => ({ row, ...run }))));
  for (const [, start, row, length, back] of parts) {
    expect(back).toBe(length);
    expect(+start + +length).toBeLessThanOrEqual(count);
    expect(+row).toBeLessThan(count);
  }
});

describe("the modules", () => {
  /** The rows of `value`'s code, dark modules as true, its text in one segment of bytes. */
  function inBytes(value: string, level: QrLevel): boolean[][] {
    const code = createQrCode(0, level);
    code.addData(value);
    code.make();
    const sides = Array.from({ length: code.getModuleCount() }, (_, n) => n);
    return sides.map((row) => sides.map((col) => code.isDark(row, col)));
  }

  it("are those of the text in bytes for anything but a payment", () => {
    const link = "https://app.example.com/pay#aBcD-1234";
    const { count, rows } = qrRuns(link);
    const drawn = rows.map((runs) => {
      const row: boolean[] = Array(count).fill(false);
      for (const { start, length } of runs) row.fill(true, start, start + length);
      return row;
    });
    expect(drawn).toEqual(inBytes(link, "M"));
  });

  it("are fewer for a payment: 69 on a side instead of 81 for both networks", () => {
    const hrp = "lnbc21u";
    // 340 characters: the prefix, its separator, the words, a checksum of 6.
    const invoice = encodeBech32(hrp, Array(340 - hrp.length - 7).fill(1));
    const both = paymentUri({ address: taprootAddress(7), sats: 2100n, invoice });
    expect(inBytes(both, "M")).toHaveLength(81);
    expect(qrRuns(both, "M").count).toBe(69);
    expect(inBytes(`lightning:${invoice}`, "Q")).toHaveLength(85);
    expect(qrRuns(`lightning:${invoice}`, "Q").count).toBe(73);
  });
});

describe("codes made ahead", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("makes nothing at once, then one code per task", () => {
    const sale = saleOf();
    prepareQrCodes(sale);
    expect(made).not.toHaveBeenCalled();
    for (const count of [1, 2, 3]) {
      jest.advanceTimersToNextTimer();
      expect(made).toHaveBeenCalledTimes(count);
    }
    expect(jest.getTimerCount()).toBe(0);
    draw(sale);
    expect(made).toHaveBeenCalledTimes(3);
  });

  it("does not make again the code already shown", () => {
    const sale = saleOf();
    draw([sale[1]]);
    prepareQrCodes(sale);
    jest.runAllTimers();
    expect(made).toHaveBeenCalledTimes(3);
  });

  it("stops once cancelled", () => {
    const stop = prepareQrCodes(saleOf());
    jest.advanceTimersToNextTimer();
    stop();
    jest.runAllTimers();
    expect(made).toHaveBeenCalledTimes(1);
  });

  it("logs a value too long for a code, and makes the next ones", () => {
    const [before, after] = codes(2);
    prepareQrCodes([before, { value: "x".repeat(5000), level: "Q" }, after]);
    expect(() => jest.runAllTimers()).not.toThrow();
    expect(logFailure).toHaveBeenCalledTimes(1);
    expect(logFailure).toHaveBeenCalledWith("Preparing a QR code failed", expect.anything());
    made.mockClear();
    draw([before, after]);
    expect(made).not.toHaveBeenCalled();
  });
});
