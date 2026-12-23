import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Icon } from "@/components/ui/Icon";
import type { QrMark } from "@/components/ui/qr-modules";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Text } from "@/components/ui/Text";
import { control, makeStyles, palette, sans, space, tracked, type } from "@/theme";

import type { CodeKind } from "./code-kind";

/**
 * Under the charge screen's code: which code shows, for a sale payable over both networks. `mark`,
 * for a sale payable over one: its name in the choice's place. Neither (no code yet): that place,
 * empty.
 */
export function CodeKindSwitch({
  choice,
  mark,
  kind,
  onChange,
  disabled
}: {
  choice: boolean;
  mark: QrMark | null;
  kind: CodeKind;
  onChange: (kind: CodeKind) => void;
  disabled: boolean;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (choice) {
    return (
      <SegmentedControl
        stretch
        label={t("pos.code.label")}
        options={[
          { value: "lightning", label: t("pos.code.lightning"), icon: "bolt" },
          { value: "both", label: t("pos.code.both"), icon: "qrcode" },
          { value: "onchain", label: t("pos.code.onchain"), icon: "bitcoin" }
        ]}
        value={kind}
        onChange={onChange}
        disabled={disabled}
        testID="code-kind"
      />
    );
  }
  return (
    <View style={styles.network} testID="code-network">
      {mark ? (
        <>
          <Icon name={mark === "bitcoin" ? "bitcoin" : "bolt"} size={14} color={palette.orange} />
          <Text style={styles.name}>
            {t(mark === "bitcoin" ? "pos.code.onchain" : "pos.code.lightning")}
          </Text>
        </>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // As high as the choice it stands for.
  network: {
    height: control.min + 2 * space[2],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space[3]
  },
  name: {
    ...sans(600),
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.primary
  }
}));
