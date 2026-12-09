/*
 * Text folded for a search that ignores case and accents: "Référence" and "reference" match,
 * "Nœud" and "noeud", "Grüße" and "grusse". Each character is decomposed (NFD), lowercased, its
 * combining marks (U+0300 to U+036F) dropped, then the ligatures a keyboard rarely types are spelled
 * out (œ, æ, ß). The folded text can be longer or shorter than the original: `foldWithMap` keeps, for
 * each folded character, the original characters it comes from, so that a match found in the
 * folded text is highlighted in the original.
 */

const COMBINING_MARKS = /[̀-ͯ]/g;

/** Spelled out after lowercasing: what a search typed without them finds. */
const LIGATURES: Readonly<Record<string, string>> = { œ: "oe", æ: "ae", ß: "ss" };

function foldCharacter(character: string): string {
  const bare = character.normalize("NFD").toLowerCase().replace(COMBINING_MARKS, "");
  let folded = "";
  for (const part of bare) folded += LIGATURES[part] ?? part;
  return folded;
}

/** `text` folded: lowercased, without accents, its ligatures spelled out. */
export function foldText(text: string): string {
  let folded = "";
  for (const character of text) folded += foldCharacter(character);
  return folded;
}

/**
 * `text` folded, with where each folded character comes from: `starts[i]` and `ends[i]` are the
 * UTF-16 indices of the original character (start inclusive, end exclusive) that gave the folded
 * character `i`.
 */
export type FoldedText = {
  folded: string;
  starts: readonly number[];
  ends: readonly number[];
};

export function foldWithMap(text: string): FoldedText {
  let folded = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let index = 0;
  // By code point: a character outside the BMP is two UTF-16 units, kept together.
  for (const character of text) {
    const end = index + character.length;
    const part = foldCharacter(character);
    folded += part;
    for (let i = 0; i < part.length; i++) {
      starts.push(index);
      ends.push(end);
    }
    index = end;
  }
  return { folded, starts, ends };
}

/** A range of the original text, start inclusive, end exclusive (UTF-16 indices). */
export type TextRange = readonly [start: number, end: number];

/**
 * The ranges of the original text where `foldedNeedle` (already folded) is found in `text`, every
 * occurrence; [] for an empty needle.
 */
export function foldedOccurrences(text: FoldedText, foldedNeedle: string): TextRange[] {
  if (foldedNeedle === "") return [];
  const ranges: TextRange[] = [];
  let from = 0;
  for (;;) {
    const at = text.folded.indexOf(foldedNeedle, from);
    if (at < 0) break;
    const last = at + foldedNeedle.length - 1;
    ranges.push([text.starts[at]!, text.ends[last]!]);
    from = at + 1;
  }
  return ranges;
}

/** `ranges` sorted, those that overlap or touch merged into one. */
export function mergeRanges(ranges: readonly TextRange[]): TextRange[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}
