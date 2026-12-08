import { View } from "react-native";

import { makeStyles, sans, type, useTheme } from "@/theme";

import { Icon } from "./Icon";
import { Text } from "./Text";

/**
 * A domain the device verified (src/lib/domain-proof/): a green tick, the domain, then what it is
 * ("· Verified domain") when `suffix` is given. Read aloud as one sentence (`label`: "Verified
 * domain: example.ch"). `tone`: in green on the payer's page; the domain in ink at the point of
 * sale, its suffix in the secondary text, as the lines around it. A domain is shown as it is (its
 * `xn--` form for an IDN): never one that looks like another. Both themes: the theme's success
 * colours.
 */
export function VerifiedDomainBadge({
  domain,
  suffix,
  label,
  tone = "success",
  size = "md",
  testID
}: {
  domain: string;
  suffix?: string;
  label: string;
  tone?: "success" | "plain";
  /** `md`: a line of its own; `sm`: under a name in a row of details. */
  size?: "md" | "sm";
  testID?: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const domainColor = tone === "success" ? colors.success.fg : colors.text.primary;
  const suffixColor = tone === "success" ? colors.success.fg : colors.text.secondary;
  const fontSize = size === "md" ? type.label : type.caption;
  return (
    <View style={styles.line} accessible accessibilityLabel={label} testID={testID}>
      <Icon name="circle-check" size={size === "md" ? 14 : 13} color={colors.success.solid} />
      <Text style={[styles.domain, { color: domainColor, fontSize }]} numberOfLines={1}>
        {domain}
      </Text>
      {suffix ? (
        <Text style={[styles.suffix, { color: suffixColor, fontSize }]} numberOfLines={1}>
          {`· ${suffix}`}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  line: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0, flexShrink: 1 },
  domain: { ...sans(600), flexShrink: 1 },
  suffix: { ...sans(500), flexShrink: 0 }
}));
