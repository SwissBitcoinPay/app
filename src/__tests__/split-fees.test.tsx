import "@/i18n";

import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { SELL_TRANSFER_FEE, SPLIT_PAYOUT_THRESHOLD_CHF_MINOR } from "@/config/mtpelerin";
import { feeFreeUntilText, feeRateText, feeStartText, feeStarted } from "@/features/fees/terms";
import { SplitFees } from "@/features/onboarding/SplitFees";

import { expectOneLineBox } from "../../jest/line-box";

/*
 * The fees card of "Split": sattle.me's fee on the share kept in bitcoin, struck through with 0 %
 * after it until the 31 December 2026 is over in Switzerland, then shown as it is; then Mt
 * Pelerin's, its own range, on the share converted. A share of nothing is grey.
 */

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the fees of "Split"', () => {
  it("waives the bitcoin fee until the 31 December 2026 is over in Switzerland", () => {
    // 1 January 2027, 0:00 in Zurich (UTC+1 in winter).
    expect(feeStarted("account", Date.UTC(2026, 10, 15))).toBe(false);
    expect(feeStarted("account", Date.UTC(2026, 11, 31, 22, 59, 59))).toBe(false);
    expect(feeStarted("account", Date.UTC(2026, 11, 31, 23))).toBe(true);
    // The cards', a month later.
    expect(feeStarted("card", Date.UTC(2027, 0, 31, 22, 59, 59))).toBe(false);
    expect(feeStarted("card", Date.UTC(2027, 0, 31, 23))).toBe(true);
    // Its last free day and its first one, in the device's locale.
    expect(feeFreeUntilText("account", "en-CH")).toBe("31 December 2026");
    expect(feeFreeUntilText("account", "en-US")).toBe("December 31, 2026");
    expect(feeFreeUntilText("account", "de-CH")).toBe("31. Dezember 2026");
    expect(feeStartText("account", "en-CH")).toBe("1 January 2027");
    expect(feeStartText("card", "en-CH")).toBe("1 February 2027");
    expect(feeRateText("account", "en-CH")).toBe("1%");
    expect(feeRateText("card", "en-CH")).toBe("0.5%");
  });

  it("says each fee on the share it is on, sattle.me's struck through to 0 % while waived", async () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 10, 15));
    await render(<SplitFees payoutCurrency="CHF" bitcoinPercent={70} languageTag="en-CH" />);

    expect(screen.getByTestId("sattle-fee")).toHaveTextContent(
      /^.?sattle\.me fee1%0%On the 70% kept in bitcoinFree until 31 December 2026$/
    );
    expect(screen.getByText("1%")).toHaveStyle({ textDecorationLine: "line-through" });
    expect(screen.getByText("0%")).not.toHaveStyle({ textDecorationLine: "line-through" });
    // In the waiver's green, as "Free until …".
    expect(screen.getByText("0%")).toHaveStyle({
      color: StyleSheet.flatten(screen.getByText("Free until 31 December 2026").props.style).color
    });
    // Read as one by screen readers.
    expect(screen.getByLabelText("0% instead of 1%")).toBeTruthy();
    expect(screen.getByTestId("conversion-fee")).toHaveTextContent(
      /^.?Mt Pelerin fee0\.5% to 1\.3%On the 30% converted to CHF.?Free transfer/
    );
  });

  it("puts what each fee applies to under its rate, on the right, across the row", async () => {
    await render(<SplitFees payoutCurrency="CHF" bitcoinPercent={70} languageTag="en-CH" />);
    for (const [title, scope] of [
      ["sattle.me fee", "On the 70% kept in bitcoin"],
      ["Mt Pelerin fee", "On the 30% converted to CHF"]
    ] as const) {
      expect(screen.getByText(scope)).toHaveStyle({ textAlign: "right" });
      // Beside neither the title nor the rate: under the row that holds them.
      const row = screen.getByText(title).parent;
      // It wraps: the rate goes under a title it would leave too narrow.
      expect(row).toHaveStyle({ flexDirection: "row", flexWrap: "wrap" });
      expect(row).not.toHaveTextContent(scope, { exact: false });
      expect(screen.getByText(scope).parent).toBe(row?.parent);
    }
  });

  it("draws its rates whole on iOS, on the baseline they share, and its pill's colour on a view", async () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 10, 15));
    await render(<SplitFees payoutCurrency="CHF" bitcoinPercent={70} languageTag="en-CH" />);
    for (const rate of ["1%", "0%", "0.5% to 1.3%"]) expectOneLineBox(screen.getByText(rate));
    // A text reaches above and below its box on iOS (Text): its background would show it.
    const promo = screen.getByText("Free until 31 December 2026");
    expect(StyleSheet.flatten(promo.props.style).backgroundColor).toBeUndefined();
    expect(StyleSheet.flatten(promo.parent?.props.style).backgroundColor).toBeDefined();
  });

  it("tells, under Mt Pelerin's fees, that a transfer is free from 50 CHF, a smaller sale grouped or wired for its fee", async () => {
    // One threshold for both: the grouped transfer's and the transfer fee's, as the line says.
    expect(SPLIT_PAYOUT_THRESHOLD_CHF_MINOR).toBe(SELL_TRANSFER_FEE.belowChfMinor);
    await render(<SplitFees payoutCurrency="CHF" bitcoinPercent={70} languageTag="en-CH" />);
    expect(screen.getByTestId("conversion-fee")).toHaveTextContent(
      /^.?Mt Pelerin fee0\.5% to 1\.3%On the 30% converted to CHF.?Free transfer from CHF 50\.00\. Below it, your sales are grouped until they reach it, or transferred at once for CHF 1\.00\.$/
    );
    expect(screen.queryByTestId("transfer-fee")).toBeNull();
  });

  it("tells the transfer fee as 1 euro in euros, as the equivalent of 1 CHF in other currencies", async () => {
    const { rerender } = await render(
      <SplitFees payoutCurrency="EUR" bitcoinPercent={70} languageTag="en-CH" />
    );
    expect(screen.getByTestId("conversion-fee")).toHaveTextContent(
      /Free transfer from the equivalent of CHF 50\.00\. .* for €1\.00\./
    );

    await rerender(<SplitFees payoutCurrency="USD" bitcoinPercent={70} languageTag="en-CH" />);
    expect(screen.getByTestId("conversion-fee")).toHaveTextContent(
      /Free transfer from the equivalent of CHF 50\.00\. .* for the equivalent of CHF 1\.00\./
    );
  });

  it("shows sattle.me's fee as it is once its waiver is over", async () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.UTC(2027, 0, 2));
    await render(<SplitFees payoutCurrency="EUR" bitcoinPercent={100} languageTag="de-DE" />);

    expect(screen.getByTestId("sattle-fee")).toHaveTextContent(
      /^.?sattle\.me fee1 %On the 100 % kept in bitcoin$/
    );
    expect(screen.getByText("1 %")).not.toHaveStyle({ textDecorationLine: "line-through" });
    expect(screen.queryByText(/Free until/)).toBeNull();
    expect(screen.queryByLabelText(/instead of/)).toBeNull();
    // No share sold: no transfer, no warning about it.
    expect(screen.queryByText(/Free transfer/)).toBeNull();
    expect(screen.getByTestId("conversion-fee")).toHaveTextContent(
      /^.?Mt Pelerin fee0,5 % to 1,3 %On the 0 % converted to EUR$/
    );
  });
});
