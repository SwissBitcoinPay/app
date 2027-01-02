import type { ComponentType } from "react";

import type { PreviewId } from "./registry";
import { BankCardScene } from "./scenes/BankCardScene";
import { CardBankTopUpScene } from "./scenes/CardBankTopUpScene";
import { CardLinkScene } from "./scenes/CardLinkScene";
import { CodeChoiceScene } from "./scenes/CodeChoiceScene";
import { ContactsScene } from "./scenes/ContactsScene";
import { CustomerContactScene } from "./scenes/CustomerContactScene";
import { PaymentPageScene } from "./scenes/PaymentPageScene";
import { PhoneTapScene } from "./scenes/PhoneTapScene";
import { PosterScene } from "./scenes/PosterScene";
import { PromotionScene } from "./scenes/PromotionScene";
import { SalesDashboardScene } from "./scenes/SalesDashboardScene";
import { ReceiptScene } from "./scenes/ReceiptScene";
import type { SceneProps } from "./scenes/Scene";
import { SettingsSearchScene } from "./scenes/SettingsSearchScene";
import { WalletSearchScene } from "./scenes/WalletSearchScene";

/** Each preview's scene (scenes/Scene.tsx): one per id of the registry. */
export const SCENES: Readonly<Record<PreviewId, ComponentType<SceneProps>>> = {
  promotion: PromotionScene,
  "settings-search": SettingsSearchScene,
  "bank-card": BankCardScene,
  contacts: ContactsScene,
  "card-bank-topup": CardBankTopUpScene,
  "phone-tap": PhoneTapScene,
  "code-choice": CodeChoiceScene,
  "card-links": CardLinkScene,
  "sales-dashboard": SalesDashboardScene,
  "wallet-search": WalletSearchScene,
  poster: PosterScene,
  "customer-contact": CustomerContactScene,
  "payment-page": PaymentPageScene,
  receipts: ReceiptScene
};
