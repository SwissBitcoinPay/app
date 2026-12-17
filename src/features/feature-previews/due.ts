import { compareVersions, NEXT } from "@/features/release-notes/releases";
import type { AppInfo } from "@/lib/app-info";

import {
  isPreviewId,
  previewOf,
  type Audience,
  type Layout,
  type PreviewId,
  type PreviewPlatform
} from "./registry";
import { PREVIEW_RELEASES } from "./releases.generated";

/*
 * Which feature previews a device shows (registry.ts): pure but for a preview's `available`, so
 * that the rules are tested apart from the screens and the relays.
 */

/** The most previews shown at once, counted among those this device may show. */
export const MAX_PREVIEWS = 5;

/** What the account (or the employee's device) knows of the previews (sync.ts). */
export type PreviewsSeen = {
  /**
   * The app's version when the account was created (or the employee's profile came to the device):
   * the previews of that version and the earlier ones are not new to it. Null: shown from any
   * version (an account of before the previews).
   */
  since: string | null;
  /** The ids of the previews closed or tried, on any device of the account. */
  seen: readonly string[];
};

export type DueOptions = {
  info: Pick<AppInfo, "variant" | "version">;
  audience: Audience;
  layout: Layout;
  platform: PreviewPlatform;
  state: PreviewsSeen;
  /** The previews of each version (releases.generated.ts). */
  releases?: Readonly<Record<string, readonly string[]>>;
};

/** Whether the previews of `key` are new to an account of `since`: `next` always is. */
function after(key: string, since: string | null): boolean {
  if (since === null || key === NEXT) return true;
  const order = compareVersions(key, since);
  return order === null || order > 0;
}

/**
 * The previews to show, in order: the version being made's first (the staging app only), then the
 * released versions up to the app's own, the latest first, each in its file's order. A preview is
 * due when `audience` is among its audiences, `layout` and `platform` among its targets, its
 * feature is in this build and device (`available`), it is not seen, and its version is after
 * `since`. At most MAX_PREVIEWS. An app whose version is no number
 * ("unknown") counts every version as released, as "What's new" does (shownReleases).
 */
export function duePreviews({
  info,
  audience,
  layout,
  platform,
  state,
  releases = PREVIEW_RELEASES
}: DueOptions): PreviewId[] {
  const keys = Object.keys(releases)
    .filter((key) => {
      if (key === NEXT) return info.variant === "staging";
      const order = compareVersions(key, info.version);
      return order === null || order <= 0;
    })
    .sort((a, b) => {
      if (a === NEXT) return -1;
      if (b === NEXT) return 1;
      return -(compareVersions(a, b) ?? 0);
    });
  const seen = new Set(state.seen);
  const due: PreviewId[] = [];
  for (const key of keys) {
    if (!after(key, state.since)) continue;
    for (const id of releases[key] ?? []) {
      if (due.length >= MAX_PREVIEWS) return due;
      if (!isPreviewId(id) || seen.has(id) || due.includes(id)) continue;
      const preview = previewOf(id);
      if (!preview.audiences.includes(audience)) continue;
      if (preview.layouts && !preview.layouts.includes(layout)) continue;
      if (preview.platforms && !preview.platforms.includes(platform)) continue;
      if (preview.available && !preview.available()) continue;
      due.push(id);
    }
  }
  return due;
}
