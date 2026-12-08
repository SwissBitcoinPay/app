import { utf8ToBytes } from "@noble/hashes/utils.js";

import {
  fitInBox,
  logoPng,
  logoSizes,
  MAX_LOGO_FILE_BYTES,
  MAX_SVG_BYTES,
  pickedLogoOf,
  pngSize,
  readSvgRoot,
  sniffLogo
} from "@/features/media/logo-image";
import { PickImageError } from "@/features/media/pick-image";
import { base64ToBytes, bytesToBase64 } from "@/lib/base64";
import { MAX_IMAGE_BYTES } from "@/lib/media/image";

/** The first bytes of a PNG of `width` × `height` px (its signature and header), then zeros up to `length`. */
function pngOf(width: number, height: number, length = 64): Uint8Array {
  const bytes = new Uint8Array(Math.max(length, 33));
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}

/**
 * expo-image-manipulator, faked: a file decodes to `mockDecoded` px (or fails to), a resize gives
 * its size, and a PNG saved of `width` × `height` px weighs width × height × `mockDensity` bytes,
 * so that each test says which attempt fits. Each render, save and release is recorded.
 */
/** The base64 of a PNG saved of `width` × `height` px: its weight is `mockDensity` a pixel. */
function mockPngBase64(width: number, height: number): string {
  return bytesToBase64(pngOf(width, height, Math.ceil(width * height * mockDensity)));
}

let mockDecoded: { width: number; height: number } | null = { width: 2000, height: 500 };
let mockDensity = 0.1;
const mockRendered: { source: unknown; resize: unknown }[] = [];
const mockSaved: { format: unknown; width: number; height: number }[] = [];
const mockMade: { released: boolean }[] = [];

jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg", PNG: "png" },
  ImageManipulator: {
    manipulate: (source: { width: number; height: number } | string) => {
      let resize: { width: number; height: number } | null = null;
      const made = { released: false };
      mockMade.push(made);
      const context = {
        resize: (size: { width: number; height: number }) => {
          resize = size;
          return context;
        },
        renderAsync: async () => {
          const size = resize ?? (typeof source === "string" ? mockDecoded : source);
          if (!size) throw new Error("Could not decode the image");
          mockRendered.push({ source, resize });
          const image = { released: false };
          mockMade.push(image);
          return {
            ...size,
            saveAsync: async ({ format }: { format: string }) => {
              mockSaved.push({ format, ...size });
              return { base64: mockPngBase64(size.width, size.height) };
            },
            release: () => {
              image.released = true;
            }
          };
        },
        release: () => {
          made.released = true;
        }
      };
      return context;
    }
  }
}));

beforeEach(() => {
  mockDecoded = { width: 2000, height: 500 };
  mockDensity = 0.1;
  mockRendered.length = 0;
  mockSaved.length = 0;
  mockMade.length = 0;
});

async function failure(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => null,
    (reason: unknown) => reason
  );
  if (!(error instanceof PickImageError)) throw new Error(`Not a PickImageError: ${String(error)}`);
  return error.code;
}

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 10"><rect/></svg>';

describe("sniffLogo", () => {
  it("tells a PNG and a JPEG by their signatures", () => {
    expect(sniffLogo(pngOf(10, 10))).toBe("png");
    expect(sniffLogo(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe("jpeg");
  });

  it("tells an SVG by its root, after its prolog and a byte order mark", () => {
    expect(sniffLogo(utf8ToBytes(SVG))).toBe("svg");
    const prolog = [
      "﻿<?xml version='1.0' encoding='UTF-8'?>",
      "<!-- Generator: a design tool -->",
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [',
      '  <!ENTITY ns "http://www.w3.org/2000/svg">',
      "]>",
      '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" width="10" height="10"/>'
    ].join("\n");
    expect(sniffLogo(utf8ToBytes(prolog))).toBe("svg");
  });

  it("refuses anything else, whatever its name or type said", () => {
    expect(sniffLogo(utf8ToBytes("<html><body><svg/></body></html>"))).toBeNull();
    expect(sniffLogo(utf8ToBytes("GIF89a"))).toBeNull();
    expect(sniffLogo(new Uint8Array([0x52, 0x49, 0x46, 0x46]))).toBeNull();
    expect(sniffLogo(new Uint8Array([0xc3, 0x28, 0x3c, 0x73, 0x76, 0x67]))).toBeNull();
    // An SVG over MAX_SVG_BYTES is never read.
    const large = `<svg viewBox="0 0 1 1">${" ".repeat(MAX_SVG_BYTES)}</svg>`;
    expect(sniffLogo(utf8ToBytes(large))).toBeNull();
  });
});

describe("readSvgRoot", () => {
  it("gives the root's attributes as written, in either quotes", () => {
    expect(readSvgRoot(`<svg  width='120px'\nheight="40" viewBox = "0,0,12,4">`)).toEqual({
      width: "120px",
      height: "40",
      viewBox: "0,0,12,4"
    });
    expect(readSvgRoot("<svg>")).toEqual({});
  });

  it("refuses a root of another name, an unended prolog or a broken tag", () => {
    expect(readSvgRoot("<svgx/>")).toBeNull();
    expect(readSvgRoot("text <svg/>")).toBeNull();
    expect(readSvgRoot("<!-- <svg/>")).toBeNull();
    expect(readSvgRoot('<svg width="1>')).toBeNull();
    expect(readSvgRoot("<svg width=1>")).toBeNull();
  });
});

describe("fitInBox and logoSizes", () => {
  it("keeps the logo's shape inside each box, never enlarged", () => {
    expect(fitInBox(2000, 500, { width: 720, height: 240 })).toEqual({ width: 720, height: 180 });
    expect(fitInBox(500, 2000, { width: 720, height: 240 })).toEqual({ width: 60, height: 240 });
    expect(fitInBox(100, 40, { width: 720, height: 240 })).toEqual({ width: 100, height: 40 });
    expect(fitInBox(10, 5, { width: 720, height: 240 }, true)).toEqual({ width: 480, height: 240 });
    expect(fitInBox(5000, 1, { width: 240, height: 80 })).toEqual({ width: 240, height: 1 });
  });

  it("tries each size once, the largest first", () => {
    expect(logoSizes(1000, 1000)).toEqual([
      { width: 240, height: 240 },
      { width: 200, height: 200 },
      { width: 160, height: 160 },
      { width: 120, height: 120 },
      { width: 80, height: 80 }
    ]);
    expect(logoSizes(100, 40)).toEqual([{ width: 100, height: 40 }]);
  });
});

describe("pngSize", () => {
  it("reads a PNG's header, and nothing else", () => {
    expect(pngSize(pngOf(720, 167))).toEqual({ width: 720, height: 167 });
    expect(pngSize(pngOf(0, 10))).toBeNull();
    expect(pngSize(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
    expect(pngSize(pngOf(10, 10).slice(0, 20))).toBeNull();
  });
});

describe("logoPng", () => {
  it("makes the picture a PNG of its shape, in the largest box first", async () => {
    const bytes = await logoPng("file:///logo.jpg");
    expect(pngSize(bytes)).toEqual({ width: 720, height: 180 });
    expect(mockSaved).toEqual([{ format: "png", width: 720, height: 180 }]);
    expect(mockRendered[0]).toEqual({ source: "file:///logo.jpg", resize: null });
    expect(mockMade.every((made) => made.released)).toBe(true);
  });

  it("tries the next boxes until its PNG fits one record", async () => {
    // 720 × 180 and 600 × 150 weigh more than MAX_IMAGE_BYTES, 480 × 120 less.
    mockDensity = (MAX_IMAGE_BYTES / (480 * 120)) * 0.99;
    const bytes = await logoPng("file:///logo.png");
    expect(mockSaved.map(({ width, height }) => [width, height])).toEqual([
      [720, 180],
      [600, 150],
      [480, 120]
    ]);
    expect(bytes.length).toBeLessThanOrEqual(MAX_IMAGE_BYTES);
    expect(mockMade.every((made) => made.released)).toBe(true);
  });

  it("never enlarges a small picture, saved at its own size once", async () => {
    mockDecoded = { width: 100, height: 40 };
    const bytes = await logoPng("file:///small.png");
    expect(pngSize(bytes)).toEqual({ width: 100, height: 40 });
    expect(mockRendered.map(({ resize }) => resize)).toEqual([null, null]);
  });

  it("fails when no box makes it light enough, or it cannot be decoded", async () => {
    mockDensity = 10;
    await expect(failure(logoPng("file:///busy.png"))).resolves.toBe("unreadable");
    expect(mockSaved).toHaveLength(5);
    expect(mockMade.every((made) => made.released)).toBe(true);
    mockDecoded = null;
    await expect(failure(logoPng("file:///broken.png"))).resolves.toBe("unreadable");
  });
});

describe("pickedLogoOf", () => {
  it("gives a PNG or a JPEG as a data URI of their own type, an SVG as its text", () => {
    const png = pngOf(10, 10);
    expect(pickedLogoOf(png)).toEqual({
      kind: "raster",
      uri: `data:image/png;base64,${bytesToBase64(png)}`
    });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 1, 2]);
    const picked = pickedLogoOf(jpeg);
    expect(picked.kind === "raster" && picked.uri.startsWith("data:image/jpeg;base64,")).toBe(true);
    expect(
      picked.kind === "raster" && base64ToBytes(picked.uri.slice("data:image/jpeg;base64,".length))
    ).toEqual(jpeg);
    expect(pickedLogoOf(utf8ToBytes(`﻿${SVG}`))).toEqual({ kind: "svg", text: SVG });
  });

  it("refuses an empty or too large file, or one of another kind", () => {
    const code = (bytes: Uint8Array) => {
      try {
        pickedLogoOf(bytes);
        return null;
      } catch (error) {
        return error instanceof PickImageError ? error.code : String(error);
      }
    };
    expect(code(new Uint8Array(0))).toBe("unreadable");
    expect(code(new Uint8Array(MAX_LOGO_FILE_BYTES + 1))).toBe("unreadable");
    expect(code(utf8ToBytes("<html/>"))).toBe("unreadable");
  });
});
