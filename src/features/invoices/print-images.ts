/*
 * The images of a document printed from a frame on the web (pdf.web.ts: an invoice's logo, a data
 * URI): the frame's `load` waits for their bytes, not for their decoding, and a page printed
 * before an image is decoded can leave it out. Apart from pdf.web.ts, which takes it, so that a
 * test reaches it without a browser.
 */

/** The longest wait for a document's images before it is printed. */
export const IMAGES_WAIT_MS = 5_000;

/** What is read of an image: HTMLImageElement's. */
type PrintedImage = Pick<HTMLImageElement, "complete" | "addEventListener"> & {
  decode?: () => Promise<void>;
};

/**
 * Resolves once each of `images` is decoded, or failed to be, or after IMAGES_WAIT_MS: printed in
 * any case, at the latest then, rather than not at all.
 */
export function imagesLoaded({ images }: { images: ArrayLike<PrintedImage> }): Promise<void> {
  const all = Array.from(images);
  if (all.length === 0) return Promise.resolve();
  const decoded = (image: PrintedImage): Promise<void> => {
    if (typeof image.decode === "function") return image.decode().catch(() => undefined);
    if (image.complete) return Promise.resolve();
    return new Promise((resolve) => {
      image.addEventListener("load", () => resolve(), { once: true });
      image.addEventListener("error", () => resolve(), { once: true });
    });
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    Promise.all(all.map(decoded)).then(() => undefined),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, IMAGES_WAIT_MS);
    })
  ]).finally(() => clearTimeout(timer));
}
