import type { ReactNode } from "react";

import { logFailure } from "@/lib/log/log";

import type { LogoSize } from "./logo-image";
import { PickImageError } from "./pick-image";
import { rasterPng, svgPlan, SVG_RASTER_TIMEOUT_MS } from "./svg-raster";

/*
 * An SVG logo made a PNG on the web (svg-raster.ts): drawn by the browser, in the page, with the
 * steps of the apps' page (rasterPage), which the web app's policy would not run (no inline
 * script). Loaded as an image, the SVG runs no script and loads nothing from outside. Nothing to
 * mount: `host` is null.
 */

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/** As the apps' (svg-logo.tsx): the PNG of an SVG logo's text, drawn in the page. */
export function useSvgRaster(): {
  rasterize: (svg: string) => Promise<Uint8Array>;
  host: ReactNode;
} {
  return { rasterize: rasterizeSvg, host: null };
}

/** The PNG of the SVG `svg`; rejects with a PickImageError ("unreadable"). */
export async function rasterizeSvg(svg: string): Promise<Uint8Array> {
  const plan = svgPlan(svg);
  if (!plan) throw new PickImageError("unreadable", "Not an SVG of a known size");
  let failure = "size";
  try {
    const deadline = Date.now() + SVG_RASTER_TIMEOUT_MS;
    const doc = new DOMParser().parseFromString(plan.svg, "image/svg+xml");
    const root = doc.documentElement;
    if (
      root.namespaceURI !== SVG_NAMESPACE ||
      root.localName !== "svg" ||
      doc.getElementsByTagName("parsererror").length > 0
    ) {
      failure = "root";
    } else {
      if (plan.viewBox !== null) root.setAttribute("viewBox", plan.viewBox);
      for (const size of plan.sizes) {
        const png = await drawn(doc, root, size, deadline - Date.now());
        const bytes = rasterPng(png, plan);
        if (bytes) return bytes;
        if (png === null) {
          failure = "canvas";
          break;
        }
      }
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    failure = name === "TimeoutError" ? "timeout" : name === "LoadError" ? "load" : "canvas";
  }
  logFailure("Drawing an SVG logo failed", { name: failure });
  throw new PickImageError("unreadable", `The SVG could not be drawn (${failure})`);
}

/**
 * The base64 of the PNG of `doc` drawn at `size` (its root given that size); null when the canvas
 * gave none. Rejects when its image cannot load (LoadError), or does not within `ms` (TimeoutError).
 */
async function drawn(
  doc: Document,
  root: Element,
  size: LogoSize,
  ms: number
): Promise<string | null> {
  root.setAttribute("width", String(size.width));
  root.setAttribute("height", String(size.height));
  const text = new XMLSerializer().serializeToString(doc);
  const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
  try {
    const image = await loaded(url, ms);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(image, 0, 0, size.width, size.height);
    const data = canvas.toDataURL("image/png");
    const prefix = "data:image/png;base64,";
    return data.startsWith(prefix) ? data.slice(prefix.length) : null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function loaded(url: string, ms: number): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(
      () => {
        const error = new Error("The SVG did not load in time");
        error.name = "TimeoutError";
        reject(error);
      },
      Math.max(0, ms)
    );
    image.onload = () => {
      clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(timer);
      const error = new Error("The SVG could not load");
      error.name = "LoadError";
      reject(error);
    };
    image.src = url;
  });
}
