import { useEffect, useState } from "react";

import { bytesToBase64 } from "@/lib/base64";
import {
  IMAGE_MIME,
  fetchImage,
  fetchImageView,
  imageMimeOf,
  type ImageRef,
  type ImageView
} from "@/lib/media/image";
import { pngSize } from "@/lib/media/png";
import type { RelayChannel } from "@/lib/nostr/relay";
import { currentRelays } from "@/lib/relays/current";

/*
 * The images the screens show (the business's avatar and full logo, the employees' photos), read
 * from the relays (src/lib/media/image.ts) once per launch, then from memory, as data URIs: an
 * image never changes (a new one has a new reference). Not kept on the device: the next launch
 * reads them again. An image read from its view (ImageView: the full logo on a payer's page, on
 * an employee's device) also keeps its size in pixels, which lays it out at its proportions.
 */

/** An image read: its data URI, and its size in pixels when its header gives it (a PNG's). */
export type LoadedImage = { uri: string; width: number | null; height: number | null };

const loaded = new Map<string, LoadedImage>();
const loading = new Map<string, Promise<LoadedImage | null>>();

function keyOf(ref: ImageRef): string {
  return `${ref.key}.${ref.hash}`;
}

function viewKeyOf(view: ImageView): string {
  return `view.${view.author}.${view.address}.${view.hash}`;
}

/** A data URI of `bytes`, a JPEG or a PNG (by their signature). */
export function imageUri(bytes: Uint8Array): string {
  return `data:${imageMimeOf(bytes) ?? IMAGE_MIME};base64,${bytesToBase64(bytes)}`;
}

function loadedOf(bytes: Uint8Array): LoadedImage {
  const size = pngSize(bytes);
  return { uri: imageUri(bytes), width: size?.width ?? null, height: size?.height ?? null };
}

/** Keeps `bytes` as the image of `ref` (just picked and published): shown at once. */
export function rememberImage(ref: ImageRef, bytes: Uint8Array): void {
  loaded.set(keyOf(ref), loadedOf(bytes));
}

/**
 * The image `key` names, read once at a time per list of relays (`read`): kept once found, never
 * when not (the next screen showing it asks again: no failure kept forever).
 */
function load(
  key: string,
  relays: readonly string[],
  read: () => Promise<Awaited<ReturnType<typeof fetchImage>>>
): Promise<LoadedImage | null> {
  const known = loaded.get(key);
  if (known) return Promise.resolve(known);
  // A read is shared only by callers of the same list: one on another list may find it where
  // this one does not.
  const readKey = `${key} ${relays.join(" ")}`;
  let running = loading.get(readKey);
  if (!running) {
    running = read()
      .then((found) => {
        if (found.status !== "found") return null;
        const image = loadedOf(found.bytes);
        loaded.set(key, image);
        return image;
      })
      .catch(() => null)
      .finally(() => loading.delete(readKey));
    loading.set(readKey, running);
  }
  return running;
}

/**
 * The data URI of the image `ref` names, from `relays` (the device's unless a caller names
 * another list); null when none holds it.
 */
export async function loadImage(
  ref: ImageRef,
  relays: readonly string[] = currentRelays()
): Promise<string | null> {
  const image = await load(keyOf(ref), relays, () => fetchImage(ref, relays));
  return image?.uri ?? null;
}

/**
 * The image `view` names, from `relays`, over `channel` (fetchImageView); null when it was not
 * found or the relays did not answer.
 */
export function loadImageView(
  view: ImageView,
  relays: readonly string[],
  channel: RelayChannel
): Promise<LoadedImage | null> {
  return load(viewKeyOf(view), relays, () => fetchImageView(view, relays, { channel }));
}

/**
 * The data URI of the image `ref` names: null while it is read, without one, or when no relay
 * holds it (the initials show meanwhile). Read from `relays` when given (a business the device
 * does not work with yet: an invitation's), else from the device's.
 */
export function useImageUri(ref: ImageRef | null, relays?: readonly string[]): string | null {
  const key = ref ? keyOf(ref) : null;
  const [shown, setShown] = useState<{ key: string; uri: string } | null>(() =>
    key && loaded.has(key) ? { key, uri: loaded.get(key)!.uri } : null
  );
  useEffect(() => {
    if (!ref || !key) return;
    let alive = true;
    void loadImage(ref, relays).then((uri) => {
      if (alive && uri) setShown({ key, uri });
    });
    return () => {
      alive = false;
    };
    // Keyed by the reference: another object of the same image (or list) reads nothing again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return null;
  return shown?.key === key ? shown.uri : (loaded.get(key)?.uri ?? null);
}

/** An image read from its view: being read, read, or not read (not found, or no answer). */
export type ImageViewState =
  { status: "loading" } | { status: "found"; image: LoadedImage } | { status: "missing" };

/**
 * The image `view` names, from `relays` (the device's when not given), over `channel`; null
 * without a view. Read once per view and list: "missing" stays until the screen asks again (a
 * new view, a new list, or another mount).
 */
export function useImageView(
  view: ImageView | null,
  { relays, channel }: { relays?: readonly string[]; channel: RelayChannel }
): ImageViewState | null {
  const key = view ? viewKeyOf(view) : null;
  const listKey = relays ? relays.join(" ") : "";
  const [read, setRead] = useState<{ key: string; list: string; state: ImageViewState } | null>(
    null
  );
  useEffect(() => {
    if (!view || !key) return;
    let alive = true;
    void loadImageView(view, relays ?? currentRelays(), channel).then((image) => {
      if (alive) {
        setRead({
          key,
          list: listKey,
          state: image ? { status: "found", image } : { status: "missing" }
        });
      }
    });
    return () => {
      alive = false;
    };
    // Keyed by the view and the list: another object of the same ones reads nothing again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, listKey, channel]);
  if (!key) return null;
  const known = loaded.get(key);
  if (known) return { status: "found", image: known };
  return read?.key === key && read.list === listKey ? read.state : { status: "loading" };
}

/** Tests only: forgets the images read. */
export function resetImages(): void {
  loaded.clear();
  loading.clear();
}
