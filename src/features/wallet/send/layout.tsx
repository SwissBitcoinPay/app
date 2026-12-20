import type { ReactNode } from "react";
import { View } from "react-native";

import { SHEET_GAP } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import {
  AMOUNT_EM,
  makeStyles,
  mono,
  proseLineHeight,
  radius,
  sans,
  space,
  tracked,
  tracking,
  type
} from "@/theme";

/** Between the blocks of the sheet's content. */
export const CONTENT_GAP = 18;

/** The outcome's disc: the spinner's ring around a smaller disc while the payment is pending. */
export const RESULT_DISC = 84;
export const RESULT_RING = 3;
export const RESULT_INNER = 66;

/** A line of the form: its label, then its value on the right, a rule above it. */
export function Row({
  label,
  children,
  testID
}: {
  label: string;
  children: ReactNode;
  testID?: string;
}) {
  const styles = useSendStyles();
  return (
    <View style={styles.row} testID={testID}>
      <Text style={styles.rowLabel}>{label}</Text>
      {children}
    </View>
  );
}

/** The styles of "Send" (SendSheet.tsx) and of what it receives (WithdrawPage.tsx). */
export const useSendStyles = makeStyles(({ colors }) => ({
  scroll: { flexGrow: 0, flexShrink: 1 },
  // The intro, its first child, 2 px under the sheet's header (SHEET_GAP below it), as a subtitle
  // of the title; the content's gap then comes before the field.
  scrollUnderTitle: { marginTop: space[1] - SHEET_GAP },
  content: { gap: CONTENT_GAP },
  intro: {
    ...sans(500),
    fontSize: type.prose,
    lineHeight: proseLineHeight,
    color: colors.text.secondary
  },
  recipient: { gap: 8 },
  // The last icon's 44 px target overhangs the field's padding, its glyph where the QR's was.
  tools: { flexDirection: "row", alignItems: "center" },
  toolLast: { marginRight: -12 },
  status: { flexDirection: "row", alignItems: "center", gap: 7, paddingLeft: 4, minHeight: 18 },
  statusRead: { ...sans(600), fontSize: type.fieldLabel, color: colors.success.fg },
  statusReading: { ...sans(600), fontSize: type.fieldLabel, color: colors.text.secondary },
  statusTarget: { ...sans(500), fontSize: type.fieldLabel, color: colors.text.secondary, flex: 1 },
  // The disc as far from the field's left edge as from its top and bottom (12 px inside).
  contactBadge: { marginLeft: -6 },
  saveContact: { flexDirection: "row", paddingLeft: 4 },
  keyAddress: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: radius.md,
    backgroundColor: colors.background.subtle,
    paddingVertical: 10,
    paddingLeft: 14
  },
  keyAddressTexts: { flex: 1, gap: 3 },
  keyAddressTitle: { ...sans(600), fontSize: type.fieldLabel, color: colors.text.secondary },
  keyAddressValue: { ...mono(500), fontSize: 13, color: colors.text.primary },
  asideDesktop: { flexDirection: "row" },
  form: { gap: CONTENT_GAP },
  quoteFailed: { gap: 12, alignItems: "flex-start" },
  amount: { gap: 8 },
  amountSub: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 4,
    minHeight: 18
  },
  caption: {
    ...sans(500),
    flexShrink: 1,
    fontSize: type.caption,
    color: colors.text.secondary,
    fontVariant: ["tabular-nums"]
  },
  speed: { gap: 9 },
  fieldLabel: { ...sans(600), fontSize: type.fieldLabel, color: colors.text.secondary },
  invoice: { gap: 2 },
  invoiceDescription: {
    ...sans(600),
    fontSize: 15,
    color: colors.text.primary
  },
  invoiceFiat: {
    ...sans(700),
    marginTop: 14,
    fontSize: 34,
    letterSpacing: tracking(AMOUNT_EM, 34),
    lineHeight: 34,
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  invoiceFiatDesktop: { fontSize: 40, letterSpacing: tracking(AMOUNT_EM, 40), lineHeight: 40 },
  invoiceSats: { marginTop: 9, flexDirection: "row" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 48,
    borderTopWidth: 1,
    borderTopColor: colors.border.subtle
  },
  rowLabel: { ...sans(500), fontSize: 13.5, color: colors.text.secondary },
  rowValue: {
    ...sans(600),
    fontSize: 14.5,
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  rowPending: { ...sans(500), fontSize: 13.5, color: colors.text.secondary },
  clock: { ...mono(700), fontSize: 14.5, color: colors.text.primary },
  actions: { gap: 14 },
  actionsDesktop: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 12 },
  cancelDesktop: { minWidth: 150 },
  sendDesktop: { minWidth: 250 },
  // The disc 12 px under the header, then the text centred under it.
  result: { alignItems: "center", paddingTop: 12, paddingHorizontal: 8 },
  resultDisc: {
    width: RESULT_DISC,
    height: RESULT_DISC,
    alignItems: "center",
    justifyContent: "center"
  },
  resultFull: { borderRadius: RESULT_DISC / 2 },
  resultRingBox: { position: "absolute", left: 0, top: 0 },
  resultRing: {
    position: "absolute",
    left: 0,
    top: 0,
    width: RESULT_DISC,
    height: RESULT_DISC,
    borderRadius: RESULT_DISC / 2,
    borderWidth: RESULT_RING
  },
  resultInner: {
    width: RESULT_INNER,
    height: RESULT_INNER,
    borderRadius: RESULT_INNER / 2,
    alignItems: "center",
    justifyContent: "center"
  },
  resultText: { alignSelf: "stretch", alignItems: "center", marginTop: 20 },
  resultTitle: {
    ...sans(700),
    fontSize: 17,
    letterSpacing: tracked.label,
    textAlign: "center"
  },
  resultAmount: {
    ...sans(700),
    marginTop: 10,
    fontSize: 34,
    letterSpacing: tracking(AMOUNT_EM, 34),
    lineHeight: 34,
    fontVariant: ["tabular-nums"],
    textAlign: "center",
    color: colors.text.primary
  },
  resultRecipient: {
    ...sans(600),
    marginTop: 10,
    fontSize: 14.5,
    textAlign: "center",
    color: colors.text.secondary
  },
  resultNote: {
    ...sans(500),
    marginTop: 22,
    maxWidth: 360,
    fontSize: 13.5,
    lineHeight: 13.5 * 1.5,
    textAlign: "center",
    color: colors.text.secondary
  }
}));
