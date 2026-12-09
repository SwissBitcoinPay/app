import { foldText, foldWithMap, foldedOccurrences, mergeRanges } from "@/lib/text/fold";

describe("foldText", () => {
  it("ignores case and accents", () => {
    expect(foldText("Devise de Référence")).toBe("devise de reference");
    expect(foldText("ÉLÈVE À GARÇON")).toBe("eleve a garcon");
    expect(foldText("Ausgewählte Währung")).toBe("ausgewahlte wahrung");
  });

  it("spells out the ligatures a keyboard rarely types", () => {
    expect(foldText("Nœud Bitcoin")).toBe("noeud bitcoin");
    expect(foldText("Œuvre")).toBe("oeuvre");
    expect(foldText("Æther")).toBe("aether");
    expect(foldText("Grüße")).toBe("grusse");
    expect(foldText("GRÜẞE")).toBe("grusse");
  });

  it("keeps a character outside the BMP whole", () => {
    expect(foldText("A😀b")).toBe("a😀b");
  });
});

describe("foldWithMap", () => {
  it("maps each folded character to the original one it comes from", () => {
    const folded = foldWithMap("Nœud");
    expect(folded.folded).toBe("noeud");
    // "œ" (index 1) gives "o" and "e".
    expect(folded.starts).toEqual([0, 1, 1, 2, 3]);
    expect(folded.ends).toEqual([1, 2, 2, 3, 4]);
  });

  it("maps a decomposed accent back to its letter", () => {
    // "é" written as "e" and a combining acute accent: two UTF-16 units, one folded "e".
    const folded = foldWithMap("Réf");
    expect(folded.folded).toBe("ref");
    expect(folded.starts).toEqual([0, 1, 3]);
    expect(folded.ends).toEqual([1, 2, 4]);
  });
});

describe("foldedOccurrences", () => {
  it("gives the ranges of the original text, every occurrence", () => {
    const title = "Devise de référence";
    const ranges = foldedOccurrences(foldWithMap(title), "reference");
    expect(ranges).toEqual([[10, 19]]);
    expect(title.slice(10, 19)).toBe("référence");
    expect(foldedOccurrences(foldWithMap("Compte et compte"), "compte")).toEqual([
      [0, 6],
      [10, 16]
    ]);
  });

  it("covers the whole ligature when the match ends inside it", () => {
    const title = "Nœud Bitcoin";
    // "no" ends in the middle of "œ": the whole "œ" is highlighted.
    expect(foldedOccurrences(foldWithMap(title), "no")).toEqual([[0, 2]]);
    expect(foldedOccurrences(foldWithMap(title), "noeud")).toEqual([[0, 4]]);
    // "ss" in a German title written with ß.
    const german = "Straße";
    const [range] = foldedOccurrences(foldWithMap(german), "strass");
    expect(german.slice(...range!)).toBe("Straß");
  });

  it("finds nothing for an empty needle, or one absent", () => {
    expect(foldedOccurrences(foldWithMap("Thème"), "")).toEqual([]);
    expect(foldedOccurrences(foldWithMap("Thème"), "iban")).toEqual([]);
  });
});

describe("mergeRanges", () => {
  it("sorts the ranges and merges those that overlap or touch", () => {
    expect(
      mergeRanges([
        [6, 9],
        [0, 3],
        [2, 4],
        [4, 5]
      ])
    ).toEqual([
      [0, 5],
      [6, 9]
    ]);
    expect(mergeRanges([])).toEqual([]);
  });
});
