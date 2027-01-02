// Written by `npm run release-notes` (scripts/release-notes.js) from the previews.json of
// release-notes/: never by hand. Edit those files, then run it again.
export const PREVIEW_RELEASES: Readonly<Record<string, readonly string[]>> = {
  "next": [
    "receipts",
    "payment-page",
    "sales-dashboard",
    "poster",
    "wallet-search",
    "customer-contact"
  ],
  "3.1.0": [
    "bank-card",
    "card-links",
    "contacts",
    "card-bank-topup",
    "phone-tap",
    "code-choice"
  ],
  "3.0.10": [
    "promotion",
    "settings-search"
  ]
};
