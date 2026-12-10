import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

import { DEFAULT_RELAYS } from "@/config/relays";
import { loadImage, loadImageView, resetImages } from "@/features/media/images";
import { bytesToBase64Url } from "@/lib/base64";
import {
  MAX_IMAGE_BYTES,
  PNG_MIME,
  copyImageTo,
  createImage,
  encodeImageView,
  fetchImage,
  fetchImageView,
  imageMimeOf,
  imageViewOf,
  parseImageView,
  publishImage,
  type ImageRef
} from "@/lib/media/image";
import { signEvent } from "@/lib/nostr/event";
import { RECORD_KIND } from "@/lib/nostr/record";

import { majorityOf } from "../../jest/relay-lists";
import type * as RelaysFake from "../../jest/nostr-relays";

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

const NOW = 1790000000;

/** Bytes standing for a JPEG: the layer stores them as they are. */
function bytes(length: number, fill = 7): Uint8Array {
  return new Uint8Array(length).fill(fill);
}

beforeEach(() => {
  relays.resetRelays();
  resetImages();
});

describe("images on Nostr", () => {
  it("are read back by whoever holds the reference, the bytes of its hash only", async () => {
    const image = bytes(1000);
    const { ref, event } = createImage(image, NOW);
    expect(ref.hash).toBe(bytesToHex(sha256(image)));
    // Once a majority took it, the others in the background.
    await expect(publishImage(event, ref)).resolves.toEqual(majorityOf(DEFAULT_RELAYS));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const found = await fetchImage(ref);
    expect(found).toMatchObject({ status: "found", holders: [...DEFAULT_RELAYS] });
    expect(found.status === "found" && found.bytes).toEqual(image);
    // The event names nothing: an opaque address, a key of this image only, no readable content.
    expect(JSON.stringify(event)).not.toContain(ref.key);
    expect(event.kind).toBe(RECORD_KIND);
  });

  it("refuse other bytes at the image's address, even signed by its author", async () => {
    const { ref, event } = createImage(bytes(1000), NOW);
    // Anyone holding a reference can sign as its author: the bytes must still have its hash.
    const other = createImage(bytes(1000, 9), NOW);
    const forged: ImageRef = { key: ref.key, hash: other.ref.hash };
    await publishImage(event, ref);
    await expect(fetchImage(forged)).resolves.toEqual({ status: "notFound" });
  });

  it("tell an image no relay holds from relays out of reach", async () => {
    const { ref } = createImage(bytes(10), NOW);
    await expect(fetchImage(ref)).resolves.toEqual({ status: "notFound" });
    for (const relay of DEFAULT_RELAYS) relays.unreachable.add(relay);
    await expect(fetchImage(ref)).resolves.toEqual({ status: "unreachable" });
  });

  it("stay within the 64 KB of an event at their largest", () => {
    const { event } = createImage(bytes(MAX_IMAGE_BYTES, 255), NOW);
    expect(new TextEncoder().encode(JSON.stringify(event)).length).toBeLessThan(60_000);
    expect(() => createImage(bytes(MAX_IMAGE_BYTES + 1), NOW)).toThrow();
    expect(() => createImage(bytes(0), NOW)).toThrow();
  });

  it("are copied to new relays from the ones they were on", async () => {
    const { ref, event } = createImage(bytes(500), NOW);
    const before = DEFAULT_RELAYS.slice(0, 2);
    const after = ["wss://relay.bakery.example"];
    await publishImage(event, ref, before);
    await expect(fetchImage(ref, after)).resolves.toEqual({ status: "notFound" });
    await expect(copyImageTo(ref, after, before)).resolves.toBe(true);
    const found = await fetchImage(ref, after);
    expect(found.status).toBe("found");
    // Nothing to copy: false, never a rejection.
    await expect(copyImageTo(createImage(bytes(5), NOW).ref, after, before)).resolves.toBe(false);
  });

  it("are downloaded once for a copy, from the first relay that holds them", async () => {
    const { ref, event } = createImage(bytes(500), NOW);
    const before = DEFAULT_RELAYS.slice(0, 3);
    const after = ["wss://relay.bakery.example", "wss://relay.cafe.example"];
    await publishImage(event, ref, before);
    relays.calls.length = 0;
    await expect(copyImageTo(ref, after, before)).resolves.toBe(true);
    const queried = relays.calls.filter(({ operation }) => operation === "query");
    // The new relays answer without it, the first old one gives it: the others are never asked.
    expect(queried.map(({ relay }) => relay)).toEqual([...after, before[0]]);
    const published = relays.calls.filter(({ operation }) => operation === "publish");
    expect(published.map(({ relay }) => relay).sort()).toEqual([...after].sort());
    for (const relay of after) {
      await expect(fetchImage(ref, [relay])).resolves.toMatchObject({ status: "found" });
    }
  });

  it("ask last, for the next copies, a relay that did not answer", async () => {
    const [dead, alive] = DEFAULT_RELAYS;
    const after = ["wss://relay.bakery.example"];
    const first = createImage(bytes(50), NOW);
    const second = createImage(bytes(60), NOW);
    await publishImage(first.event, first.ref, [alive]);
    await publishImage(second.event, second.ref, [alive]);
    relays.unreachable.add(dead);
    await expect(copyImageTo(first.ref, after, [dead, alive])).resolves.toBe(true);
    relays.calls.length = 0;
    await expect(copyImageTo(second.ref, after, [dead, alive])).resolves.toBe(true);
    expect(
      relays.calls.filter(({ operation }) => operation === "query").map(({ relay }) => relay)
    ).toEqual([...after, alive]);
    // Once it answers again (asked last, for an image no relay holds), it takes its place back.
    relays.unreachable.delete(dead);
    const missing = createImage(bytes(70), NOW).ref;
    await expect(copyImageTo(missing, after, [dead, alive])).resolves.toBe(false);
    relays.calls.length = 0;
    await expect(copyImageTo(missing, after, [dead, alive])).resolves.toBe(false);
    expect(
      relays.calls.filter(({ operation }) => operation === "query").map(({ relay }) => relay)
    ).toEqual([...after, dead, alive]);
  });

  it("ignore an event of another kind at the image's address", async () => {
    const { ref, event } = createImage(bytes(100), NOW);
    const other = signEvent({ ...event, kind: 1, content: "x" }, new Uint8Array(32).fill(3));
    relays.stored.set(DEFAULT_RELAYS[0], [other]);
    await expect(fetchImage(ref, [DEFAULT_RELAYS[0]])).resolves.toEqual({ status: "notFound" });
  });

  it("are read once per launch, then from memory, as data URIs", async () => {
    const { ref, event } = createImage(bytes(30), NOW);
    await publishImage(event, ref);
    const uri = await loadImage(ref);
    expect(uri).toMatch(/^data:image\/jpeg;base64,/);
    relays.resetRelays();
    await expect(loadImage(ref)).resolves.toBe(uri);
  });
});

/** A PNG's first bytes (its signature and its IHDR chunk's header, `width` × `height`), then `fill`. */
function png(width: number, height: number, fill = 7): Uint8Array {
  const image = new Uint8Array(600).fill(fill);
  image.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82], 0);
  new DataView(image.buffer).setUint32(16, width);
  new DataView(image.buffer).setUint32(20, height);
  return image;
}

describe("full logos (PNG) and their views", () => {
  it("keep a PNG's format, and refuse other bytes announced as one", async () => {
    const logo = png(720, 180);
    expect(imageMimeOf(logo)).toBe(PNG_MIME);
    expect(imageMimeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe("image/jpeg");
    expect(imageMimeOf(bytes(20))).toBeNull();
    expect(() => createImage(bytes(600), NOW, PNG_MIME)).toThrow("Not a PNG");
    const { ref, event } = createImage(logo, NOW, PNG_MIME);
    await publishImage(event, ref);
    const found = await fetchImage(ref);
    expect(found.status === "found" && found.bytes).toEqual(logo);
    // Read as a data URI of its own format, with its size in pixels.
    await expect(loadImage(ref)).resolves.toMatch(/^data:image\/png;base64,iVBORw0KGgo/);
    await expect(loadImageView(imageViewOf(ref), DEFAULT_RELAYS, "anonymous")).resolves.toEqual({
      uri: expect.stringMatching(/^data:image\/png;base64,/),
      width: 720,
      height: 180
    });
  });

  it("are read from their view, without any key of their author's, the bytes of its hash only", async () => {
    const { ref, event } = createImage(png(600, 200), NOW, PNG_MIME);
    await publishImage(event, ref);
    const view = imageViewOf(ref);
    // Nothing of the reference's key, which signs as the image's author.
    expect(JSON.stringify(view)).not.toContain(ref.key);
    expect(encodeImageView(view)).not.toContain(bytesToBase64Url(hexToBytes(ref.key)));
    relays.calls.length = 0;
    const found = await fetchImageView(view, DEFAULT_RELAYS, { channel: "anonymous" });
    expect(found).toMatchObject({ status: "found" });
    // Over the connection named, never the account's: a payer's page has no account.
    expect(relays.calls.map((call) => call.channel)).toEqual(DEFAULT_RELAYS.map(() => "anonymous"));
    // Other bytes at its address, or another hash, are not its image.
    const other = createImage(png(600, 200, 9), NOW, PNG_MIME);
    await expect(
      fetchImageView({ ...view, hash: other.ref.hash }, DEFAULT_RELAYS, { channel: "anonymous" })
    ).resolves.toEqual({ status: "notFound" });
  });

  it("tell a view no relay holds from relays out of reach", async () => {
    const view = imageViewOf(createImage(png(10, 10), NOW, PNG_MIME).ref);
    await expect(fetchImageView(view, DEFAULT_RELAYS, { channel: "account" })).resolves.toEqual({
      status: "notFound"
    });
    for (const relay of DEFAULT_RELAYS) relays.unreachable.add(relay);
    await expect(fetchImageView(view, DEFAULT_RELAYS, { channel: "account" })).resolves.toEqual({
      status: "unreachable"
    });
    await expect(loadImageView(view, DEFAULT_RELAYS, "account")).resolves.toBeNull();
  });

  it("encode a view as one text, which a test vector freezes", () => {
    const view = imageViewOf({ key: "11".repeat(32), hash: "22".repeat(32) });
    expect(view).toEqual({
      author: "45937a8256789600ff5e0ec3d4a4c882a163aecdef4a2ed5afb3f1fc2ed489b7",
      address: "7baf3f84237cae36694db1772ff31ed587874f022d2d2119ad74b9d63cc694da",
      key: "0e1345e49f7361a17bcc98a43ca0fd4d8dd52f1c201b0bfc564f31e2ed748fec",
      hash: "22".repeat(32)
    });
    const text = encodeImageView(view);
    expect(text).toBe(
      "RZN6glZ4lgD_Xg7D1KTIgqFjrs3vSi7Vr7Px_C7Uibc.e68_hCN8rjZpTbF3L_Me1YeHTwItLSEZrXS51jzGlNo." +
        "DhNF5J9zYaF7zJikPKD9TY3VLxwgGwv8Vk8x4u10j-w.IiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiI"
    );
    expect(text).toHaveLength(175);
    expect(parseImageView(text)).toEqual(view);
  });

  it("refuse a view's text not in its form", () => {
    const text = encodeImageView(imageViewOf({ key: "11".repeat(32), hash: "22".repeat(32) }));
    const parts = text.split(".");
    const part = (bytesCount: number, fill: number) =>
      bytesToBase64Url(new Uint8Array(bytesCount).fill(fill));
    for (const value of [
      undefined,
      null,
      42,
      "",
      parts.slice(0, 3).join("."),
      [...parts, parts[0]].join("."),
      // 31 bytes, or 33.
      [part(31, 1), ...parts.slice(1)].join("."),
      [parts[0], parts[1], parts[2], part(33, 1)].join("."),
      // Padded, or of the standard alphabet.
      `${parts.slice(0, 3).join(".")}.${parts[3]}=`,
      text.replace(/_/g, "/").replace(/-/g, "+"),
      // An author off the curve (x = 0 has no point on secp256k1).
      [part(32, 0), ...parts.slice(1)].join("."),
      text.toUpperCase()
    ]) {
      expect(parseImageView(value)).toBeNull();
    }
  });
});
