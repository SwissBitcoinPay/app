/**
 * @jest-environment ./jest/jsdom-environment.js
 */
import { utf8ToBytes } from "@noble/hashes/utils.js";

import { pngSize } from "@/features/media/logo-image";
import { LOGO_SOURCES, pickLogoFile } from "@/features/media/logo-source.web";
import { PickImageError } from "@/features/media/pick-image";
import { SVG_RASTER_TIMEOUT_MS } from "@/features/media/svg-raster";
import { rasterizeSvg, useSvgRaster } from "@/features/media/svg-logo.web";
import { bytesToBase64 } from "@/lib/base64";
import { MAX_IMAGE_BYTES } from "@/lib/media/image";

/** The browser's file picker (expo-image-picker on the web), faked: what it gives next. */
const mockLibrary = jest.fn();
jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: (options: unknown) => mockLibrary(options)
}));

/** The first bytes of a PNG of `width` × `height` px (signature, header), then zeros. */
function pngOf(width: number, height: number, length = 64): Uint8Array {
  const bytes = new Uint8Array(Math.max(length, 33));
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

async function code(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => null,
    (reason: unknown) => reason
  );
  return error instanceof PickImageError ? error.code : String(error);
}

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 100"><rect/></svg>';

describe("the web's logo file", () => {
  beforeEach(() => {
    mockLibrary.mockReset().mockResolvedValue({ canceled: true, assets: null });
  });

  it("comes from the browser's file picker alone, read whole", async () => {
    expect(LOGO_SOURCES).toEqual(["files"]);
    const png = pngOf(10, 10);
    mockLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "blob:x", width: 10, height: 10, base64: bytesToBase64(png) }]
    });
    await expect(pickLogoFile("files")).resolves.toEqual({
      kind: "raster",
      uri: `data:image/png;base64,${bytesToBase64(png)}`
    });
    expect(mockLibrary).toHaveBeenCalledWith({ mediaTypes: ["images"], base64: true, quality: 1 });
  });

  it("is told by its bytes: an SVG named as a PNG is an SVG, a GIF no logo", async () => {
    mockLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "blob:x", mimeType: "image/png", base64: bytesToBase64(utf8ToBytes(SVG)) }]
    });
    await expect(pickLogoFile("files")).resolves.toEqual({ kind: "svg", text: SVG });
    mockLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "blob:x", base64: bytesToBase64(utf8ToBytes("GIF89a")) }]
    });
    await expect(code(pickLogoFile("files"))).resolves.toBe("unreadable");
  });

  it("is none when the picker closes, unreadable when it fails or gives no bytes", async () => {
    await expect(pickLogoFile("files")).resolves.toBeNull();
    mockLibrary.mockResolvedValue({ canceled: false, assets: [{ uri: "blob:x" }] });
    await expect(code(pickLogoFile("files"))).resolves.toBe("unreadable");
    mockLibrary.mockRejectedValue(new Error("Failed to read the selected media"));
    await expect(code(pickLogoFile("files"))).resolves.toBe("unreadable");
  });
});

describe("an SVG drawn in the page", () => {
  /** What the page's canvas makes a PNG of: `weight(width)` bytes; whether its images load, fail or never answer. */
  let weight: (width: number) => number;
  let loads: "yes" | "error" | "never";
  let drawn: string[];
  const saved: Record<string, unknown> = {};

  beforeAll(() => {
    const { JSDOM } = globalThis as unknown as typeof import("jsdom");
    const { window } = new JSDOM("<!doctype html><body></body>");
    const blobs = new Map<string, string>();
    const page = {
      DOMParser: window.DOMParser,
      XMLSerializer: window.XMLSerializer,
      document: window.document,
      Blob: class {
        text: string;
        constructor(parts: string[]) {
          this.text = parts.join("");
        }
      },
      Image: class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(url: string) {
          drawn.push(blobs.get(url) ?? "");
          if (loads === "yes") setTimeout(() => this.onload?.(), 0);
          if (loads === "error") setTimeout(() => this.onerror?.(), 0);
        }
      }
    };
    const globals = globalThis as unknown as Record<string, unknown>;
    for (const [name, value] of Object.entries(page)) {
      saved[name] = globals[name];
      globals[name] = value;
    }
    jest.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      const url = `blob:page/${blobs.size}`;
      blobs.set(url, (blob as unknown as { text: string }).text);
      return url;
    });
    jest.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const canvas = window.HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
    canvas.getContext = () => ({ drawImage: () => undefined });
    canvas.toDataURL = function (this: { width: number; height: number }) {
      return `data:image/png;base64,${bytesToBase64(pngOf(this.width, this.height, weight(this.width)))}`;
    };
  });

  afterAll(() => {
    const globals = globalThis as unknown as Record<string, unknown>;
    for (const [name, value] of Object.entries(saved)) globals[name] = value;
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    weight = () => 100;
    loads = "yes";
    drawn = [];
  });

  it("needs nothing mounted", () => {
    expect(useSvgRaster().host).toBeNull();
  });

  it("is drawn at the first size whose PNG fits one record, its root given that size", async () => {
    weight = (width) => (width > 480 ? MAX_IMAGE_BYTES + 1 : 500);
    const png = await rasterizeSvg(SVG);
    expect(pngSize(png)).toEqual({ width: 480, height: 120 });
    expect(drawn).toHaveLength(3);
    expect(drawn[2]).toContain('width="480"');
    expect(drawn[2]).toContain('height="120"');
  });

  it("gives a root sized in pixels a viewBox of its size", async () => {
    const png = await rasterizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="40"/>'
    );
    expect(pngSize(png)).toEqual({ width: 120, height: 240 });
    expect(drawn[0]).toContain('viewBox="0 0 20 40"');
  });

  it("is refused without a size, not well formed, unloaded, or too heavy at every size", async () => {
    await expect(code(rasterizeSvg('<svg xmlns="http://www.w3.org/2000/svg"/>'))).resolves.toBe(
      "unreadable"
    );
    await expect(
      code(rasterizeSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g></svg>'))
    ).resolves.toBe("unreadable");
    expect(drawn).toEqual([]);
    loads = "error";
    await expect(code(rasterizeSvg(SVG))).resolves.toBe("unreadable");
    loads = "yes";
    weight = () => MAX_IMAGE_BYTES + 1;
    await expect(code(rasterizeSvg(SVG))).resolves.toBe("unreadable");
    expect(drawn).toHaveLength(1 + 5);
  });

  it("is refused when the browser does not draw it in time", async () => {
    jest.useFakeTimers();
    try {
      loads = "never";
      const failed = code(rasterizeSvg(SVG));
      await jest.advanceTimersByTimeAsync(SVG_RASTER_TIMEOUT_MS);
      await expect(failed).resolves.toBe("unreadable");
    } finally {
      jest.useRealTimers();
    }
  });
});
