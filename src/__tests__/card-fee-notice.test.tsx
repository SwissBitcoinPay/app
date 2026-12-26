import "@/i18n";

import { render, screen } from "@testing-library/react-native";

import { closeAccount } from "@/features/account/session";
import { CardFeeNotice } from "@/features/card/CardFeeNotice";
import { rowNetPart, rowSattleFee } from "@/features/card/history-format";
import type { CardHistoryRow } from "@/features/card/history-view";
import { feeDayStart } from "@/lib/fees/fee-day";

import { openCardHolderAccount, openMerchantAccount } from "../../jest/account";

/*
 * sattle.me's fee on a card's top-ups from another wallet: announced before its date and after
 * (src/features/card/CardFeeNotice.tsx), told in the card's history (history-format.ts).
 */

jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));

/** 1 February 2027 in Zurich. */
const START = feeDayStart(31);

beforeEach(() => {
  process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS = `spark1${"03".repeat(33)}`;
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  closeAccount();
  delete process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS;
  jest.restoreAllMocks();
});

const at = (seconds: number) => jest.spyOn(Date, "now").mockReturnValue(seconds * 1000);

it("tells the rate and its date before it starts, then the rate alone", async () => {
  at(START - 1);
  const { rerender } = await render(<CardFeeNotice />);
  expect(screen.getByTestId("card-fee-notice")).toHaveTextContent(
    /sattle.me fee: 0.5%.*from another wallet, from .*1 .*February.* 2027|February 1, 2027/
  );
  at(START);
  await rerender(<CardFeeNotice key="after" />);
  expect(screen.getByTestId("card-fee-notice")).toHaveTextContent(
    /On what the card receives from another wallet\.$/
  );
});

it("says a merchant's top-ups from the balance are free, not to a card holder without one", async () => {
  await openMerchantAccount();
  const { rerender } = await render(<CardFeeNotice adding />);
  expect(screen.getByTestId("card-fee-notice")).toHaveTextContent(/Free from your main balance/);
  closeAccount();
  await openCardHolderAccount();
  await rerender(<CardFeeNotice adding key="holder" />);
  expect(screen.getByTestId("card-fee-notice")).not.toHaveTextContent(/main balance/);
});

it("announces and tells nothing in a build that takes no fee", async () => {
  delete process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS;
  await render(<CardFeeNotice adding />);
  expect(screen.queryByTestId("card-fee-notice")).toBeNull();
  expect(rowSattleFee(recharge("invoice"))).toBeNull();
});

/** A top-up of 20 100 sats, worth 20.10 CHF, on the first day of the fees. */
function recharge(way: "main" | "invoice", patch: object = {}): CardHistoryRow {
  return {
    kind: "movement",
    movement: {
      kind: "recharge",
      way,
      at: START * 1000,
      amountSats: 20_100n,
      value: { minor: 2_010, digits: 2, currency: "CHF" }
    },
    ...patch
  } as unknown as CardHistoryRow;
}

it("is told on a top-up from outside, taken off the day's net, and on nothing else", () => {
  expect(rowSattleFee(recharge("invoice"))).toBe(100n);
  expect(rowNetPart(recharge("invoice"))).toMatchObject({ way: "in", sats: 20_000n });
  expect(rowSattleFee(recharge("main"))).toBeNull();
  expect(rowSattleFee(recharge("invoice", { recovered: true }))).toBeNull();
  expect(rowNetPart(recharge("main"))).toMatchObject({ way: "in", sats: 20_100n });
});
