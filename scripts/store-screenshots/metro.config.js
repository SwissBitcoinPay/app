// The Metro config of the store screenshots' web build (scripts/store-screenshots/capture.mjs),
// never of the app's: the project's own config (metro.config.js) with these modules swapped:
// - the loader of the Breez SDK's web build (src/lib/breez/web-sdk.ts) resolves to a fake wallet
//   (./web-sdk.ts), so that the screens show a fictitious business without a passkey, a wallet nor
//   a Breez API key;
// - the BoltCard reader of the web (src/lib/nfc/boltcard.web.ts) resolves to ./boltcard.ts, which
//   reads as the device the page shows does (the point of sale's "Or hold the BoltCard");
// - a sale's bank card payment (src/features/tap-to-pay/useBankCardPayment.ts) resolves to
//   ./bank-card-payment.ts, which offers a card when the page asks for one;
// - the invoice offered to the payer's phone (src/lib/nfc/phone-tap.ts) resolves to ./phone-tap.ts,
//   which offers it when the page asks for such a phone;
// - a payment link's bank card (src/features/payment-link/card-link.ts), Stripe's API
//   (src/lib/tap-to-pay/stripe-api.ts) and the point of sale's options
//   (src/features/terminal/options.ts) resolve to ./card-link.ts, ./stripe-api.ts and
//   ./pos-options.ts, which make links with a card, paid when the page says so, when it asks for
//   them.
// The last five are the app's own unless the page asks. Each imports the app's module itself: its
// own import is never swapped.
// Every other module is the app's own.
//
// Expo CLI loads it in place of metro.config.js through EXPO_OVERRIDE_METRO_CONFIG, which only
// capture.mjs sets, for its own export to its own output directory. That variable is internal to
// Expo CLI (instantiateMetro.js of SDK 58): the page checks at run time that the fake is the one
// loaded (FAKE_MARKER), and the capture stops otherwise.
const path = require("node:path");

const projectConfig = require("../../metro.config.js");

const PROJECT_ROOT = path.join(__dirname, "..", "..");

/** The modules swapped, each to what takes its place. */
const SWAPPED = new Map([
  [
    path.join(PROJECT_ROOT, "src", "lib", "breez", "web-sdk.ts"),
    path.join(__dirname, "web-sdk.ts")
  ],
  [
    path.join(PROJECT_ROOT, "src", "lib", "nfc", "boltcard.web.ts"),
    path.join(__dirname, "boltcard.ts")
  ],
  [
    path.join(PROJECT_ROOT, "src", "features", "tap-to-pay", "useBankCardPayment.ts"),
    path.join(__dirname, "bank-card-payment.ts")
  ],
  [
    path.join(PROJECT_ROOT, "src", "lib", "nfc", "phone-tap.ts"),
    path.join(__dirname, "phone-tap.ts")
  ],
  [
    path.join(PROJECT_ROOT, "src", "features", "payment-link", "card-link.ts"),
    path.join(__dirname, "card-link.ts")
  ],
  [
    path.join(PROJECT_ROOT, "src", "lib", "tap-to-pay", "stripe-api.ts"),
    path.join(__dirname, "stripe-api.ts")
  ],
  [
    path.join(PROJECT_ROOT, "src", "features", "terminal", "options.ts"),
    path.join(__dirname, "pos-options.ts")
  ]
]);

const resolveProjectRequest = projectConfig.resolver.resolveRequest;

/**
 * Resolves as the project does, then sends the modules swapped to what takes their place, but for
 * the imports of what takes their place.
 */
function resolveRequest(context, moduleName, platform) {
  const resolution = resolveProjectRequest(context, moduleName, platform);
  const swapped =
    resolution.type === "sourceFile" ? SWAPPED.get(path.resolve(resolution.filePath)) : undefined;
  return swapped && swapped !== context.originModulePath
    ? { type: "sourceFile", filePath: swapped }
    : resolution;
}

module.exports = {
  ...projectConfig,
  // A cache of its own: nothing this build makes is reused by the app's builds, nor the reverse.
  cacheVersion: `${projectConfig.cacheVersion}+store-screenshots`,
  resolver: { ...projectConfig.resolver, resolveRequest }
};
