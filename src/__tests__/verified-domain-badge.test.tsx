import { fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { VerifiedDomainBadge } from "@/components/ui/VerifiedDomainBadge";
import { lightColors as colors } from "@/theme";

/** Font Awesome's glyphs (Icon.tsx). */
const GLYPHS = {
  circleCheck: String.fromCodePoint(0xf058),
  circleInfo: String.fromCodePoint(0xf05a)
};

const LONG = "boutique.confiserie-du-vieux-bourg.example.ch";
const LABEL = (domain: string) => `Verified domain: ${domain}`;

const styleOf = (element: { props: { style?: unknown } }) =>
  StyleSheet.flatten(element.props.style as never) as Record<string, unknown>;

describe("VerifiedDomainBadge", () => {
  it("shows the domain alone in a green pill, read as one sentence", async () => {
    await render(<VerifiedDomainBadge domain="finebakery.ch" label={LABEL("finebakery.ch")} />);
    const pill = screen.getByLabelText(LABEL("finebakery.ch"));
    expect(styleOf(pill)).toMatchObject({
      height: 36,
      backgroundColor: colors.success.bg,
      paddingLeft: 13,
      paddingRight: 14
    });
    expect(styleOf(screen.getByText("finebakery.ch"))).toMatchObject({
      color: colors.success.fg,
      fontSize: 13.5
    });
    // "Verified domain" is not written: the label says it.
    expect(screen.queryByText(/verified/i)).toBeNull();
    expect(
      styleOf(screen.getByText(GLYPHS.circleCheck, { includeHiddenElements: true })).color
    ).toBe(colors.success.solid);
  });

  it("is no button without what it opens: no (i)", async () => {
    await render(<VerifiedDomainBadge domain="finebakery.ch" label={LABEL("finebakery.ch")} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(GLYPHS.circleInfo, { includeHiddenElements: true })).toBeNull();
  });

  it("opens what a verified domain is from the whole pill, with its (i)", async () => {
    const onInfo = jest.fn();
    await render(
      <VerifiedDomainBadge
        domain="finebakery.ch"
        label={LABEL("finebakery.ch")}
        onInfo={onInfo}
        infoHint="What is a verified domain?"
        testID="pill"
      />
    );
    const button = screen.getByRole("button");
    expect(button).toHaveAccessibleName(LABEL("finebakery.ch"));
    expect(button.props.accessibilityHint).toBe("What is a verified domain?");
    // The 44 px touch floor around its 36, without spacing out what is around it.
    expect(styleOf(screen.getByTestId("pill"))).toMatchObject({ height: 44, marginVertical: -4 });
    expect(
      styleOf(screen.getByText(GLYPHS.circleInfo, { includeHiddenElements: true })).color
    ).toBe(colors.success.fg);

    await fireEvent.press(screen.getByTestId("pill"));
    expect(onInfo).toHaveBeenCalledTimes(1);
  });

  it("keeps a long domain on one line, ending in an ellipsis, the tick and the (i) whole", async () => {
    await render(<VerifiedDomainBadge domain={LONG} label={LABEL(LONG)} onInfo={() => {}} />);
    const domain = screen.getByText(LONG);
    expect(domain.props.numberOfLines).toBe(1);
    expect(domain.props.ellipsizeMode).toBe("tail");
    expect(styleOf(domain)).toMatchObject({ flexShrink: 1, minWidth: 0 });
    // The whole domain stays in what is read aloud.
    expect(screen.getByRole("button")).toHaveAccessibleName(LABEL(LONG));
  });

  it("shows an internationalized domain as it is, never as the name it looks like", async () => {
    const idn = "xn--confiserie-zrich-twb.ch";
    await render(<VerifiedDomainBadge domain={idn} label={LABEL(idn)} />);
    expect(screen.getByText(idn)).toBeTruthy();
    expect(screen.getByLabelText(LABEL(idn))).toBeTruthy();
  });
});
