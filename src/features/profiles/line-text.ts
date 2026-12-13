import type { TFunction } from "i18next";

import { cardLabel } from "@/features/card/card-label";

import type { ProfileLineView } from "./lines";

/** A line's name: the business's, or the card's (cardLabel). */
export function lineName(line: ProfileLineView, t: TFunction): string {
  switch (line.kind) {
    case "business":
    case "member":
      return line.name;
    case "card":
      return cardLabel(line.card, t);
    case "addCard":
      return t("profiles.addCardLine");
  }
}

/** A line's role, under its name. */
export function lineRole(line: ProfileLineView, t: TFunction): string {
  switch (line.kind) {
    case "business":
      return t("profiles.roles.business");
    case "member":
      return t("profiles.roles.member");
    case "card":
      return t("profiles.roles.card");
    case "addCard":
      return t("profiles.roles.addCard");
  }
}
