import type { TFunction } from "i18next";

import type { GuideStep } from "./guides";

/**
 * accessing.app's guide, from its back office: sattle.me is one of accessing.app's own payment
 * service providers ("Sattle.me"), nothing to install. The key goes into the provider's "API key";
 * accessing.app checks its configuration only once it is saved ("Please save before checking your
 * configuration"). Its texts name accessing.app's labels as it shows them in each language of the
 * app (its own translations, which give "Register" untranslated in German), English where it has
 * no translation (fi). Its screenshots show accessing.app in English.
 * Screenshots: accessing.app's test host (test.myaccessing.app), a merchant's account and its test
 * point of sale, 480 px wide (its narrow layout) at 1.5×, cropped to the step, the element to use
 * framed in orange, then 128 colours. The provider's settings show a made-up key typed into its
 * field, unsaved (accessing.app draws it as dots); the check, the key saved for that point of sale.
 * The checkout stops at the payment step, before "Order and pay".
 */
export function accessingappGuide(t: TFunction): readonly GuideStep[] {
  return [
    {
      kind: "text",
      title: t("integrations.guides.accessingapp.open.title"),
      body: t("integrations.guides.accessingapp.open.body"),
      image: {
        source: require("../../../assets/images/guides/accessingapp/menu.png"),
        width: 456,
        height: 510,
        label: t("integrations.guides.accessingapp.open.image")
      }
    },
    {
      kind: "text",
      title: t("integrations.guides.accessingapp.provider.title"),
      body: t("integrations.guides.accessingapp.provider.body"),
      image: {
        source: require("../../../assets/images/guides/accessingapp/providers.png"),
        width: 720,
        height: 710,
        label: t("integrations.guides.accessingapp.provider.image")
      }
    },
    // Its settings open, their field for the key shown.
    { kind: "key" },
    {
      kind: "text",
      title: t("integrations.guides.accessingapp.save.title"),
      body: t("integrations.guides.accessingapp.save.body"),
      image: {
        source: require("../../../assets/images/guides/accessingapp/key.png"),
        width: 648,
        height: 886,
        label: t("integrations.guides.accessingapp.save.image")
      }
    },
    {
      kind: "text",
      title: t("integrations.guides.accessingapp.check.title"),
      body: t("integrations.guides.accessingapp.check.body"),
      image: {
        source: require("../../../assets/images/guides/accessingapp/check.png"),
        width: 648,
        height: 176,
        label: t("integrations.guides.accessingapp.check.image")
      }
    },
    {
      kind: "text",
      title: t("integrations.guides.accessingapp.checkout.title"),
      body: t("integrations.guides.accessingapp.checkout.body"),
      image: {
        source: require("../../../assets/images/guides/accessingapp/checkout.png"),
        width: 720,
        height: 500,
        label: t("integrations.guides.accessingapp.checkout.image")
      }
    }
  ];
}
