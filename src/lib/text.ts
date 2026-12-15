/**
 * A lone surrogate: half of a UTF-16 pair without its other half (a string cut in a pair, a forged
 * record). UTF-8 cannot carry it: `encodeURIComponent` throws on it, `TextEncoder` writes U+FFFD.
 */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** `text` with each lone surrogate as U+FFFD, as a UTF-8 encoder writes it. */
export function wellFormed(text: string): string {
  return text.replace(LONE_SURROGATE, "�");
}

/** Whether `text` holds a lone surrogate: a text UTF-8 cannot carry. */
export function hasLoneSurrogate(text: string): boolean {
  // U+FFFD in place of a surrogate changes the text exactly when there is one.
  return wellFormed(text) !== text;
}

/** The most of a service's text shown, in UTF-16 code units: the card relay's own bound. */
export const MAX_REFUSAL_LENGTH = 200;

// Characters that print nothing, or that reorder or hide what follows (bidirectional controls,
// tags): a service could make its text read otherwise than it is. Joiners stay (emoji, scripts).
const INVISIBLE =
  /[\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb]|\udb40[\udc00-\udc7f]/g;
// Line breaks and other controls: one line of text, as a space.
const BREAKS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

/**
 * A text typed by the holder, on one line (a field of a mail the app writes): without invisible
 * characters, controls nor line breaks, spaces collapsed, trimmed, each lone surrogate as U+FFFD
 * (a field cut inside a pair), so that it can neither start a line of its own nor break
 * `encodeURIComponent`.
 */
export function oneLine(text: string): string {
  return wellFormed(text).replace(INVISIBLE, "").replace(BREAKS, " ").replace(/\s+/g, " ").trim();
}

/**
 * A service's text as shown (a card service's reason, an LNURL service's description or refusal):
 * its words unchanged, without invisible characters nor line breaks, spaces collapsed, cut at
 * MAX_REFUSAL_LENGTH (never inside a surrogate pair, "…" then ending it). Empty when nothing
 * visible is left.
 */
export function cleanServiceReason(reason: string): string {
  const text = reason.replace(INVISIBLE, "").replace(BREAKS, " ").replace(/\s+/g, " ").trim();
  if (text.length <= MAX_REFUSAL_LENGTH) return text;
  let cut = text.slice(0, MAX_REFUSAL_LENGTH - 1);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}
