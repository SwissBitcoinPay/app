import { base64ToBytes } from "@/lib/base64";

// Node's modules, typed here: the app's TypeScript has no Node types.
const fs = jest.requireActual<{
  readFileSync(path: string, encoding: "utf8"): string;
  writeFileSync(path: string, data: string | Uint8Array): void;
  mkdirSync(path: string, options: { recursive: true }): void;
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
}>("fs");
const path = jest.requireActual<{
  join(...segments: string[]): string;
  dirname(file: string): string;
  resolve(...segments: string[]): string;
}>("path");
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>("os");

type Read = {
  designs: { id: string; ink: "light" | "dark" }[];
  cards: { uid: string; design: number }[];
};

// scripts/card-designs.js: card-designs/ and the designs' images, written into the app's module.
const script = jest.requireActual<{
  IMAGES_DIR: string;
  MAX_DESIGNS: number;
  MAX_IMAGE_BYTES: number;
  MODULE_FILE: string;
  SOURCE_DIR: string;
  readCardDesigns(sourceDir?: string, imagesDir?: string): Read;
  cardDesignsModule(read: Read): string;
}>("../../scripts/card-designs.js");

/** The start of a WebP file (RIFF container, WEBP form), then `size` bytes in all. */
function webp(size = 64): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([..."RIFF"].map((char) => char.charCodeAt(0)));
  bytes.set(
    [..."WEBPVP8 "].map((char) => char.charCodeAt(0)),
    8
  );
  return bytes;
}

describe("the card designs' sources", () => {
  it("are in the app as written: run `npm run card-designs` after changing them", () => {
    expect(fs.readFileSync(script.MODULE_FILE, "utf8")).toBe(
      script.cardDesignsModule(script.readCardDesigns())
    );
  });

  it("name each image from where the module is", () => {
    const module = script.cardDesignsModule({
      designs: [{ id: "matterhorn", ink: "light" }],
      cards: []
    });
    const required = /require\("([^"]+)"\)/.exec(module)![1];
    expect(path.resolve(path.dirname(script.MODULE_FILE), required)).toBe(
      path.join(script.IMAGES_DIR, "matterhorn.webp")
    );
  });

  describe("read from a folder", () => {
    let root: string;
    let sources: string;
    let images: string;
    const write = (file: string, data: string | Uint8Array) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
    };
    const designs = (list: unknown) =>
      write(path.join(sources, "designs.json"), JSON.stringify(list));
    const batch = (name: string, text: string) => write(path.join(sources, "batches", name), text);
    const image = (id: string, bytes = webp()) => write(path.join(images, `${id}.webp`), bytes);
    const read = () => script.readCardDesigns(sources, images);
    /** Two designs, their images, the second known by its supplier's names too. */
    const twoDesigns = () => {
      designs([
        { id: "matterhorn", ink: "light" },
        { id: "lake-geneva", ink: "dark", aliases: ["Design 02", "D02"] }
      ]);
      image("matterhorn");
      image("lake-geneva");
    };

    beforeEach(() => {
      root = fs.mkdtempSync(path.join(tmpdir(), "card-designs-"));
      sources = path.join(root, "card-designs");
      images = path.join(root, "images");
      fs.mkdirSync(sources, { recursive: true });
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it("give an empty list without designs nor batches, no folder of images", () => {
      designs([]);
      expect(read()).toEqual({ designs: [], cards: [] });
      const module = script.cardDesignsModule(read());
      expect(module).toContain("export const CARD_DESIGNS: readonly CardDesign[] = [];");
      expect(module).toContain('export const CARD_DESIGN_UIDS = "";');
      fs.mkdirSync(path.join(sources, "batches"), { recursive: true });
      fs.mkdirSync(images, { recursive: true });
      expect(read()).toEqual({ designs: [], cards: [] });
    });

    it("read the supplier's lists as they come: any separator, BOM, CRLF, quotes, UID spellings", () => {
      twoDesigns();
      batch("a.csv", "uid,design\n04a1b2c3d4e5f6,matterhorn\n\n04:A1:B2:C3:D4:E5:F7,MATTERHORN\n");
      batch(
        "b.csv",
        '﻿Serial;"UID";Design\r\n1;"0x04 a1 b2 c3 d4 e5 01";" Design 02 "\r\n;;\r\n' +
          '2;04-a1-b2-c3-d4-e5-02;"d02"\r\n'
      );
      batch("c.csv", 'Design\tuid\tnote\nlake-geneva\t04A1B2C3D4E5F8\t"a, b"\n');
      expect(read()).toEqual({
        designs: [
          { id: "matterhorn", ink: "light" },
          { id: "lake-geneva", ink: "dark" }
        ],
        cards: [
          { uid: "04a1b2c3d4e501", design: 1 },
          { uid: "04a1b2c3d4e502", design: 1 },
          { uid: "04a1b2c3d4e5f6", design: 0 },
          { uid: "04a1b2c3d4e5f7", design: 0 },
          { uid: "04a1b2c3d4e5f8", design: 1 }
        ]
      });
    });

    it("keep a card listed twice with the same design once, in a list or two", () => {
      twoDesigns();
      batch("a.csv", "uid,design\n04a1b2c3d4e5f6,matterhorn\n04A1B2C3D4E5F6,matterhorn\n");
      batch("b.csv", "uid,design\n04:a1:b2:c3:d4:e5:f6,Matterhorn\n");
      expect(read().cards).toEqual([{ uid: "04a1b2c3d4e5f6", design: 0 }]);
    });

    it("are written sorted by UID, 8 bytes each, the same bytes whatever the lines' order", () => {
      twoDesigns();
      batch("a.csv", "uid,design\n04ff000000000a,d02\n0400000000000b,matterhorn\n");
      batch("b.csv", "uid,design\n0480000000000c,lake-geneva\n");
      const module = script.cardDesignsModule(read());
      const table = base64ToBytes(/CARD_DESIGN_UIDS = "([^"]*)"/.exec(module)![1])!;
      expect(Array.from(table)).toEqual([
        ...[0x04, 0, 0, 0, 0, 0, 0x0b, 0],
        ...[0x04, 0x80, 0, 0, 0, 0, 0x0c, 1],
        ...[0x04, 0xff, 0, 0, 0, 0, 0x0a, 1]
      ]);
      expect(module).toContain(
        'id: "lake-geneva",\n    ink: "dark",\n' +
          '    image: require("../../../assets/images/card-designs/lake-geneva.webp")'
      );
      expect(module).toContain("3 cards.");

      fs.rmSync(path.join(sources, "batches"), { recursive: true });
      batch("a.csv", "uid,design\n0480000000000c,lake-geneva\n04ff000000000a,d02\n");
      batch("b.csv", "design,uid\nmatterhorn,0400000000000b\n");
      expect(script.cardDesignsModule(read())).toBe(module);
    });

    describe("are refused, with the file and line", () => {
      beforeEach(twoDesigns);

      it.each([
        ["a UID of 6 bytes", "04a1b2c3d4e5,matterhorn", /a\.csv:3: "04a1b2c3d4e5" is not a UID/],
        ["a UID of 8 bytes", "04a1b2c3d4e5f6a7,matterhorn", /a\.csv:3: .* is not a UID/],
        ["a UID not in hex", "04a1b2c3d4e5g6,matterhorn", /a\.csv:3: .* is not a UID/],
        ["an empty UID", ",matterhorn", /a\.csv:3: "" is not a UID/],
        [
          "a UID in reverse order (not NXP's 04 first)",
          "f6e5d4c3b2a104,matterhorn",
          /a\.csv:3: UID f6e5d4c3b2a104 does not start with 04/
        ],
        ["an unknown design", "04a1b2c3d4e5f7,cervin", /a\.csv:3: unknown design "cervin"/],
        ["an empty design", "04a1b2c3d4e5f7,", /a\.csv:3: unknown design ""/],
        ["a quote left open", '04a1b2c3d4e5f7,"matterhorn', /a\.csv:3: a quote is not closed/],
        ["a line without its design", "04a1b2c3d4e5f7", /a\.csv:3: no "uid" or "design" cell/],
        [
          "a card of two designs",
          "04a1b2c3d4e5f6,lake-geneva",
          /a\.csv:3: UID 04a1b2c3d4e5f6 is "lake-geneva" here, "matterhorn" at .*a\.csv:2/
        ]
      ])("%s", (_name, line, error) => {
        batch("a.csv", `uid,design\n04a1b2c3d4e5f6,matterhorn\n${line}\n`);
        expect(read).toThrow(error);
      });

      it("a card of two designs in two lists", () => {
        batch("a.csv", "uid,design\n04a1b2c3d4e5f6,matterhorn\n");
        batch("b.csv", "uid,design\n\n04a1b2c3d4e5f6,d02\n");
        expect(read).toThrow(/b\.csv:3: UID 04a1b2c3d4e5f6 is "lake-geneva" here, "matterhorn" at/);
      });

      it.each([
        ["without a uid column", "serial,design\n", /a\.csv:1: the header needs/],
        ["without a design column", "\nuid;model\n", /a\.csv:2: the header needs/],
        ["with two uid columns", "uid,uid,design\n", /a\.csv:1: the header needs/]
      ])("a header %s", (_name, text, error) => {
        batch("a.csv", text);
        expect(read).toThrow(error);
      });

      it("a list without a header, not UTF-8, or not a .csv", () => {
        batch("a.csv", "\n\n");
        expect(read).toThrow(/a\.csv: no header/);
        write(
          path.join(sources, "batches", "a.csv"),
          Uint8Array.of(...[..."uid,design\n04a1b2c3d4e5f6,"].map((c) => c.charCodeAt(0)), 0xe9)
        );
        expect(read).toThrow(/a\.csv: not UTF-8 text/);
        fs.rmSync(path.join(sources, "batches", "a.csv"));
        batch("cards.xlsx", "");
        expect(read).toThrow(/cards\.xlsx: not a list \(\.csv\)/);
      });
    });

    describe("are refused for their designs and images", () => {
      it("an image missing, or of no design", () => {
        twoDesigns();
        fs.rmSync(path.join(images, "lake-geneva.webp"));
        expect(read).toThrow(/lake-geneva\.webp: missing, the image of "lake-geneva"/);
        image("lake-geneva");
        image("cervin");
        expect(read).toThrow(/cervin\.webp: no design of designs\.json has this image/);
        fs.rmSync(path.join(images, "cervin.webp"));
        write(path.join(images, "matterhorn.png"), "");
        expect(read).toThrow(/matterhorn\.png: no design/);
      });

      it("an image over 150 KiB, or not WebP", () => {
        twoDesigns();
        image("matterhorn", webp(script.MAX_IMAGE_BYTES));
        expect(read().designs).toHaveLength(2);
        image("matterhorn", webp(script.MAX_IMAGE_BYTES + 1));
        expect(read).toThrow(/matterhorn\.webp: 153601 bytes, 153600 at most/);
        image("matterhorn", Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a));
        expect(read).toThrow(/matterhorn\.webp: not a WebP image/);
      });

      it("more than 255 designs", () => {
        const many = Array.from({ length: script.MAX_DESIGNS + 1 }, (_, index) => ({
          id: `design-${index}`,
          ink: "light"
        }));
        for (const { id } of many) image(id);
        designs(many);
        expect(read).toThrow(/designs\.json: 256 designs, 255 at most/);
        designs(many.slice(1));
        fs.rmSync(path.join(images, "design-0.webp"));
        expect(read().designs).toHaveLength(255);
      });

      it.each([
        ["not JSON", "[{", /designs\.json: not readable JSON/],
        ["not an array", { id: "matterhorn", ink: "light" }, /designs\.json: not an array/],
        ["an id out of shape", [{ id: "Matterhorn", ink: "light" }], /design 1: its id is/],
        [
          "an id given twice",
          [
            { id: "a", ink: "light" },
            { id: "a", ink: "dark" }
          ],
          /design 2: id "a" given twice/
        ],
        ["an ink of neither kind", [{ id: "a", ink: "white" }], /design 1 \("a"\): its ink is/],
        [
          "an unknown field",
          [{ id: "a", ink: "light", name: "A" }],
          /design 1: unknown field name/
        ],
        [
          "an empty alias",
          [{ id: "a", ink: "light", aliases: [" "] }],
          /design 1 \("a"\): an alias is empty/
        ],
        [
          "an alias of two designs",
          [
            { id: "a", ink: "light", aliases: ["Design 01"] },
            { id: "b", ink: "light", aliases: ["design 01"] }
          ],
          /designs\.json: "design 01" names both "a" and "b"/
        ],
        [
          "an alias that is another design's id",
          [
            { id: "a", ink: "light" },
            { id: "b", ink: "light", aliases: ["A"] }
          ],
          /designs\.json: "A" names both "a" and "b"/
        ]
      ])("%s", (_name, list, error) => {
        if (typeof list === "string") write(path.join(sources, "designs.json"), list);
        else designs(list);
        expect(read).toThrow(error);
      });
    });
  });
});
