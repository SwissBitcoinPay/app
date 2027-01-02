import { useTranslation } from "react-i18next";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { DESTINATION_ICONS } from "@/features/navigation/destinations";

import { usePos } from "./pos";
import type { PosMode } from "./pos-mode-format";
import { HEADER_HEIGHT } from "./PosFrame";

/**
 * "Amount" / "Items" / "Scan", the views offered (posViewsOf): only with several. `onChoose`: as
 * another one is chosen.
 */
export function PosModeSwitch({ onChoose }: { onChoose?: () => void }) {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const { mode, views, setMode } = usePos();
  // The icons of the point of sale's and "Items"'s destinations, and
  // the scan's barcode.
  const viewOptions = {
    amount: { value: "amount", label: t("pos.mode.amount"), icon: DESTINATION_ICONS.pos },
    articles: {
      value: "articles",
      label: t("pos.mode.articles"),
      icon: DESTINATION_ICONS.articles
    },
    scan: { value: "scan", label: t("pos.mode.scan"), icon: "barcode" }
  } as const;
  return (
    <SegmentedControl<PosMode>
      options={views.map((view) => viewOptions[view])}
      value={mode}
      onChange={(next) => {
        onChoose?.();
        setMode(next);
      }}
      label={t("pos.mode.label")}
      // Mobile: in the header, between its actions. Larger text sizes leave labels out rather than
      // overflow it. Desktop: at the header's right, with room to spare.
      fit={desktop ? undefined : { maxHeight: HEADER_HEIGHT }}
      testID="pos-mode"
    />
  );
}
