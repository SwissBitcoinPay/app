/**
 * @jest-environment ./jest/jsdom-environment.js
 */
import { pngSize } from "@/features/media/logo-image";
import {
  RASTER_CSP,
  rasterPage,
  rasterPng,
  readRasterMessage,
  svgPlan,
  type SvgPlan
} from "@/features/media/svg-raster";
import { bytesToBase64 } from "@/lib/base64";
import { MAX_IMAGE_BYTES } from "@/lib/media/image";

/** The first bytes of a PNG of `width` × `height` px (signature, header), then zeros up to `length`. */
function pngOf(width: number, height: number, length = 64): Uint8Array {
  const bytes = new Uint8Array(Math.max(length, 33));
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

const NS = 'xmlns="http://www.w3.org/2000/svg"';

function plan(text: string): SvgPlan {
  const made = svgPlan(text);
  if (!made) throw new Error("No plan");
  return made;
}

describe("svgPlan", () => {
  it("sizes an SVG by its viewBox, its own kept, sharp at every box", () => {
    const made = plan(`<svg ${NS} viewBox="0 0 400 100"><rect/></svg>`);
    expect(made.viewBox).toBeNull();
    expect(made.sizes).toEqual([
      { width: 720, height: 180 },
      { width: 600, height: 150 },
      { width: 480, height: 120 },
      { width: 360, height: 90 },
      { width: 240, height: 60 }
    ]);
    // Enlarged: an SVG is sharp at any size; commas between its numbers.
    expect(plan(`<svg ${NS} viewBox="-5,-5,10,10"/>`).sizes[0]).toEqual({
      width: 240,
      height: 240
    });
  });

  it("sizes one without a viewBox by its width and height in pixels, given a viewBox of them", () => {
    const made = plan(`<svg ${NS} width="30px" height="90"/>`);
    expect(made.viewBox).toBe("0 0 30 90");
    expect(made.sizes[0]).toEqual({ width: 80, height: 240 });
    // An invalid viewBox is replaced as a missing one.
    expect(plan(`<svg ${NS} viewBox="0 0 0 0" width="10" height="10"/>`).viewBox).toBe("0 0 10 10");
  });

  it("refuses one without a size, sized otherwise than in pixels, or of another root", () => {
    expect(svgPlan(`<svg ${NS}><rect/></svg>`)).toBeNull();
    expect(svgPlan(`<svg ${NS} width="100%" height="100%"/>`)).toBeNull();
    expect(svgPlan(`<svg ${NS} width="10em" height="2em"/>`)).toBeNull();
    expect(svgPlan(`<svg ${NS} width="10"/>`)).toBeNull();
    expect(svgPlan(`<svg ${NS} viewBox="0 0 10"/>`)).toBeNull();
    expect(svgPlan(`<html><svg ${NS} viewBox="0 0 1 1"/></html>`)).toBeNull();
    expect(svgPlan("not xml")).toBeNull();
  });

  it("refuses an SVG over 1 MB", () => {
    expect(svgPlan(`<svg ${NS} viewBox="0 0 1 1">${" ".repeat(1_000_000)}</svg>`)).toBeNull();
  });
});

describe("the PNG drawn", () => {
  const made = plan(`<svg ${NS} viewBox="0 0 400 100"/>`);

  it("is taken when it is a PNG of a size of the plan, of one record at most", () => {
    const png = pngOf(480, 120);
    expect(rasterPng(bytesToBase64(png), made)).toEqual(png);
    expect(readRasterMessage(JSON.stringify({ ok: true, png: bytesToBase64(png) }), made)).toEqual({
      png
    });
  });

  it("is refused at another size, too heavy, or not a PNG", () => {
    expect(rasterPng(bytesToBase64(pngOf(481, 120)), made)).toBeNull();
    expect(rasterPng(bytesToBase64(pngOf(720, 180, MAX_IMAGE_BYTES + 1)), made)).toBeNull();
    expect(rasterPng(bytesToBase64(new Uint8Array([0xff, 0xd8, 0xff])), made)).toBeNull();
    expect(rasterPng("not base64!", made)).toBeNull();
    expect(rasterPng(42, made)).toBeNull();
  });

  it("is a failure when the page says so, in its own words only", () => {
    expect(readRasterMessage('{"ok":false,"reason":"canvas"}', made)).toEqual({
      failure: "canvas"
    });
    expect(readRasterMessage('{"ok":false,"reason":"<svg onload=x>"}', made)).toEqual({
      failure: "page"
    });
    expect(readRasterMessage("{", made)).toEqual({ failure: "message" });
    expect(readRasterMessage(null, made)).toEqual({ failure: "message" });
    expect(readRasterMessage('{"ok":true,"png":"AAAA"}', made)).toEqual({ failure: "png" });
  });
});

describe("the apps' page", () => {
  it("allows no request, and holds the SVG in its script without ending it early", () => {
    const html = rasterPage(
      plan(`<svg ${NS} viewBox="0 0 2 1"><text>&lt;/script&gt;</text><!--</script> --></svg>`)
    );
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${RASTER_CSP}">`);
    expect(RASTER_CSP).toBe("default-src 'none'; img-src data: blob:; script-src 'unsafe-inline'");
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html).not.toContain(" ");
  });

  /**
   * The page's script, run in jsdom (its DOMParser and XMLSerializer), with a canvas whose PNG of
   * `width` × `height` px weighs `weight(width, height)` bytes, and images that load (or not, when
   * `loads` is false). Resolves with what it posted, and the SVGs it drew.
   */
  async function runPage(
    made: SvgPlan,
    {
      weight = () => 100,
      loads = true
    }: { weight?: (w: number, h: number) => number; loads?: boolean } = {}
  ): Promise<{ posted: unknown; drawn: string[] }> {
    const { JSDOM } = globalThis as unknown as typeof import("jsdom");
    const dom = new JSDOM("<!doctype html><body></body>", { runScripts: "outside-only" });
    const window = dom.window as unknown as Record<string, unknown> & {
      eval: (code: string) => void;
      HTMLCanvasElement: { prototype: Record<string, unknown> };
      URL: Record<string, unknown>;
    };
    const drawn: string[] = [];
    const blobs = new Map<string, string>();
    window.URL.createObjectURL = (blob: { text?: string }) => {
      const url = `blob:page/${blobs.size}`;
      blobs.set(url, blob.text ?? "");
      return url;
    };
    window.URL.revokeObjectURL = () => undefined;
    window.Blob = class {
      text: string;
      constructor(parts: string[]) {
        this.text = parts.join("");
      }
    };
    window.Image = class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(url: string) {
        drawn.push(blobs.get(url) ?? "");
        setTimeout(() => (loads ? this.onload?.() : this.onerror?.()), 0);
      }
    };
    window.HTMLCanvasElement.prototype.getContext = () => ({ drawImage: () => undefined });
    window.HTMLCanvasElement.prototype.toDataURL = function (this: {
      width: number;
      height: number;
    }) {
      return `data:image/png;base64,${bytesToBase64(pngOf(this.width, this.height, weight(this.width, this.height)))}`;
    };
    const posted = new Promise<unknown>((resolve) => {
      window.ReactNativeWebView = { postMessage: (data: string) => resolve(JSON.parse(data)) };
    });
    const html = rasterPage(made);
    const script = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
    window.eval(script);
    const answer = await posted;
    dom.window.close();
    return { posted: answer, drawn };
  }

  it("draws the SVG at the first size, its root given that size, and posts its PNG", async () => {
    const made = plan(`<svg ${NS} viewBox="0 0 400 100"><rect width="400" height="100"/></svg>`);
    const { posted, drawn } = await runPage(made);
    const answer = readRasterMessage(JSON.stringify(posted), made);
    expect("png" in answer && pngSize(answer.png)).toEqual({ width: 720, height: 180 });
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toContain('width="720"');
    expect(drawn[0]).toContain('height="180"');
    expect(drawn[0]).toContain('viewBox="0 0 400 100"');
  });

  it("gives a root sized in pixels a viewBox, and tries smaller sizes until the PNG fits", async () => {
    const made = plan(`<svg ${NS} width="40" height="10"><rect width="40" height="10"/></svg>`);
    const { posted, drawn } = await runPage(made, {
      weight: (width) => (width > 480 ? MAX_IMAGE_BYTES + 1 : 1000)
    });
    const answer = readRasterMessage(JSON.stringify(posted), made);
    expect("png" in answer && pngSize(answer.png)).toEqual({ width: 480, height: 120 });
    expect(drawn).toHaveLength(3);
    expect(drawn[2]).toContain('viewBox="0 0 40 10"');
  });

  it("fails when no size fits, the image does not load, or the parser finds no SVG", async () => {
    const made = plan(`<svg ${NS} viewBox="0 0 1 1"/>`);
    expect(await runPage(made, { weight: () => MAX_IMAGE_BYTES + 1 })).toMatchObject({
      posted: { ok: false, reason: "size" }
    });
    expect(await runPage(made, { loads: false })).toMatchObject({
      posted: { ok: false, reason: "load" }
    });
    // Read as an SVG's root here, not by the browser's parser: not well formed.
    const broken = plan(`<svg ${NS} viewBox="0 0 1 1"><g></svg>`);
    expect(await runPage(broken)).toMatchObject({ posted: { ok: false, reason: "root" } });
    // Without the SVG namespace, the parser's root is no SVG element.
    const foreign = plan('<svg viewBox="0 0 1 1"/>');
    expect(await runPage(foreign)).toMatchObject({ posted: { ok: false, reason: "root" } });
  });
});
