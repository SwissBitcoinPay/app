import * as ImageManipulator from "expo-image-manipulator";

import { base64ToBytes, bytesToBase64 } from "@/lib/base64";
import { MAX_IMAGE_BYTES } from "@/lib/media/image";

import { PickImageError } from "./pick-image";

/*
 * The business's full logo, as the customers see it (the point of sale's code screen, the payment
 * links, the invoices' PDF): its whole picture, of any shape, never cropped, a transparent
 * background kept. A PNG of one record on the relays (MAX_IMAGE_BYTES, src/lib/media/image.ts),
 * made from a PNG, a JPEG or an SVG file (logo-picker.tsx). What a file is, its bytes tell, never
 * the type its picker announced. Shared by the apps' and the web's pickers (logo-source.ts,
 * svg-logo.tsx and their web versions).
 */

/** Where a logo comes from: the photo library (the apps), or a file (the system's or the browser's picker). */
export type LogoSource = "library" | "files";

/** A file picked for a logo, before it is made a PNG: a picture to decode, or an SVG's text. */
export type PickedLogo = { kind: "raster"; uri: string } | { kind: "svg"; text: string };

export type LogoSize = { width: number; height: number };

/**
 * The boxes a logo is made to fit, the largest first, until its PNG fits one record: three times
 * as wide as high, the shape of most logos' (a horizontal one fills the width, a square or a
 * vertical one the height). The largest is twice the largest box a logo is drawn in (240 × 64 pt,
 * the point of sale's on a computer), and some.
 */
export const LOGO_BOXES: readonly LogoSize[] = [
  { width: 720, height: 240 },
  { width: 600, height: 200 },
  { width: 480, height: 160 },
  { width: 360, height: 120 },
  { width: 240, height: 80 }
];

/** Largest SVG file read: a logo's is a few kilobytes, one of a design tool a few hundred. */
export const MAX_SVG_BYTES = 1_000_000;

/**
 * Largest file read to tell what it is: its bytes are read whole (the system's picker gives no
 * other way to an Android document) and decoded once.
 */
export const MAX_LOGO_FILE_BYTES = 10_000_000;

/** The types the system's file picker offers: what a logo is made from. */
export const LOGO_MIME_TYPES = ["image/png", "image/jpeg", "image/svg+xml"];

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function startsWith(bytes: Uint8Array, prefix: readonly number[]): boolean {
  return bytes.length >= prefix.length && prefix.every((byte, i) => bytes[i] === byte);
}

/** Whether `bytes` start as a PNG does (its 8-byte signature). */
export function isPng(bytes: Uint8Array): boolean {
  return startsWith(bytes, PNG_SIGNATURE);
}

/** The size in pixels a PNG's header gives (src/lib/media/png.ts). */
export { pngSize } from "@/lib/media/png";

/**
 * What a logo file is, from its bytes: a PNG or a JPEG by their signatures, an SVG by its root
 * element (readSvgRoot); null for anything else.
 */
export function sniffLogo(bytes: Uint8Array): LogoKind | null {
  if (isPng(bytes)) return "png";
  // JPEG's start of image, then a marker.
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (bytes.length > MAX_SVG_BYTES) return null;
  const text = utf8Text(bytes);
  return text !== null && readSvgRoot(text) !== null ? "svg" : null;
}

export type LogoKind = "png" | "jpeg" | "svg";

/** A decoder that refuses what is not UTF-8, where the engine has one (else, a lenient one). */
function utf8Decoder(): TextDecoder {
  try {
    return new TextDecoder("utf-8", { fatal: true });
  } catch {
    return new TextDecoder();
  }
}

/** `bytes` as UTF-8 text, its byte order mark left out; null when they are not UTF-8. */
export function utf8Text(bytes: Uint8Array): string | null {
  try {
    const text = utf8Decoder().decode(bytes);
    return text.startsWith("\uFEFF") ? text.slice(1) : text;
  } catch {
    return null;
  }
}

/** An XML name (XML 1.0 § 2.3), of the characters a tag's name is written with in practice. */
const NAME = /[A-Za-z_][\w.:-]*/y;
/** An attribute, where the last one ended: its name, then its value in double or single quotes. */
const ATTRIBUTE = /\s+([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
/** The end of a start tag, where its last attribute ended. */
const TAG_END = /\s*\/?>/y;

/**
 * The attributes of the root element of the XML `text` when it is an SVG's (`svg`, of any prefix),
 * as written (entities not expanded); null otherwise. Read before a browser engine parses it
 * (svg-raster.ts), which refuses it again if its parser finds another root: whatever is read here
 * only sizes the picture.
 */
export function readSvgRoot(text: string): Record<string, string> | null {
  let at = 0;
  // The prolog: the XML declaration, processing instructions, comments, a document type (its
  // internal subset in brackets), white space.
  for (;;) {
    while (at < text.length && /\s/.test(text[at]!)) at++;
    let end = -1;
    if (text.startsWith("<?", at)) {
      end = text.indexOf("?>", at);
      if (end >= 0) end += 2;
    } else if (text.startsWith("<!--", at)) {
      end = text.indexOf("-->", at + 4);
      if (end >= 0) end += 3;
    } else if (text.startsWith("<!DOCTYPE", at)) {
      const bracket = text.indexOf("[", at);
      const close = text.indexOf(">", at);
      if (bracket >= 0 && (close < 0 || bracket < close)) {
        const subset = text.indexOf("]", bracket);
        end = subset < 0 ? -1 : text.indexOf(">", subset);
      } else {
        end = close;
      }
      if (end >= 0) end += 1;
    } else {
      break;
    }
    if (end < 0) return null;
    at = end;
  }
  if (text[at] !== "<") return null;
  NAME.lastIndex = at + 1;
  const name = NAME.exec(text)?.[0];
  if (!name || name.slice(name.lastIndexOf(":") + 1) !== "svg") return null;
  at += 1 + name.length;
  const attributes: Record<string, string> = {};
  for (;;) {
    ATTRIBUTE.lastIndex = at;
    const match = ATTRIBUTE.exec(text);
    if (!match) break;
    attributes[match[1]!] = match[2] ?? match[3] ?? "";
    at = ATTRIBUTE.lastIndex;
  }
  TAG_END.lastIndex = at;
  return TAG_END.test(text) ? attributes : null;
}

/** A data URI of a PNG's or a JPEG's `bytes`: what the image library decodes on every platform. */
export function pictureUri(bytes: Uint8Array, kind: "png" | "jpeg"): string {
  return `data:image/${kind};base64,${bytesToBase64(bytes)}`;
}

/**
 * `width` × `height` made to fit `box`, its shape kept (rounded, 1 px at least); never enlarged
 * unless `enlarge` (an SVG, drawn sharp at any size).
 */
export function fitInBox(width: number, height: number, box: LogoSize, enlarge = false): LogoSize {
  const scale = Math.min(box.width / width, box.height / height, enlarge ? Infinity : 1);
  return {
    width: Math.max(1, Math.min(box.width, Math.round(width * scale))),
    height: Math.max(1, Math.min(box.height, Math.round(height * scale)))
  };
}

/** The sizes a `width` × `height` logo is tried at, LOGO_BOXES in turn, each once. */
export function logoSizes(width: number, height: number, enlarge = false): LogoSize[] {
  const sizes: LogoSize[] = [];
  for (const box of LOGO_BOXES) {
    const size = fitInBox(width, height, box, enlarge);
    if (!sizes.some((tried) => tried.width === size.width && tried.height === size.height)) {
      sizes.push(size);
    }
  }
  return sizes;
}

/**
 * The picture `source` (a URI: a file, a data URI, the web's blob) as the logo's PNG: decoded
 * once, then at each of its sizes (logoSizes, never enlarged), the first PNG of one record at most
 * (MAX_IMAGE_BYTES). Its transparency is kept: a PNG has an alpha channel, a JPEG has none to keep.
 * Rejects with a PickImageError ("unreadable") when it cannot be decoded or made small enough.
 */
export async function logoPng(source: string): Promise<Uint8Array> {
  // Released once done with (SharedObject.release: native memory, GC'd late otherwise).
  let decoded: ImageManipulator.ImageRef | null = null;
  let image: ImageManipulator.ImageRef | null = null;
  try {
    const context = ImageManipulator.ImageManipulator.manipulate(source);
    try {
      decoded = await context.renderAsync();
    } finally {
      context.release();
    }
    const { width, height } = decoded;
    if (!(width > 0 && height > 0)) throw new Error("The image has no size");
    for (const size of logoSizes(width, height)) {
      image?.release();
      image = null;
      const resized = ImageManipulator.ImageManipulator.manipulate(decoded);
      try {
        if (size.width !== width || size.height !== height) resized.resize(size);
        image = await resized.renderAsync();
      } finally {
        resized.release();
      }
      const saved = await image.saveAsync({
        format: ImageManipulator.SaveFormat.PNG,
        base64: true
      });
      const bytes = saved.base64 ? base64ToBytes(saved.base64.replace(/\s+/g, "")) : null;
      if (bytes && isPng(bytes) && bytes.length <= MAX_IMAGE_BYTES) return bytes;
    }
  } catch (error) {
    throw new PickImageError("unreadable", error instanceof Error ? error.message : String(error));
  } finally {
    image?.release();
    decoded?.release();
  }
  throw new PickImageError("unreadable", "The logo could not be made small enough");
}

/**
 * A logo file's `bytes`, told by their content (sniffLogo): a PNG or a JPEG as a data URI to
 * decode, an SVG as its text (MAX_SVG_BYTES at most). Throws a PickImageError ("unreadable") for
 * anything else, a file too large to read included.
 */
export function pickedLogoOf(bytes: Uint8Array): PickedLogo {
  if (bytes.length === 0 || bytes.length > MAX_LOGO_FILE_BYTES) {
    throw new PickImageError("unreadable", "The file is empty or too large");
  }
  const kind = sniffLogo(bytes);
  if (kind === "png" || kind === "jpeg") return { kind: "raster", uri: pictureUri(bytes, kind) };
  const text = kind === "svg" ? utf8Text(bytes) : null;
  if (text === null) throw new PickImageError("unreadable", "Not a PNG, a JPEG nor an SVG");
  return { kind: "svg", text };
}
