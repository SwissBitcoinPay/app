/**
 * The point of sale's options (src/features/terminal/options.ts) in the store screenshots' web build
 * only (./metro.config.js swaps it in): the app's own module, whose payment links also take a bank
 * card on a page that asks for one (CARD_LINK): that choice comes from the business's Stripe link,
 * which the web app cannot make. Every other option is the app's own.
 */
import { useMemo } from "react";

import * as App from "../../src/features/terminal/options";

import { CARD_LINK } from "./card-link-names";

export * from "../../src/features/terminal/options";

const withCardLinks = (options: App.PosOptions): App.PosOptions =>
  (globalThis as Record<string, unknown>)[CARD_LINK] === true
    ? { ...options, cardLinks: true }
    : options;

export const loadPosOptions: typeof App.loadPosOptions = async (profile) =>
  withCardLinks(await App.loadPosOptions(profile));

export const usePosOptions: typeof App.usePosOptions = (profile) => {
  const options = App.usePosOptions(profile);
  return useMemo(() => options && withCardLinks(options), [options]);
};
