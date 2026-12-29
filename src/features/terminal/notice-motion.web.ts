import { useLayoutEffect, useRef } from "react";
import { useReducedMotion } from "react-native-reanimated";

import { cssBezier, NAV_BEZIER } from "@/components/ui/easing";
import { motion, space } from "@/theme";

import type { NoticeRows, ShownNotice } from "./notice-motion";

/** Where a row is laid out in its parent, whatever its transforms. */
type Place = { top: number; height: number };

/** A slide under way: how far from its place the row started (points), and how much larger. */
type Slide = { animation: Animation; dy: number; scale: number };

/** Left under the buttons when the screen scrolls down to them. */
const UNDER_BUTTONS = space[3];

/**
 * As the notice comes and goes, the charge screen's rows slide to their new places, the amount's
 * figure growing or shrinking to its new size, through the Web Animations API: Reanimated's layout
 * transitions scale a view whose size changes there (4.7.1), which would stretch the code.
 *
 * After each render of the screen and before the browser paints it (a layout effect), each row's
 * new place is read: when it changed, the row slides from where it showed (mid-way through a slide
 * included), motion.sheet long. Only once a notice showed (`notice` not null), and never with
 * Reduce Motion. Each slide adds to the row's own transform.
 *
 * On a screen too small for all of it, the arrival of the notice scrolls down to the buttons under
 * it.
 */
export function useNoticeMotion(rows: NoticeRows, notice: ShownNotice | null): void {
  const reduceMotion = useReducedMotion();
  const places = useRef(new Map<HTMLElement, Place>());
  const slides = useRef(new WeakMap<HTMLElement, Slide>());
  const animate = notice !== null && !reduceMotion;

  // Every render of the screen: its rows may have moved.
  useLayoutEffect(() => {
    const figure = elementOf(rows.amount)?.firstElementChild ?? null;
    const read = new Map<HTMLElement, Place>();
    for (const element of rowsOf(rows)) {
      // Not laid out while another screen hides this one: no place to slide from afterwards.
      if (element.offsetParent === null) continue;
      const { offsetTop: top, offsetHeight: height } = element;
      read.set(element, { top, height });
      const before = places.current.get(element);
      if (!animate || !before) continue;
      const scaled = element === figure;
      if (before.top === top && (!scaled || before.height === height)) continue;
      const slide = slides.current.get(element);
      const left = slide ? 1 - (slide.animation.effect?.getComputedTiming().progress ?? 1) : 0;
      slide?.animation.cancel();
      // The figure is scaled from its middle: its middle slides, the other rows' tops.
      const middle = scaled ? (before.height - height) / 2 : 0;
      const dy = before.top - top + middle + (slide?.dy ?? 0) * left;
      const grown = 1 + ((slide?.scale ?? 1) - 1) * left;
      const scale = scaled ? (grown * before.height) / height : 1;
      const from = `translateY(${dy}px)${scaled ? ` scale(${scale})` : ""}`;
      const animation = element.animate([{ transform: from }, { transform: "none" }], {
        duration: motion.sheet,
        easing: cssBezier(NAV_BEZIER),
        composite: "add"
      });
      slides.current.set(element, { animation, dy, scale });
    }
    places.current = read;
  });

  const shown = notice?.shown ?? false;
  const height = notice?.height ?? 0;
  useLayoutEffect(() => {
    const buttons = elementOf(rows.buttons);
    const view = elementOf(rows.scroll);
    if (!shown || height === 0 || !buttons || !view) return;
    let bottom = buttons.offsetHeight;
    for (let element = buttons; element !== view;) {
      bottom += element.offsetTop;
      if (!(element.offsetParent instanceof HTMLElement)) return;
      element = element.offsetParent;
    }
    const y = bottom + UNDER_BUTTONS - view.clientHeight;
    if (y > view.scrollTop) rows.scroll.current?.scrollTo({ y, animated: !reduceMotion });
    // As the notice arrives, or takes its height: the merchant may scroll afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, height]);
}

function elementOf(row: NoticeRows[keyof NoticeRows]): HTMLElement | null {
  return row.current as unknown as HTMLElement | null;
}

/** The rows shown, the amount's figure and sats apart: they move within its block. */
function rowsOf({ amount, sale, code, ways, buttons }: NoticeRows): HTMLElement[] {
  const parts = Array.from(elementOf(amount)?.children ?? []) as HTMLElement[];
  const shown = [sale, code, ways, buttons].map(elementOf).filter((row) => row !== null);
  return [...parts, ...shown];
}
