import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Icon, type IconName } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { makeStyles, palette, radius, sans, useTheme } from "@/theme";

import type { Layout } from "../registry";
import { Paid, Sale } from "./BankCardScene";
import { SceneFrame, SceneImage, Tap, useSceneClock, type SceneProps } from "./Scene";

const KINDS = [
  { kind: "lightning", icon: "bolt" },
  { kind: "both", icon: "qrcode" },
  { kind: "onchain", icon: "bitcoin" }
] as const satisfies readonly { kind: string; icon: IconName }[];

/*
 * The code chosen at the point of sale: a sale's unified code, the finger on "Lightning", the code
 * of Lightning alone with its bolt, then the sale paid. A phone's choice shows its icons only.
 */
export function CodeChoiceScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0} style={styles.image}>
        <Sale code={<Code />} button={<Choice layout={layout} chosen="both" />} />
      </SceneImage>
      <SceneImage clock={clock} index={1} style={styles.image}>
        <Sale code={<Code />} button={<Choice layout={layout} chosen="both" clock={clock} />} />
      </SceneImage>
      <SceneImage clock={clock} index={2} style={styles.image}>
        <Sale code={<Code bolt />} button={<Choice layout={layout} chosen="lightning" />} />
      </SceneImage>
      <SceneImage clock={clock} index={3} style={styles.image}>
        <Paid label={t("pos.paid.pill")} />
      </SceneImage>
    </SceneFrame>
  );
}

function Code({ bolt = false }: { bolt?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.code}>
      <Icon name="qrcode" size={40} color={palette.ink} />
      {bolt ? (
        <View style={styles.mark}>
          <Icon name="bolt" size={7} color={palette.white} />
        </View>
      ) : null}
    </View>
  );
}

/** The choice under the code; with `clock`, the finger on "Lightning". */
function Choice({
  layout,
  chosen,
  clock
}: {
  layout: Layout;
  chosen: (typeof KINDS)[number]["kind"];
  clock?: Parameters<typeof Tap>[0]["clock"];
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const desktop = layout === "desktop";
  return (
    <View style={styles.choice}>
      {KINDS.map(({ kind, icon }) => {
        const color = kind === chosen ? colors.text.primary : colors.text.secondary;
        return (
          <View
            key={kind}
            style={[styles.kind, desktop && styles.kindDesktop, kind === chosen && styles.chosen]}
          >
            <Icon name={icon} size={7} color={color} />
            {desktop ? (
              <Text numberOfLines={1} style={[styles.label, { color }]}>
                {t(`pos.code.${kind}`)}
              </Text>
            ) : null}
            {clock && kind === "lightning" ? <Tap clock={clock} index={1} size={18} /> : null}
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  image: { alignItems: "center", justifyContent: "center" },
  // A code's plate is white in both themes (QrPlate).
  code: {
    alignItems: "center",
    justifyContent: "center",
    padding: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.faint,
    backgroundColor: palette.white
  },
  mark: {
    position: "absolute",
    width: 18,
    height: 18,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: palette.white,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.orange
  },
  choice: {
    flexDirection: "row",
    padding: 1.5,
    borderRadius: radius.pill,
    backgroundColor: colors.background.subtle
  },
  kind: {
    width: 22,
    height: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderRadius: radius.pill
  },
  kindDesktop: { width: 52, height: 16 },
  chosen: { backgroundColor: colors.background.surface },
  label: { ...sans(600), fontSize: 7 }
}));
