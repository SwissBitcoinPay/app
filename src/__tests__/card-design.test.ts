import { hexToBytes } from "@noble/hashes/utils.js";

import type * as CardDesignModule from "@/features/card/card-design";
import type { CardDesign } from "@/features/card/card-designs.generated";
import { bytesToBase64 } from "@/lib/base64";

import { DESIGNED_UIDS, FAKE_DESIGNS, designTable } from "../../jest/card-designs";

/**
 * card-design.ts loaded afresh over a bundled list of `designs` and table `uids` (it decodes the
 * table once), with a count of the table's decodings.
 */
function withList(
  uids: string,
  designs: readonly CardDesign[] = FAKE_DESIGNS
): typeof CardDesignModule & { decoded: () => number } {
  let loaded: typeof CardDesignModule | undefined;
  let decoded = 0;
  // The mocks of an earlier list dropped: the factories below run again.
  jest.resetModules();
  jest.isolateModules(() => {
    jest.doMock("../features/card/card-designs.generated", () => ({
      CARD_DESIGNS: designs,
      CARD_DESIGN_UIDS: uids
    }));
    jest.doMock("../lib/base64", () => {
      const actual = jest.requireActual<typeof import("../lib/base64")>("../lib/base64");
      return {
        ...actual,
        base64ToBytes: (text: string) => {
          decoded++;
          return actual.base64ToBytes(text);
        }
      };
    });
    loaded = jest.requireActual<typeof CardDesignModule>("../features/card/card-design");
  });
  return { ...loaded!, decoded: () => decoded };
}

/** The UID of the `index`th card of a long list, in increasing order: 04, then 6 bytes. */
function uidAt(index: number): string {
  return `04${(index * 7919 + 11).toString(16).padStart(12, "0")}`;
}

/** A table of `count` entries as the script writes it, the `index`th of design `design(index)`. */
function longTable(count: number, design: (index: number) => number): Uint8Array {
  const table = new Uint8Array(count * 8);
  for (let index = 0; index < count; index++) {
    table.set(hexToBytes(uidAt(index)), index * 8);
    table[index * 8 + 7] = design(index);
  }
  return table;
}

/** The table's search, whatever the bundled list. */
const { findCardDesignIndex } = withList("");

function findIndex(table: Uint8Array, uid: string): number | null {
  return findCardDesignIndex(table, hexToBytes(uid));
}

describe("a card's design found in a table", () => {
  const COUNT = 100_000;
  const table = longTable(COUNT, (index) => index % 255);

  it.each([
    ["the first", 0],
    ["the middle", COUNT / 2],
    ["one before the middle", COUNT / 2 - 1],
    ["the last", COUNT - 1]
  ])("finds %s of 100,000 entries", (_name, index) => {
    expect(findIndex(table, uidAt(index))).toBe(index % 255);
  });

  it("finds none for a UID not in it: before, between and after its entries", () => {
    expect(findIndex(table, "04000000000000")).toBeNull();
    expect(findIndex(table, `04${(7919 * 10 + 12).toString(16).padStart(12, "0")}`)).toBeNull();
    expect(findIndex(table, "04ffffffffffff")).toBeNull();
    expect(findIndex(table, "05000000000000")).toBeNull();
  });

  it("finds none in an empty table, a table cut short or for a UID of another length", () => {
    expect(findIndex(new Uint8Array(0), uidAt(0))).toBeNull();
    expect(findIndex(table.subarray(0, 8 * 3 + 5), uidAt(0))).toBeNull();
    expect(findCardDesignIndex(table, hexToBytes(uidAt(0)).subarray(1))).toBeNull();
  });

  it("finds each of a few entries, and none for their neighbours", () => {
    const few = longTable(5, (index) => index);
    for (let index = 0; index < 5; index++) expect(findIndex(few, uidAt(index))).toBe(index);
    expect(findIndex(few, uidAt(5))).toBeNull();
  });
});

describe("a card's printed design", () => {
  it("is the design of its UID in the bundled list, the table decoded once", () => {
    const list = withList(
      designTable([
        [DESIGNED_UIDS.alps, 0],
        [DESIGNED_UIDS.lake, 1]
      ])
    );
    expect(list.decoded()).toBe(0);
    expect(list.cardDesignOf(DESIGNED_UIDS.alps)).toBe(FAKE_DESIGNS[0]);
    expect(list.cardDesignOf(DESIGNED_UIDS.lake)).toBe(FAKE_DESIGNS[1]);
    expect(list.cardDesignOf(DESIGNED_UIDS.lake.toUpperCase())).toBe(FAKE_DESIGNS[1]);
    expect(list.cardDesignOf("04996c6a926980")).toBeNull();
    expect(list.decoded()).toBe(1);
  });

  it("is none for a UID out of shape", () => {
    const list = withList(designTable([[DESIGNED_UIDS.alps, 0]]));
    for (const uid of [
      "",
      DESIGNED_UIDS.alps.slice(1),
      `${DESIGNED_UIDS.alps}00`,
      `0x${DESIGNED_UIDS.alps}`,
      DESIGNED_UIDS.alps.replace("a", "g"),
      ` ${DESIGNED_UIDS.alps}`
    ]) {
      expect([uid, list.cardDesignOf(uid)]).toEqual([uid, null]);
    }
  });

  it("is none for every card with an empty list, which is not even decoded", () => {
    const empty = withList("", []);
    expect(empty.cardDesignOf(DESIGNED_UIDS.alps)).toBeNull();
    expect(empty.hasPrintedVisual({ uid: DESIGNED_UIDS.alps, issuer: null })).toBe(false);
    expect(empty.decoded()).toBe(0);
    expect(withList("").cardDesignOf(DESIGNED_UIDS.alps)).toBeNull();
  });

  it("is none, never an error, with a table that cannot be read", () => {
    const entry = hexToBytes(`${DESIGNED_UIDS.alps}00`);
    for (const table of [
      "not base64!",
      // Unpadded, then a byte too many: not entries of 8 bytes.
      bytesToBase64(entry).replace(/=+$/, ""),
      bytesToBase64(Uint8Array.of(...entry, 0))
    ]) {
      const list = withList(table);
      expect(() => list.cardDesignOf(DESIGNED_UIDS.alps)).not.toThrow();
      expect(list.cardDesignOf(DESIGNED_UIDS.alps)).toBeNull();
      // Read once, even when it cannot be.
      expect(list.decoded()).toBe(1);
    }
  });

  it("is none for an index the list has no design at", () => {
    const list = withList(
      designTable([
        [DESIGNED_UIDS.alps, 2],
        [DESIGNED_UIDS.lake, 1]
      ])
    );
    expect(list.cardDesignOf(DESIGNED_UIDS.alps)).toBeNull();
    expect(list.cardDesignOf(DESIGNED_UIDS.lake)).toBe(FAKE_DESIGNS[1]);
  });

  it("is found in a list of 100,000 cards: the first, the middle, the last, none for another", () => {
    const count = 100_000;
    const list = withList(bytesToBase64(longTable(count, (index) => index % 2)));
    expect(list.cardDesignOf(uidAt(0))).toBe(FAKE_DESIGNS[0]);
    expect(list.cardDesignOf(uidAt(count / 2 + 1))).toBe(FAKE_DESIGNS[1]);
    expect(list.cardDesignOf(uidAt(count - 1))).toBe(FAKE_DESIGNS[1]);
    expect(list.cardDesignOf(DESIGNED_UIDS.alps)).toBeNull();
    expect(list.decoded()).toBe(1);
  });

  it("is printed for a v2 card's visual or a design, never chosen again", () => {
    const list = withList(designTable([[DESIGNED_UIDS.alps, 0]]));
    const issuer = {
      image: { key: "11".repeat(32), hash: "22".repeat(32) },
      number: "4821-0937-5530-1186",
      white: false
    };
    expect(list.hasPrintedVisual({ uid: DESIGNED_UIDS.alps, issuer: null })).toBe(true);
    expect(list.hasPrintedVisual({ uid: "04996c6a926980", issuer })).toBe(true);
    expect(list.hasPrintedVisual({ uid: "04996c6a926980", issuer: null })).toBe(false);
  });
});
