import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Keyboard, Platform, ScrollView, View, type ScrollViewInstance } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion } from "react-native-reanimated";

import { DocumentLanguageButton } from "@/components/DocumentLanguage";
import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Callout } from "@/components/ui/Callout";
import { SHEET_EASING } from "@/components/ui/easing";
import { Fold } from "@/components/ui/Fold";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { outOfReach } from "@/components/ui/reach";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { SHEET_GAP } from "@/components/ui/Sheet";
import { SheetPages, SheetPagesContext } from "@/components/ui/sheet-pages";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { TextField, type TextFieldHandle } from "@/components/ui/TextField";
import { useEased } from "@/components/ui/useEased";
import { usePosProfile } from "@/features/terminal/pos";
import { toLanguage, type Language } from "@/i18n/languages";
import { formatInteger } from "@/lib/locale/format";
import { logFailure } from "@/lib/log/log";
import { control, makeStyles, motion, palette, radius, sans, type, useTheme } from "@/theme";

import { ColumnChip } from "../export/ColumnChip";
import { PosterPreview } from "./PosterPreview";
import { PHRASE_MAX_LENGTH, posterHtml, type PosterFormat } from "./poster-html";
import { posterAssets, runPoster, type PosterAssets, type PosterRequest } from "./run";

/** The invitation: a ready-made one, in the poster's language, or the merchant's own. */
type Phrase = "tip" | "donation" | "custom";

const PHRASES: readonly Phrase[] = ["tip", "donation", "custom"];
const FORMATS: readonly PosterFormat[] = ["a4", "a5"];

/** The preview's ground and the width of its sheet: smaller on a phone to leave room (`tight`). */
const STAGE = {
  desktop: { width: 288, height: 408, paper: 264 },
  phone: { height: 310, paper: 205 },
  tight: { height: 210, paper: 138 }
} as const;

/** How long after the last key the preview shows what is typed: each change draws it whole. */
const TYPING_PAUSE_MS = 250;

/**
 * "Poster" of "Receive": the sheet as it prints, its phrase and its format under two tabs, then
 * "Print" with the sheet's language at its end and, in the apps, "Share the PDF". Every change but
 * typing cross-fades the preview. Nothing is kept: each opening starts from the tip's phrase, a
 * full page and the app's language. Its failure is said in place, the panel stays open either way.
 */
export function PosterPage({ address }: { address: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, i18n } = useTranslation();
  const { profile, languageTag } = usePosProfile();
  const desktop = useIsDesktop();
  const [tab, setTab] = useState<"phrase" | "format">("phrase");
  const [phrase, setPhrase] = useState<Phrase>("tip");
  // The merchant's own phrase, null until "Other" is first chosen; `drawn`, as the preview has it.
  const [own, setOwn] = useState<string | null>(null);
  const [drawn, setDrawn] = useState("");
  const [format, setFormat] = useState<PosterFormat>("a4");
  const [language, setLanguage] = useState<Language>(() => toLanguage(i18n.language));
  const [assets, setAssets] = useState<PosterAssets | null>(null);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  const field = useRef<TextFieldHandle>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const typing = useRef(false);
  // Left (unmounted) while the PDF was made: it is not offered any more.
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    void posterAssets().then((read) => {
      if (shown.current) setAssets(read);
    });
    return () => {
      shown.current = false;
    };
  }, []);

  const writing = tab === "phrase" && phrase === "custom";
  // Once the field is unfolded: folded, it takes no focus.
  useEffect(() => {
    if (phrase === "custom") field.current?.focus();
  }, [phrase]);
  useEffect(() => {
    const timer = setTimeout(() => setDrawn(own ?? ""), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [own]);

  const posterT = i18n.getFixedT(language);
  const request = (custom: string): PosterRequest => ({
    businessName: profile.businessName,
    address,
    phrase:
      phrase === "custom"
        ? custom.replace(/\s+/g, " ").trim()
        : posterT(`wallet.poster.printed.${phrase}`),
    format,
    language,
    t: posterT
  });

  const choosePhrase = (next: Phrase) => {
    if (next !== "custom") Keyboard.dismiss();
    else if (own === null && phrase !== "custom") {
      const start = posterT(`wallet.poster.printed.${phrase}`);
      setOwn(start);
      setDrawn(start);
    }
    setPhrase(next);
  };

  const run = (way: "print" | "share") => {
    if (running) return;
    setRunning(true);
    setFailed(false);
    runPoster(way, request(own ?? ""), () => shown.current).then(
      () => {
        if (shown.current) setRunning(false);
      },
      (error: unknown) => {
        logFailure("Making the poster failed", error);
        if (!shown.current) return;
        setRunning(false);
        setFailed(true);
      }
    );
  };

  const stage = (
    <Stage
      size={desktop ? STAGE.desktop : writing || failed ? STAGE.tight : STAGE.phone}
      paper={desktop ? STAGE.desktop.paper : STAGE.phone.paper}
      page={assets ? `${phrase} ${format} ${language}` : ""}
    >
      {assets ? (
        <PosterPreview html={posterHtml({ ...request(drawn), ...assets, preview: true })} />
      ) : null}
    </Stage>
  );
  const settings = (
    <>
      <SegmentedControl
        label={t("wallet.poster.settings")}
        options={(["phrase", "format"] as const).map((value) => ({
          value,
          label: t(`wallet.poster.${value}`)
        }))}
        value={tab}
        onChange={(next) => {
          Keyboard.dismiss();
          setTab(next);
        }}
        stretch
        testID="wallet-poster-tabs"
      />
      <View>
        <SheetPages page={tab}>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t(`wallet.poster.${tab}`)}
            style={styles.chips}
          >
            {tab === "phrase"
              ? PHRASES.map((value) => (
                  <ColumnChip
                    key={value}
                    role="radio"
                    label={t(`wallet.poster.phrases.${value}`)}
                    ticked={value === phrase}
                    disabled={false}
                    onPress={() => choosePhrase(value)}
                    testID={`wallet-poster-phrase-${value}`}
                  />
                ))
              : FORMATS.map((value) => (
                  <ColumnChip
                    key={value}
                    role="radio"
                    label={t(`wallet.poster.formats.${value}`)}
                    ticked={value === format}
                    disabled={false}
                    onPress={() => setFormat(value)}
                    testID={`wallet-poster-format-${value}`}
                  />
                ))}
          </View>
        </SheetPages>
        <Fold open={writing} style={styles.folded}>
          <TextField
            ref={field}
            label={t("wallet.poster.customPhrase")}
            value={own ?? ""}
            onChangeText={(next) => setOwn(next.slice(0, PHRASE_MAX_LENGTH))}
            maxLength={PHRASE_MAX_LENGTH}
            onFocus={() => {
              typing.current = true;
            }}
            onBlur={() => {
              typing.current = false;
            }}
            trailing={
              <Text style={styles.count} testID="wallet-poster-count">
                {`${formatInteger((own ?? "").length, languageTag)} / ${formatInteger(PHRASE_MAX_LENGTH, languageTag)}`}
              </Text>
            }
            testID="wallet-poster-own"
          />
        </Fold>
        <Fold open={tab === "format" && format === "a5"} style={styles.folded}>
          <Text style={styles.hint}>{t("wallet.poster.formatHint")}</Text>
        </Fold>
      </View>
    </>
  );
  const note = (
    <View style={styles.note}>
      <Icon name="circle-info" size={13} color={colors.text.secondary} style={styles.noteIcon} />
      <Text style={styles.noteText}>{t("wallet.poster.note")}</Text>
    </View>
  );
  const actions = (
    <>
      {failed ? (
        <Callout tone="error" small testID="wallet-poster-failed">
          {t("wallet.poster.failed")}
        </Callout>
      ) : null}
      <View style={styles.actions}>
        <View style={styles.print}>
          <DocumentLanguageButton
            icon="print"
            loading={running}
            onPress={() => run("print")}
            testID="wallet-poster-print"
            document="poster"
            language={language}
            onLanguageChange={setLanguage}
            languageTestID="wallet-poster-language"
          >
            {t("wallet.poster.print")}
          </DocumentLanguageButton>
        </View>
        {Platform.OS === "web" ? null : (
          <IconButton
            icon="share-nodes"
            label={t("wallet.poster.share")}
            tone={running ? "filled" : "outline"}
            disabled={running}
            onPress={() => run("share")}
            style={styles.share}
            testID="wallet-poster-share"
          />
        )}
      </View>
    </>
  );

  return (
    // The heights ease here, frame by frame: the panel follows them, without an ease of its own.
    <SheetPagesContext.Provider value={null}>
      {desktop ? (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.columns}
          keyboardShouldPersistTaps="handled"
          testID="wallet-poster"
        >
          {stage}
          <View style={styles.settings}>
            {settings}
            <View style={styles.bottom}>
              {note}
              {actions}
            </View>
          </View>
        </ScrollView>
      ) : (
        <View style={[styles.scroll, styles.content]}>
          <ScrollView
            ref={scroll}
            style={styles.scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            // The keyboard took the room: the field, at the end, stays in sight.
            onLayout={() => {
              if (typing.current) scroll.current?.scrollToEnd({ animated: false });
            }}
            testID="wallet-poster"
          >
            {stage}
            {settings}
            {note}
          </ScrollView>
          {actions}
        </View>
      )}
    </SheetPagesContext.Provider>
  );
}

/**
 * The preview on its ground: a white sheet, as paper is in both themes, laid out `paper` wide and
 * scaled to `size`, so that its document is never laid out again while its height eases (at once
 * with Reduce Motion). A change of `page` cross-fades what the sheet shows; "": a spinner.
 */
function Stage({
  size,
  paper,
  page,
  children
}: {
  size: { width?: number; height: number; paper: number };
  paper: number;
  page: string;
  children: ReactNode;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const ease = { duration: motion.sheet, easing: SHEET_EASING.in, animate: !reduceMotion };
  const height = useEased(size.height, ease);
  const scale = useEased(size.paper / paper, ease);
  const ground = useAnimatedStyle(() => ({ height: height.get() }));
  const scaled = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const sheet = { width: paper, height: (paper * 297) / 210 };
  return (
    <Animated.View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("wallet.poster.preview")}
      style={[styles.stage, { width: size.width }, ground]}
      testID="wallet-poster-preview"
    >
      <Animated.View {...outOfReach(true)} style={[styles.paper, sheet, scaled]}>
        {page === "" ? (
          <View style={[styles.waiting, sheet]}>
            <Spinner />
          </View>
        ) : (
          <SheetPages page={page} style={sheet}>
            {children}
          </SheetPages>
        )}
      </Animated.View>
    </Animated.View>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: SHEET_GAP },
  columns: { flexDirection: "row", gap: 24 },
  settings: { flex: 1, minWidth: 0, gap: SHEET_GAP },
  bottom: { marginTop: "auto", gap: SHEET_GAP },
  stage: {
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: radius.md,
    backgroundColor: colors.background.subtle
  },
  paper: { flexShrink: 0, backgroundColor: palette.white, boxShadow: shadow.card },
  waiting: { alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  folded: { paddingTop: SHEET_GAP },
  count: {
    ...sans(500),
    fontSize: type.caption,
    fontVariant: ["tabular-nums"],
    color: colors.text.secondary
  },
  hint: { ...sans(500), fontSize: type.caption, lineHeight: 18, color: colors.text.secondary },
  note: { flexDirection: "row", gap: 8 },
  noteIcon: { marginTop: 2 },
  noteText: {
    ...sans(500),
    flex: 1,
    fontSize: type.caption,
    lineHeight: 17.5,
    color: colors.text.secondary
  },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  print: { flex: 1, minWidth: 0 },
  share: { width: control.lg, height: control.lg, borderRadius: control.lg / 2 }
}));
