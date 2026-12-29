import { createContext, Fragment, useContext, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, useWindowDimensions, View, type ViewInstance } from "react-native";

import { openExternal } from "@/components/ui/external-link";
import { IconButton } from "@/components/ui/IconButton";
import { Sheet } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import { SOURCE_URL } from "@/config/source";
import { useAppActive } from "@/features/feature-previews/PreviewDeck";
import { PreviewWords } from "@/features/feature-previews/PreviewPhone";
import { isPreviewId, type PreviewId } from "@/features/feature-previews/registry";
import { SCENES } from "@/features/feature-previews/scenes";
import { getAppInfo } from "@/lib/app-info";
import { formatDate } from "@/lib/locale/date";
import { getDeviceLocale } from "@/lib/locale/device";
import { parseMarkdown, titledItem, type Item, type Span } from "@/lib/release-notes/markdown";
import { makeStyles, radius, sans, space, type } from "@/theme";

import { noteLanguage, notesOf, shownReleases, type ShownRelease } from "./releases";

/** The notes' column at most this tall, and never more than this share of the window. */
const NOTES_MAX_HEIGHT = 520;
const NOTES_WINDOW_SHARE = 0.6;
/** A preview's scene in the notes: its width over its height. */
const NOTE_SCENE_RATIO = 326 / 190;

/**
 * What of the notes' column is in sight, for the scenes in it: whether they may play at all (the
 * sheet shown, the app in front), the part of the column shown (`top` to `bottom`, in its content),
 * and the content's view, which they measure themselves against.
 */
type Sight = {
  playing: boolean;
  top: number;
  bottom: number;
  content: RefObject<ViewInstance | null>;
};

const SightContext = createContext<Sight | null>(null);

/**
 * "What's new": every version's notes this app shows (releases.ts), the latest first, in the UI's
 * language; the source code in the header (GitHub's mark). A bottom sheet on a phone, a dialog on
 * a computer (Sheet). Its notes scroll within it. `fresh`: the notes marked "New". A line that
 * presents feature previews (markdown.ts) shows its title, its text, then their scenes, which play
 * while in sight.
 */
export function WhatsNewSheet({
  visible,
  onClose,
  fresh
}: {
  visible: boolean;
  onClose: () => void;
  fresh: string | null;
}) {
  const { t } = useTranslation();
  return (
    <Sheet
      title={t("whatsNew.title")}
      closeLabel={t("whatsNew.close")}
      visible={visible}
      onClose={onClose}
      headerAction={
        <IconButton
          icon="github"
          label={t("whatsNew.source")}
          onPress={() => openExternal(SOURCE_URL)}
          testID="whats-new-source"
        />
      }
      testID="whats-new"
    >
      <WhatsNewBody fresh={fresh} visible={visible} />
    </Sheet>
  );
}

function WhatsNewBody({ fresh, visible }: { fresh: string | null; visible: boolean }) {
  const styles = useStyles();
  const { t, i18n } = useTranslation();
  const { height } = useWindowDimensions();
  const active = useAppActive();
  const content = useRef<ViewInstance>(null);
  const [offset, setOffset] = useState(0);
  const [shownHeight, setShownHeight] = useState(0);
  const releases = shownReleases(getAppInfo());
  const notes = notesOf(noteLanguage(i18n.resolvedLanguage));
  const maxHeight = Math.min(NOTES_MAX_HEIGHT, Math.round(height * NOTES_WINDOW_SHARE));
  if (releases.length === 0) {
    return (
      <Text style={styles.empty} testID="whats-new-empty">
        {t("whatsNew.empty")}
      </Text>
    );
  }
  return (
    <ScrollView
      style={{ maxHeight }}
      contentContainerStyle={styles.list}
      onLayout={(event) => setShownHeight(event.nativeEvent.layout.height)}
      onScroll={(event) => setOffset(event.nativeEvent.contentOffset.y)}
      scrollEventThrottle={100}
    >
      <SightContext.Provider
        value={{
          playing: visible && active,
          top: offset,
          bottom: offset + shownHeight,
          content
        }}
      >
        <View ref={content}>
          {releases.map((release, index) => (
            <View
              key={release.key}
              style={[styles.release, index > 0 && styles.releaseNext]}
              testID={`whats-new-${release.key}`}
            >
              <ReleaseHeader release={release} fresh={release.key === fresh} />
              <Notes markdown={notes[release.key] ?? ""} />
            </View>
          ))}
        </View>
      </SightContext.Provider>
    </ScrollView>
  );
}

function ReleaseHeader({ release, fresh }: { release: ShownRelease; fresh: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const name =
    release.version === null
      ? t("whatsNew.next")
      : t("common.version", { version: release.version });
  const date =
    release.date === null
      ? null
      : formatDate(new Date(`${release.date}T00:00:00Z`), getDeviceLocale().languageTag, {
          dateStyle: "long",
          timeZone: "UTC"
        });
  return (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.name}>
        {name}
      </Text>
      {date ? <Text style={styles.date}>{date}</Text> : null}
      {fresh ? (
        <View style={styles.pill} testID="whats-new-fresh">
          <Text style={styles.pillLabel}>{t("whatsNew.new")}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** A version's notes (markdown.ts): its titles, paragraphs and lists, in the theme's text. */
function Notes({ markdown }: { markdown: string }) {
  const styles = useStyles();
  return (
    <View style={styles.notes}>
      {parseMarkdown(markdown).map((block, index) => {
        if (block.kind === "heading") {
          return (
            <Text key={index} accessibilityRole="header" style={styles.heading}>
              <Spans spans={block.spans} />
            </Text>
          );
        }
        if (block.kind === "paragraph") {
          return (
            <Text key={index} style={styles.text}>
              <Spans spans={block.spans} />
            </Text>
          );
        }
        return (
          <View key={index} style={styles.items} role="list">
            {block.items.map((item, itemIndex) => (
              <View key={itemIndex} style={styles.item} role="listitem">
                <Text style={styles.bullet} aria-hidden>
                  •
                </Text>
                <NoteItem item={item} />
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

/**
 * A line of the notes: as written, or, for the feature previews this app knows, its title on a line
 * of its own, the rest of its text, then the preview's scene, or a small one per preview, each with
 * the preview's title and sentence, when there are several.
 */
function NoteItem({ item }: { item: Item }) {
  const styles = useStyles();
  const ids = (item.previews ?? []).filter(isPreviewId);
  const [first] = ids;
  if (first === undefined) {
    return (
      <Text style={[styles.text, styles.itemText]}>
        <Spans spans={item.spans} />
      </Text>
    );
  }
  const titled = titledItem(item);
  const single = ids.length === 1;
  return (
    <View style={styles.itemText} testID={single ? `whats-new-preview-${first}` : undefined}>
      {titled ? <Text style={[styles.text, styles.bold]}>{titled.title}</Text> : null}
      <Text style={styles.text}>
        <Spans spans={titled?.rest ?? item.spans} />
      </Text>
      {single ? (
        <NoteScene id={first} />
      ) : (
        <View style={styles.previews}>
          {ids.map((id) => (
            <NotePreview key={id} id={id} />
          ))}
        </View>
      )}
    </View>
  );
}

/** Whether a view of the notes' column is in sight, for its scene to play: its `ref`, `onLayout`. */
function useInSight() {
  const sight = useContext(SightContext);
  const ref = useRef<ViewInstance>(null);
  const [place, setPlace] = useState<{ top: number; bottom: number } | null>(null);
  const onLayout = () => {
    const content = sight?.content.current;
    if (!ref.current || !content) return;
    ref.current.measureLayout(
      content,
      (_x, y, _width, height) => setPlace({ top: y, bottom: y + height }),
      () => undefined
    );
  };
  const playing =
    sight !== null &&
    sight.playing &&
    place !== null &&
    place.bottom > sight.top &&
    place.top < sight.bottom;
  return { ref, onLayout, playing };
}

/** A preview's scene in the notes, as wide as their column: it plays while in sight only. */
function NoteScene({ id }: { id: PreviewId }) {
  const styles = useStyles();
  const { ref, onLayout, playing } = useInSight();
  const Scene = SCENES[id];
  return (
    <View ref={ref} style={styles.scene} onLayout={onLayout}>
      <Scene playing={playing} layout="desktop" style={styles.sceneFrame} />
    </View>
  );
}

/** One of a line's several previews: its phone scene, its title and sentence beside it. */
function NotePreview({ id }: { id: PreviewId }) {
  const styles = useStyles();
  const { ref, onLayout, playing } = useInSight();
  const Scene = SCENES[id];
  return (
    <View ref={ref} style={styles.preview} onLayout={onLayout} testID={`whats-new-preview-${id}`}>
      <Scene playing={playing} layout="mobile" />
      <View style={styles.previewText}>
        <PreviewWords id={id} />
      </View>
    </View>
  );
}

function Spans({ spans }: { spans: Span[] }) {
  const styles = useStyles();
  return (
    <>
      {spans.map((span, index) =>
        span.bold ? (
          <Text key={index} style={styles.bold}>
            {span.text}
          </Text>
        ) : (
          <Fragment key={index}>{span.text}</Fragment>
        )
      )}
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { paddingBottom: space[2] },
  release: { gap: space[4] },
  // Each earlier version under a hairline.
  releaseNext: {
    marginTop: space[7],
    paddingTop: space[7],
    borderTopWidth: 1,
    borderTopColor: colors.border.faint
  },
  header: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: space[4] },
  name: { ...sans(700), fontSize: type.action, color: colors.text.primary },
  date: { ...sans(500), fontSize: type.caption, color: colors.text.secondary },
  // Apricot and umber: readable in both themes (orange is a fill, never text).
  pill: {
    alignSelf: "center",
    paddingHorizontal: space[4],
    paddingVertical: space[1],
    borderRadius: radius.pill,
    backgroundColor: colors.background.accentSubtle
  },
  pillLabel: { ...sans(700), fontSize: type.overline, color: colors.text.accent },
  notes: { gap: space[3] },
  heading: { ...sans(700), fontSize: type.prose, color: colors.text.primary, marginTop: space[2] },
  text: { ...sans(500), fontSize: type.prose, lineHeight: 21, color: colors.text.primary },
  bold: sans(700),
  items: { gap: space[2] },
  item: { flexDirection: "row", gap: space[3] },
  bullet: { ...sans(500), fontSize: type.prose, lineHeight: 21, color: colors.text.secondary },
  itemText: { flex: 1 },
  scene: { paddingTop: space[4], paddingBottom: space[5] },
  // A computer's drawing, as wide as the column.
  sceneFrame: { width: "100%", height: "auto", aspectRatio: NOTE_SCENE_RATIO },
  // A line's several previews, on the ground of a phone's previews (PreviewPhone.tsx).
  previews: {
    marginTop: space[4],
    marginBottom: space[5],
    padding: space[5],
    gap: space[5],
    borderRadius: radius.md,
    backgroundColor: colors.background.app
  },
  preview: { flexDirection: "row", gap: space[5] },
  previewText: { flex: 1, gap: 3 },
  empty: { ...sans(500), fontSize: type.prose, lineHeight: 21, color: colors.text.secondary }
}));
