// The printed designs of the cards sattle.me sells, found by the app offline from a card's UID
// (src/features/card/card-design.ts), written into src/features/card/card-designs.generated.ts,
// which the app bundles. The sources:
//   card-designs/designs.json         the designs, in order: a design's index is its place there
//   card-designs/batches/*.csv        the supplier's lists, each card's UID and its design
//   assets/images/card-designs/*.webp each design's image, named by its id
// Edit them, then run `npm run card-designs`. A test fails while the module and the sources differ
// (src/__tests__/card-designs-script.test.ts). Anything the script cannot read for sure stops it,
// with its file and line: no line is ever skipped. How to add a batch: card-designs/README.md.
const fs = require("node:fs");
const path = require("node:path");

const PROJECT_ROOT = path.join(__dirname, "..");

/** The designs and the supplier's lists. */
const SOURCE_DIR = path.join(PROJECT_ROOT, "card-designs");

/** Each design's image, `<id>.webp`. */
const IMAGES_DIR = path.join(PROJECT_ROOT, "assets", "images", "card-designs");

/** The module the app imports. */
const MODULE_FILE = path.join(PROJECT_ROOT, "src", "features", "card", "card-designs.generated.ts");

/** A design's id: its image's name, lowercase words joined by hyphens. */
const DESIGN_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A design's index takes one byte of an entry. */
const MAX_DESIGNS = 255;

/** An image's largest size, in bytes: each one is bundled, on the web too. */
const MAX_IMAGE_BYTES = 150 * 1024;

/** An NTAG 424 DNA's UID: 7 bytes, the first NXP's manufacturer code. */
const UID_BYTES = 7;
const NXP = "04";

/** The separators a list's header is tried with, in this order. */
const SEPARATORS = [",", ";", "\t"];

/** A file as errors name it: from the project's root when in it. */
function shown(file) {
  const relative = path.relative(PROJECT_ROOT, file);
  return relative.startsWith("..") || path.isAbsolute(relative) ? file : relative;
}

/** The names in `dir` (sorted), but hidden files (.DS_Store, .gitkeep); none without the folder. */
function listDir(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith("."))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The designs of `file`, in order. Throws for anything but what README.md describes. */
function readDesigns(file) {
  const where = shown(file);
  let designs;
  try {
    designs = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${where}: not readable JSON (${error.message})`);
  }
  if (!Array.isArray(designs)) throw new Error(`${where}: not an array of designs`);
  if (designs.length > MAX_DESIGNS) {
    throw new Error(`${where}: ${designs.length} designs, ${MAX_DESIGNS} at most`);
  }
  const ids = new Set();
  return designs.map((design, index) => {
    const at = `${where}: design ${index + 1}`;
    if (design === null || typeof design !== "object" || Array.isArray(design)) {
      throw new Error(`${at}: not an object`);
    }
    const extra = Object.keys(design).filter((key) => !["id", "ink", "aliases"].includes(key));
    if (extra.length > 0) throw new Error(`${at}: unknown field ${extra.join(", ")}`);
    const { id, ink, aliases = [] } = design;
    if (typeof id !== "string" || !DESIGN_ID.test(id)) {
      throw new Error(`${at}: its id is lowercase words joined by hyphens ("matterhorn-night")`);
    }
    if (ids.has(id)) throw new Error(`${at}: id "${id}" given twice`);
    ids.add(id);
    if (ink !== "light" && ink !== "dark") {
      throw new Error(`${at} ("${id}"): its ink is "light" or "dark"`);
    }
    if (!Array.isArray(aliases) || aliases.some((alias) => typeof alias !== "string")) {
      throw new Error(`${at} ("${id}"): its aliases are an array of strings`);
    }
    const names = aliases.map((alias) => alias.trim());
    if (names.some((name) => name === "")) {
      throw new Error(`${at} ("${id}"): an alias is empty`);
    }
    return { id, ink, names: [id, ...names] };
  });
}

/** Each design's index by its id and aliases, case aside. Throws for one name of two designs. */
function designsByName(designs, file) {
  const byName = new Map();
  designs.forEach((design, index) => {
    for (const name of design.names) {
      const key = name.toLowerCase();
      const other = byName.get(key);
      if (other !== undefined && other !== index) {
        throw new Error(
          `${shown(file)}: "${name}" names both "${designs[other].id}" and "${design.id}"`
        );
      }
      byName.set(key, index);
    }
  });
  return byName;
}

/** Whether `bytes` are a WebP file's (RIFF container, WEBP form). */
function isWebp(bytes) {
  return (
    bytes.length >= 12 &&
    bytes.toString("latin1", 0, 4) === "RIFF" &&
    bytes.toString("latin1", 8, 12) === "WEBP"
  );
}

/** Checks each design has its image, of WebP and at most MAX_IMAGE_BYTES, and nothing else is. */
function checkImages(designs, dir) {
  const ids = new Set(designs.map((design) => design.id));
  for (const entry of listDir(dir)) {
    const file = path.join(dir, entry.name);
    const id = entry.name.endsWith(".webp") ? entry.name.slice(0, -".webp".length) : null;
    if (!entry.isFile() || id === null || !ids.has(id)) {
      throw new Error(`${shown(file)}: no design of designs.json has this image`);
    }
  }
  for (const { id } of designs) {
    const file = path.join(dir, `${id}.webp`);
    if (!fs.existsSync(file)) throw new Error(`${shown(file)}: missing, the image of "${id}"`);
    const bytes = fs.readFileSync(file);
    if (!isWebp(bytes)) throw new Error(`${shown(file)}: not a WebP image`);
    if (bytes.length > MAX_IMAGE_BYTES) {
      throw new Error(
        `${shown(file)}: ${bytes.length} bytes, ${MAX_IMAGE_BYTES} at most (150 KiB)`
      );
    }
  }
}

/**
 * The cells of one line of a list, split at `separator`. A cell between double quotes may hold the
 * separator, and `""` for a quote. Null for a quote left open.
 */
function splitCells(line, separator) {
  const cells = [];
  let at = 0;
  for (;;) {
    let cell = "";
    while (line[at] === " ") at++;
    if (line[at] === '"') {
      at++;
      for (;;) {
        if (at >= line.length) return null;
        if (line[at] === '"') {
          if (line[at + 1] === '"') {
            cell += '"';
            at += 2;
            continue;
          }
          at++;
          break;
        }
        cell += line[at++];
      }
      while (line[at] === " ") at++;
      if (at < line.length && line[at] !== separator) return null;
    } else {
      const end = line.indexOf(separator, at);
      cell = line.slice(at, end < 0 ? line.length : end);
      at = end < 0 ? line.length : end;
    }
    cells.push(cell.trim());
    if (at >= line.length) return cells;
    at++;
  }
}

/** The UID a list writes (`04:A1:…`, `0x04a1…`, `04 A1 …`), as 14 lowercase hex digits, or null. */
function normalizeUid(text) {
  const digits = text
    .trim()
    .replace(/^0x/i, "")
    .replace(/[\s:-]/g, "");
  return new RegExp(`^[0-9a-f]{${UID_BYTES * 2}}$`, "i").test(digits) ? digits.toLowerCase() : null;
}

/**
 * The cards of the list `file`, into `cards` (each UID's design index, and where it was read).
 * Throws, with the file and line, for what the list cannot say for sure.
 */
function readBatch(file, byName, designs, cards) {
  const where = shown(file);
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file));
  } catch {
    throw new Error(`${where}: not UTF-8 text`);
  }
  if (text.startsWith("﻿")) text = text.slice(1);
  const lines = text.split(/\r?\n/);
  let columns = null;
  lines.forEach((line, index) => {
    const at = `${where}:${index + 1}`;
    if (line.trim() === "") return;
    if (columns === null) {
      columns = headerColumns(line);
      if (columns === null) {
        throw new Error(`${at}: the header needs one "uid" and one "design" column`);
      }
      return;
    }
    const cells = splitCells(line, columns.separator);
    if (cells === null) throw new Error(`${at}: a quote is not closed`);
    // A row of empty cells, as a spreadsheet writes past its last line: a blank line.
    if (cells.every((cell) => cell === "")) return;
    const uidText = cells[columns.uid];
    const designText = cells[columns.design];
    if (uidText === undefined || designText === undefined) {
      throw new Error(`${at}: no "uid" or "design" cell`);
    }
    const uid = normalizeUid(uidText);
    if (uid === null)
      throw new Error(`${at}: "${uidText}" is not a UID of 7 bytes (14 hex digits)`);
    if (!uid.startsWith(NXP)) {
      throw new Error(
        `${at}: UID ${uid} does not start with ${NXP} (NXP's): are its bytes in reverse order?`
      );
    }
    const design = byName.get(designText.toLowerCase());
    if (design === undefined) throw new Error(`${at}: unknown design "${designText}"`);
    const known = cards.get(uid);
    if (known && known.design !== design) {
      throw new Error(
        `${at}: UID ${uid} is "${designs[design].id}" here, "${designs[known.design].id}" at ${known.at}`
      );
    }
    if (!known) cards.set(uid, { design, at });
  });
  if (columns === null) throw new Error(`${where}: no header`);
}

/**
 * The separator and the "uid" and "design" columns of a list's header (names case aside), the
 * first separator of SEPARATORS that gives both; null if none does or one is named twice.
 */
function headerColumns(line) {
  for (const separator of SEPARATORS) {
    const cells = splitCells(line, separator);
    if (cells === null) continue;
    const names = cells.map((cell) => cell.toLowerCase());
    const uid = names.indexOf("uid");
    const design = names.indexOf("design");
    if (uid < 0 || design < 0) continue;
    if (names.lastIndexOf("uid") !== uid || names.lastIndexOf("design") !== design) return null;
    return { separator, uid, design };
  }
  return null;
}

/**
 * The designs (id and ink, in order) and the cards (UID and design index, sorted by UID) of the
 * sources: `sourceDir` (designs.json, batches/) and `imagesDir`. Throws for anything README.md does
 * not describe.
 */
function readCardDesigns(sourceDir = SOURCE_DIR, imagesDir = IMAGES_DIR) {
  const designsFile = path.join(sourceDir, "designs.json");
  const designs = readDesigns(designsFile);
  const byName = designsByName(designs, designsFile);
  checkImages(designs, imagesDir);
  const batchesDir = path.join(sourceDir, "batches");
  const cards = new Map();
  for (const entry of listDir(batchesDir)) {
    const file = path.join(batchesDir, entry.name);
    if (!entry.isFile() || !entry.name.endsWith(".csv")) {
      throw new Error(`${shown(file)}: not a list (.csv)`);
    }
    readBatch(file, byName, designs, cards);
  }
  // Hex of the same length, lowercase: its order is the bytes'.
  const uids = [...cards.keys()].sort();
  return {
    designs: designs.map(({ id, ink }) => ({ id, ink })),
    cards: uids.map((uid) => ({ uid, design: cards.get(uid).design }))
  };
}

/** `count` `noun`s, in words ("1 card", "2 cards"). */
function counted(count, noun) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** The TypeScript module of `read` (readCardDesigns): the same bytes for the same sources. */
function cardDesignsModule({ designs, cards }) {
  const entries = cards.map(({ uid, design }) =>
    Buffer.concat([Buffer.from(uid, "hex"), Buffer.of(design)])
  );
  const table = Buffer.concat(entries).toString("base64");
  const list = designs
    .map(
      ({ id, ink }) =>
        `  {\n    id: ${JSON.stringify(id)},\n    ink: ${JSON.stringify(ink)},\n` +
        `    image: require(${JSON.stringify(`../../../assets/images/card-designs/${id}.webp`)})\n  }`
    )
    .join(",\n");
  return (
    "// Written by `npm run card-designs` (scripts/card-designs.js) from card-designs/: never by\n" +
    "// hand. Edit the sources there, then run it again.\n" +
    'import type { ImageSourcePropType } from "react-native";\n\n' +
    'export type CardDesign = { id: string; ink: "light" | "dark"; image: ImageSourcePropType };\n\n' +
    `export const CARD_DESIGNS: readonly CardDesign[] = [${list ? `\n${list}\n` : ""}];\n\n` +
    "/**\n" +
    " * Base64 of the entries sorted by UID: the UID (7 bytes), then its design's index in\n" +
    ` * CARD_DESIGNS (1 byte). ${counted(cards.length, "card")}.\n` +
    " */\n" +
    `export const CARD_DESIGN_UIDS = ${JSON.stringify(table)};\n`
  );
}

module.exports = {
  IMAGES_DIR,
  MAX_DESIGNS,
  MAX_IMAGE_BYTES,
  MODULE_FILE,
  SOURCE_DIR,
  cardDesignsModule,
  readCardDesigns
};

if (require.main === module) {
  try {
    const read = readCardDesigns();
    fs.writeFileSync(MODULE_FILE, cardDesignsModule(read));
    console.log(
      `Wrote ${shown(MODULE_FILE)}: ${counted(read.designs.length, "design")}, ` +
        counted(read.cards.length, "card")
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
