# Card designs

The visual printed on each card sattle.me sells, shown by the app wherever it draws the card's face
("Cards", "Customize", the stage where the card is held, the card added, the miniatures). The app
finds it offline from the card's UID, which the card's record holds since its pairing: no server,
no request, the UID never logged nor sent (`src/features/card/card-design.ts`). A card not listed
shows as before: the look its holder chose, or its colour. A card's printed design is never
replaced by a colour or an image: its holder changes its name only.

The list is bundled with the app, on the web too: each new batch of cards needs a new version of
the app.

## Sources

- `designs.json`: the designs, in order: the generated list names each card's design by its place
  in this array.
- `batches/*.csv`: the supplier's lists, one file per batch, as received (converted to CSV).
  `2026-12-06-swissbitcoinpay-v2.csv` is the cards sold by Swiss Bitcoin Pay before sattle.me, from
  its server's export (`uid`, `design`). It leaves out the cards whose UID the server did not know
  (the first cards, known by their URL's fixed id until their first tap) and those whose design had
  no image there.
- `../assets/images/card-designs/<id>.webp`: each design's image.

`npm run card-designs` reads them and writes `src/features/card/card-designs.generated.ts`, which
the app bundles; never edit that file by hand. A test fails while it differs from the sources.

### `designs.json`

```json
[
  { "id": "matterhorn", "ink": "light", "aliases": ["Design 03", "D03"] },
  { "id": "lake-geneva", "ink": "dark" }
]
```

- `id`: lowercase letters and digits, words joined by hyphens; unique. Its image's file name.
- `ink`: the colour of what the app draws over the image (the stripes of a card in a pause; no
  text is written over a design): `"light"` (white) or `"dark"` (the app's ink). Pick the one that
  stands out best over the image.
- `aliases` (optional): what the supplier calls the design in its lists. Unique across designs,
  compared case aside.

At most 255 designs.

### Images

WebP, full bleed: no rounded corners, no transparency (the app rounds the corners). The card's shape
(85.60 × 53.98 mm): 900 × 568 px. 150 KiB (153,600 bytes) at most: each image is in the app's
bundle. The script checks the format and the size, not the dimensions.

### Batches (CSV)

- UTF-8, with or without a BOM; LF or CRLF line ends; blank lines (or rows of empty cells) are
  skipped.
- Separator: `,`, `;` or tab, found from the header. Cells may be quoted with double quotes.
- A header with a `uid` column and a `design` column (case aside); any other column is ignored.
- `uid`: the card's 7-byte UID in hex. Spaces, `:` and `-` are removed, and a leading `0x`; 14 hex
  digits must remain, starting with `04` (NXP's manufacturer code: a list whose UIDs are in reverse
  byte order is refused).
- `design`: a design's `id` or one of its `aliases`, case aside.
- A UID listed again with the same design (in the same batch or another) counts once; with another
  design, it is an error.

Excel files (`.xlsx`) are not read: export them as CSV.

Anything else stops the script with the file and line at fault (a malformed or reversed UID, an
unknown design, a UID of two designs, an image missing, unused or too large, a header without
`uid` or `design`): no line is ever skipped silently.

## Adding a batch

1. Put each new design's image in `assets/images/card-designs/<id>.webp`.
2. Append the new designs to `designs.json`, with the supplier's names as `aliases`.
3. Put the supplier's list in `batches/`, e.g. `batches/2027-01-supplier.csv`.
4. Run `npm run card-designs`, then `npm run check`.
5. For the first batch, or new designs, add a line to `release-notes/next/` in every language and
   run `npm run release-notes` (`release-notes/README.md`).
6. Commit the sources and `src/features/card/card-designs.generated.ts` together, then release a
   version of the app.

Check on a phone with a card of the batch: pair it, and its design shows in "Cards".

## Size

8 bytes per card in the bundle, base64-encoded: about 53 KB for 5,000 cards, 1.1 MB for 100,000,
plus the images. Images and the list are JavaScript assets: no native build is needed.
