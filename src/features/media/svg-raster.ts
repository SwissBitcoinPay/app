import { base64ToBytes } from "@/lib/base64";
import { MAX_IMAGE_BYTES } from "@/lib/media/image";

import { logoSizes, MAX_SVG_BYTES, pngSize, readSvgRoot, type LogoSize } from "./logo-image";

/*
 * An SVG logo made a PNG (logo-image.ts): by a browser engine, which draws SVG as the design tools
 * that wrote it do (style sheets, gradients, masks), on a canvas, exported as a PNG. In the page on
 * the web (svg-logo.web.tsx), in a hidden WebView in the apps (svg-logo.tsx), whose page is
 * rasterPage(): Hermes keeps no function's source (Function.prototype.toString), so the page's
 * script is text, and the web app's own policy runs no script but its files, so the web draws with
 * its own code (the same steps). Loaded as an image, an SVG runs no script and loads nothing from
 * outside (HTML's "secure static mode"); the page's policy allows nothing else either.
 *
 * Its size is read here, before any engine sees it (readSvgRoot): from its `viewBox`, else from
 * its `width` and `height` in pixels, else it is refused. It is drawn at the sizes of its shape
 * that fit LOGO_BOXES (an SVG is sharp at any size), the largest first, until its PNG fits one
 * record (MAX_IMAGE_BYTES). Only the PNG is kept: the SVG is never stored nor shown to anyone.
 */

/** How long an engine may take to draw an SVG at all its sizes. */
export const SVG_RASTER_TIMEOUT_MS = 10_000;

/** What an engine draws: the SVG, the `viewBox` its root is given, the sizes in turn. */
export type SvgPlan = {
  svg: string;
  /**
   * `0 0 <width> <height>` of a root sized in pixels without a (valid) `viewBox`, so that its
   * drawing scales with the size it is given; null when its own is kept.
   */
  viewBox: string | null;
  sizes: LogoSize[];
};

/** A number of SVG's grammar (SVG 1.1 § 4.2), positive or not. */
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/** The width and height of a `viewBox` (`min-x min-y width height`); null when not one. */
function viewBoxSize(value: string | undefined): LogoSize | null {
  if (value === undefined) return null;
  const parts = value.trim().split(/[\s,]+/);
  if (parts.length !== 4 || !parts.every((part) => NUMBER.test(part))) return null;
  const [width, height] = [Number(parts[2]), Number(parts[3])];
  return positive(width) && positive(height) ? { width, height } : null;
}

/** A length in pixels (`120`, `120px`); null for any other unit, a percentage, or none. */
function pixels(value: string | undefined): number | null {
  const match = /^\s*(.+?)(?:px)?\s*$/.exec(value ?? "");
  if (!match || !NUMBER.test(match[1]!)) return null;
  const length = Number(match[1]);
  return positive(length) ? length : null;
}

/** How to draw the SVG `text`; null when it is not one, or tells no size (see above). */
export function svgPlan(text: string): SvgPlan | null {
  // Its characters: at most as many as its UTF-8 bytes, which the pickers limit already.
  if (text.length > MAX_SVG_BYTES) return null;
  const root = readSvgRoot(text);
  if (!root) return null;
  const box = viewBoxSize(root.viewBox);
  const width = pixels(root.width);
  const height = pixels(root.height);
  const shape = box ?? (width !== null && height !== null ? { width, height } : null);
  if (!shape) return null;
  return {
    svg: text,
    viewBox: box ? null : `0 0 ${width} ${height}`,
    sizes: logoSizes(shape.width, shape.height, true)
  };
}

/**
 * The PNG an engine drew for `plan`, as the base64 of its canvas: its bytes when they are a PNG of
 * one of the plan's sizes, of one record at most; null otherwise.
 */
export function rasterPng(base64: unknown, plan: SvgPlan): Uint8Array | null {
  if (typeof base64 !== "string" || base64.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) return null;
  const bytes = base64ToBytes(base64);
  if (!bytes || bytes.length > MAX_IMAGE_BYTES) return null;
  const size = pngSize(bytes);
  return size && plan.sizes.some((s) => s.width === size.width && s.height === size.height)
    ? bytes
    : null;
}

/** What the page of rasterPage posts: the PNG drawn, or why there is none. */
export type RasterAnswer = { png: Uint8Array } | { failure: string };

/** The message a page of `plan` posted (the WebView's `onMessage`), checked. */
export function readRasterMessage(data: unknown, plan: SvgPlan): RasterAnswer {
  if (typeof data !== "string" || data.length > 64_000) return { failure: "message" };
  let message: unknown;
  try {
    message = JSON.parse(data);
  } catch {
    return { failure: "message" };
  }
  if (typeof message !== "object" || message === null) return { failure: "message" };
  const { ok, png, reason } = message as Record<string, unknown>;
  if (ok !== true) {
    // The page's own words only, never the SVG's.
    return {
      failure: typeof reason === "string" && /^[a-z]{1,16}$/.test(reason) ? reason : "page"
    };
  }
  const bytes = rasterPng(png, plan);
  return bytes ? { png: bytes } : { failure: "png" };
}

/**
 * The policy of the apps' page: its own inline script, images of `data:` and `blob:` URLs (the SVG
 * drawn), nothing else (no request, no frame, no form).
 */
export const RASTER_CSP = "default-src 'none'; img-src data: blob:; script-src 'unsafe-inline'";

/**
 * The script of the apps' page: draws `job` (an SvgPlan and MAX_IMAGE_BYTES), at each size in
 * turn, then posts `{ ok: true, png }` (the canvas's base64) for the first PNG that fits, or
 * `{ ok: false, reason }`. JavaScript of the oldest WebViews the apps run on: no module, no arrow.
 */
const PAGE_SCRIPT = `(function () {
  "use strict";
  function post(message) {
    window.ReactNativeWebView.postMessage(JSON.stringify(message));
  }
  function fail(reason) {
    post({ ok: false, reason: reason });
  }
  var doc;
  try {
    doc = new DOMParser().parseFromString(job.svg, "image/svg+xml");
  } catch (error) {
    return fail("parse");
  }
  var root = doc.documentElement;
  if (
    !root ||
    root.namespaceURI !== "http://www.w3.org/2000/svg" ||
    root.localName !== "svg" ||
    doc.getElementsByTagName("parsererror").length > 0
  ) {
    return fail("root");
  }
  if (job.viewBox !== null) root.setAttribute("viewBox", job.viewBox);
  function draw(index) {
    if (index >= job.sizes.length) return fail("size");
    var size = job.sizes[index];
    root.setAttribute("width", String(size.width));
    root.setAttribute("height", String(size.height));
    var url;
    try {
      var text = new XMLSerializer().serializeToString(doc);
      url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
    } catch (error) {
      return fail("serialize");
    }
    var image = new Image();
    image.onload = function () {
      URL.revokeObjectURL(url);
      var data;
      try {
        var canvas = document.createElement("canvas");
        canvas.width = size.width;
        canvas.height = size.height;
        canvas.getContext("2d").drawImage(image, 0, 0, size.width, size.height);
        data = canvas.toDataURL("image/png");
      } catch (error) {
        return fail("canvas");
      }
      var prefix = "data:image/png;base64,";
      if (data.indexOf(prefix) !== 0) return fail("canvas");
      var png = data.slice(prefix.length);
      var padding = png.charAt(png.length - 1) === "=" ? (png.charAt(png.length - 2) === "=" ? 2 : 1) : 0;
      if ((png.length / 4) * 3 - padding <= job.maxBytes) post({ ok: true, png: png });
      else draw(index + 1);
    };
    image.onerror = function () {
      URL.revokeObjectURL(url);
      fail("load");
    };
    image.src = url;
  }
  draw(0);
})();`;

/**
 * `value` as JSON that a script element's text may hold: no `<` (no `</script>` can end it early),
 * nor a line or paragraph separator (which older engines take for a line's end in a string).
 */
function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** The apps' page that draws `plan` (RASTER_CSP, PAGE_SCRIPT), the job in its script. */
export function rasterPage(plan: SvgPlan): string {
  const job = scriptJson({
    svg: plan.svg,
    viewBox: plan.viewBox,
    sizes: plan.sizes,
    maxBytes: MAX_IMAGE_BYTES
  });
  return [
    "<!doctype html>",
    '<html><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${RASTER_CSP}">`,
    "</head><body><script>",
    `var job = ${job};`,
    PAGE_SCRIPT,
    "</script></body></html>"
  ].join("\n");
}
