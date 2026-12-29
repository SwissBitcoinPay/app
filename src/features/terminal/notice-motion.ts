import type { RefObject } from "react";
import type { ScrollViewInstance, ViewInstance } from "react-native";

type Row = RefObject<ViewInstance | null>;

/** What moves on a phone's charge screen to make room for a notice (NfcStartNotice). */
export type NoticeRows = {
  /** What scrolls the rows, on a screen too small for them. */
  scroll: RefObject<ScrollViewInstance | null>;
  /** The amount's block (AmountBlock), its first child the figure. */
  amount: Row;
  /** The rows in `scroll`, from the top. */
  sale: Row;
  code: Row;
  ways: Row;
  /** The contactless ways' buttons, under the notice. */
  buttons: Row;
};

/** The notice: whether it shows, and its height once measured (0 before). */
export type ShownNotice = { shown: boolean; height: number };

/** The apps never show the notice, their readers always start: nothing to move. */
export function useNoticeMotion(_rows: NoticeRows, _notice: ShownNotice | null): void {}
