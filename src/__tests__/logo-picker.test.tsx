import { act, render } from "@testing-library/react-native";
import { useEffect } from "react";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import type {
  ShouldStartLoadRequest,
  WebViewMessageEvent
} from "react-native-webview/lib/WebViewTypes";

import { pngSize } from "@/features/media/logo-image";
import { useLogoPicker } from "@/features/media/logo-picker";
import { PickImageError } from "@/features/media/pick-image";
import { SVG_RASTER_TIMEOUT_MS } from "@/features/media/svg-raster";
import { bytesToBase64 } from "@/lib/base64";
import { readLog } from "@/lib/log/log";
import { MAX_IMAGE_BYTES } from "@/lib/media/image";

import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as ManipulatorFake from "../../jest/image-manipulator";
import type * as WebViewFake from "../../jest/react-native-webview";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories are synchronous
jest.mock("expo-image-manipulator", () => require("../../jest/image-manipulator"));

/** The photo library (expo-image-picker), faked: what it gives next. */
const mockLibrary = jest.fn();
jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: (options: unknown) => mockLibrary(options),
  launchCameraAsync: () => Promise.reject(new Error("No camera here")),
  requestCameraPermissionsAsync: () => Promise.resolve({ granted: false })
}));

const { binaries, filePicker, resetFileSystem } =
  jest.requireMock<typeof FileSystemFake>("expo-file-system");
const { imageFake, resetImageFake } = jest.requireActual<typeof ManipulatorFake>(
  "../../jest/image-manipulator"
);
const { shownWebView, webViewShown } = jest.requireMock<typeof WebViewFake>("react-native-webview");

/** The first bytes of a PNG of `width` × `height` px (signature, header), then zeros. */
function pngOf(width: number, height: number, length = 64): Uint8Array {
  const bytes = new Uint8Array(Math.max(length, 33));
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 100"><rect/></svg>';
const PICKED_FILE = "file:///data/user/0/ch.swissbitcoinpay.checkout.staging/cache/picked/logo";

/** The screen's picker, as it last rendered. */
const shown: { picker: ReturnType<typeof useLogoPicker> | null } = { picker: null };

/** A screen that picks a logo: it renders the picker's host. */
function Screen() {
  const picker = useLogoPicker();
  useEffect(() => {
    shown.picker = picker;
  });
  return <>{picker.host}</>;
}

function picker(): ReturnType<typeof useLogoPicker> {
  if (!shown.picker) throw new Error("No screen rendered");
  return shown.picker;
}

/** A file the system's picker gives next, of `bytes`. */
function nextFile(bytes: Uint8Array) {
  binaries.set(PICKED_FILE, bytes);
  filePicker.next = PICKED_FILE;
}

/** What `pick(source)` settles with: its bytes, null, or its PickImageError's code. */
function settle(promise: Promise<Uint8Array | null>) {
  return promise.then(
    (bytes) => ({ bytes }),
    (error: unknown) => ({ code: error instanceof PickImageError ? error.code : String(error) })
  );
}

type Settled = { bytes: Uint8Array | null } | { code: string };

/**
 * Starts a pick and lets its picker answer (the WebView of an SVG mounts then): `done` settles
 * with what it gave.
 */
async function start(source: "library" | "files"): Promise<{ done: Promise<Settled> }> {
  let done!: Promise<Settled>;
  await act(async () => {
    done = settle(picker().pick(source));
  });
  return { done };
}

/** A pick to its end. */
async function pickFrom(source: "library" | "files"): Promise<Settled> {
  return (await start(source)).done;
}

async function message(data: string) {
  await act(async () => {
    shownWebView().onMessage?.({ nativeEvent: { data } } as WebViewMessageEvent);
  });
}

function request(url: string): ShouldStartLoadRequest {
  return {
    url,
    isTopFrame: true,
    navigationType: "other",
    title: "",
    loading: true,
    canGoBack: false,
    canGoForward: false,
    lockIdentifier: 0
  };
}

beforeEach(async () => {
  shown.picker = null;
  resetFileSystem();
  resetImageFake();
  mockLibrary.mockReset().mockResolvedValue({ canceled: true, assets: null });
  await render(<Screen />);
});

describe("the apps' logo picker", () => {
  it("offers the photo library and the files", () => {
    expect(picker().sources).toEqual(["library", "files"]);
    expect(picker().host).toBeNull();
  });

  it("takes a photo from the library uncropped, made a PNG of its shape", async () => {
    binaries.set("file:///photo.jpg", new Uint8Array([0xff, 0xd8, 0xff]));
    mockLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///photo.jpg", width: 1012, height: 638 }]
    });
    const result = await pickFrom("library");
    expect(mockLibrary).toHaveBeenCalledWith(
      expect.objectContaining({ allowsEditing: false, mediaTypes: ["images"] })
    );
    expect("bytes" in result && result.bytes && pngSize(result.bytes)).toEqual({
      width: 381,
      height: 240
    });
    expect(imageFake.rendered[0]?.source).toBe("file:///photo.jpg");
    expect(imageFake.saved.map(({ format }) => format)).toEqual(["png"]);
  });

  it("asks the system's picker for PNG, JPEG and SVG files, and reads what the file holds", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    nextFile(jpeg);
    const result = await pickFrom("files");
    expect(filePicker.calls).toEqual([{ mimeTypes: ["image/png", "image/jpeg", "image/svg+xml"] }]);
    expect("bytes" in result && result.bytes && pngSize(result.bytes)).toEqual({
      width: 381,
      height: 240
    });
    // Decoded from its bytes, as the JPEG they are.
    expect(imageFake.rendered[0]?.source).toBe(`data:image/jpeg;base64,${bytesToBase64(jpeg)}`);
  });

  it("gives nothing when a picker closes without a file", async () => {
    expect(await pickFrom("files")).toEqual({ bytes: null });
    expect(await pickFrom("library")).toEqual({ bytes: null });
  });

  it("refuses a file that is no logo, whatever its type said, or too large to read", async () => {
    nextFile(utf8ToBytes("<html><body>not a logo</body></html>"));
    expect(await pickFrom("files")).toEqual({ code: "unreadable" });
    nextFile(new Uint8Array(10_000_001));
    expect(await pickFrom("files")).toEqual({ code: "unreadable" });
    imageFake.unreadable = true;
    nextFile(pngOf(10, 10));
    expect(await pickFrom("files")).toEqual({ code: "unreadable" });
  });

  describe("an SVG file", () => {
    it("is drawn in a hidden WebView that loads nothing but its own page", async () => {
      nextFile(utf8ToBytes(SVG));
      const { done } = await start("files");
      expect(webViewShown()).toBe(true);
      const view = shownWebView();
      expect(view.originWhitelist).toEqual(["*"]);
      expect(view.onShouldStartLoadWithRequest?.(request("about:blank"))).toBe(true);
      expect(view.onShouldStartLoadWithRequest?.(request("https://example.com/x.png"))).toBe(false);
      expect(view.onShouldStartLoadWithRequest?.(request("file:///etc/hosts"))).toBe(false);
      expect(view.allowFileAccess).toBe(false);
      expect(view.cacheEnabled).toBe(false);
      expect(view.incognito).toBe(true);
      expect(view.thirdPartyCookiesEnabled).toBe(false);
      const html = (view.source as { html: string }).html;
      expect(html).toContain("default-src 'none'");
      expect(html).toContain(JSON.stringify(SVG).replace(/</g, "\\u003c"));
      // Its PNG back: the bytes picked, and the view gone.
      const png = pngOf(720, 180, 1000);
      await message(JSON.stringify({ ok: true, png: bytesToBase64(png) }));
      expect(await done).toEqual({ bytes: png });
      expect(webViewShown()).toBe(false);
    });

    it("is refused when the page fails, answers wrong, or fails to load", async () => {
      nextFile(utf8ToBytes(SVG));
      let running = (await start("files")).done;
      await message('{"ok":false,"reason":"canvas"}');
      expect(await running).toEqual({ code: "unreadable" });
      expect(webViewShown()).toBe(false);

      nextFile(utf8ToBytes(SVG));
      running = (await start("files")).done;
      // A PNG of a size the plan has not, or over one record.
      await message(JSON.stringify({ ok: true, png: bytesToBase64(pngOf(700, 180)) }));
      expect(await running).toEqual({ code: "unreadable" });

      nextFile(utf8ToBytes(SVG));
      running = (await start("files")).done;
      await message(
        JSON.stringify({ ok: true, png: bytesToBase64(pngOf(720, 180, MAX_IMAGE_BYTES + 1)) })
      );
      expect(await running).toEqual({ code: "unreadable" });

      nextFile(utf8ToBytes(SVG));
      running = (await start("files")).done;
      await act(async () => {
        shownWebView().onRenderProcessGone?.({ nativeEvent: { didCrash: true } } as never);
      });
      expect(await running).toEqual({ code: "unreadable" });
      expect(readLog().entries.map((entry) => entry.event)).toContain("Drawing an SVG logo failed");
    });

    it("is refused when the page stays silent", async () => {
      jest.useFakeTimers();
      try {
        nextFile(utf8ToBytes(SVG));
        const { done: running } = await start("files");
        expect(webViewShown()).toBe(true);
        await act(async () => {
          jest.advanceTimersByTime(SVG_RASTER_TIMEOUT_MS - 1);
        });
        expect(webViewShown()).toBe(true);
        await act(async () => {
          jest.advanceTimersByTime(1);
        });
        expect(await running).toEqual({ code: "unreadable" });
        expect(webViewShown()).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    });

    it("is refused without a size, and never drawn", async () => {
      nextFile(utf8ToBytes('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>'));
      expect(await pickFrom("files")).toEqual({ code: "unreadable" });
      expect(webViewShown()).toBe(false);
    });

    it("is cancelled by another one picked meanwhile", async () => {
      nextFile(utf8ToBytes(SVG));
      const { done: first } = await start("files");
      nextFile(utf8ToBytes(SVG.replace("400", "200")));
      const { done: second } = await start("files");
      expect(await first).toEqual({ code: "unreadable" });
      const png = pngOf(480, 240, 100);
      await message(JSON.stringify({ ok: true, png: bytesToBase64(png) }));
      expect(await second).toEqual({ bytes: png });
    });
  });
});
