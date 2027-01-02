import { withLinkedSale, type LinkedSale } from "@/features/activity/declared-links";

jest.mock("../lib/log/log", () => ({ logFailure: jest.fn(), logEvent: jest.fn() }));

const { logFailure } = jest.requireMock<{ logFailure: jest.Mock }>("../lib/log/log");

const AUTHOR = "ab".repeat(32);
const HASH = "cd".repeat(32);

const linked = (fiat: LinkedSale["fiat"]): ReadonlyMap<string, LinkedSale> =>
  new Map([
    [
      AUTHOR,
      {
        fiat,
        note: "Café",
        taker: { kind: "you" },
        counted: null,
        link: { id: "ef".repeat(32), key: new Uint8Array(32), relays: [] }
      }
    ]
  ]);

beforeEach(() => {
  logFailure.mockClear();
});

describe("a declaration and its sale's link", () => {
  it("tells no difference for the same amount recorded with other decimals", () => {
    // 1 500 HUF declared with 0 decimals (CLDR 48 on the web), its link with 2.
    const declared = {
      author: AUTHOR,
      fiat: { minor: 1500, digits: 0, currency: "HUF" },
      note: "Café"
    };
    const read = withLinkedSale(
      declared,
      HASH,
      linked({ minor: 150_000, digits: 2, currency: "HUF" })
    );
    expect(read).toMatchObject({ fiat: { minor: 150_000, digits: 2, currency: "HUF" } });
    expect(logFailure).not.toHaveBeenCalled();
  });

  it("tells another amount, another currency, or digits that would be lost", () => {
    const declared = {
      author: AUTHOR,
      fiat: { minor: 15, digits: 0, currency: "HUF" },
      note: "Café"
    };
    for (const fiat of [
      { minor: 1501, digits: 2, currency: "HUF" },
      { minor: 1500, digits: 2, currency: "CHF" },
      { minor: 15, digits: 0, currency: "CZK" }
    ]) {
      logFailure.mockClear();
      withLinkedSale(declared, HASH, linked(fiat));
      expect(logFailure).toHaveBeenCalledWith("A declaration differed from its sale's link");
    }
  });
});
