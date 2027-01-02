import { AppState } from "react-native";

import { resetClock } from "@/lib/clock";
import { resetPace } from "@/lib/pace";

import type * as BreezFake from "./jest/breez-sdk";
import type * as DatePickerFake from "./jest/datetimepicker";
import type * as AudioFake from "./jest/expo-audio";
import type * as CameraFake from "./jest/expo-camera";
import type * as MailComposerFake from "./jest/expo-mail-composer";
import type * as PrintFake from "./jest/expo-print";
import type * as SecureStoreFake from "./jest/expo-secure-store";
import type * as KeychainFake from "./jest/react-native-keychain";
import type * as SharingFake from "./jest/expo-sharing";
import type * as MempoolFake from "./jest/mempool";
import type * as WebViewFake from "./jest/react-native-webview";
import { resetCardSocket } from "./jest/card-socket";
import { resetInvoiceTag } from "./jest/invoice-tag";
import { resetPasskeySignal } from "./jest/passkey-signal";
import { resetReceiptPrinter } from "./jest/receipt-printer";
import { resetSoftKeyboard } from "./jest/soft-keyboard";
import { resetFieldCalls } from "./jest/text-input";
import { resetThemeCrossfade } from "./jest/theme-crossfade";

// Each test starts on a device that was never prepared for the point of sale, with an empty wallet.
beforeEach(async () => {
  // No sale of an earlier test kept for its verdict, nor its follower's schedule
  // (src/features/terminal/sale-follow.ts).
  await jest
    .requireActual<typeof import("@/features/terminal/sale-follow")>(
      "./src/features/terminal/sale-follow"
    )
    .resetFollowedSales();
  // Nor a transaction this device recorded seen (src/features/onchain/useOnchainTimes.ts).
  jest
    .requireActual<typeof import("@/features/onchain/useOnchainTimes")>(
      "./src/features/onchain/useOnchainTimes"
    )
    .resetRecordedSightings();
  jest.requireMock<typeof SecureStoreFake>("expo-secure-store").resetSecureStore();
  // No Stripe account, nor Stripe's SDK in the build, nor a reader prepared (src/lib/tap-to-pay/).
  jest.requireActual<typeof import("./jest/stripe-api")>("./jest/stripe-api").resetStripeApi();
  jest
    .requireMock<typeof import("./jest/stripe-terminal")>("@stripe/stripe-terminal-react-native")
    .resetStripeTerminal();
  jest
    .requireActual<typeof import("@/lib/tap-to-pay/terminal")>("./src/lib/tap-to-pay/terminal")
    .resetTerminalForTests();
  // Nor its refusal of the phone, not read yet (src/features/tap-to-pay/device-refusal.ts).
  jest
    .requireActual<typeof import("@/features/tap-to-pay/device-refusal")>(
      "./src/features/tap-to-pay/device-refusal"
    )
    .resetDeviceRefusal();
  jest.requireMock<typeof KeychainFake>("react-native-keychain").resetKeychain();
  jest.requireMock<typeof BreezFake>("@breeztech/breez-sdk-spark-react-native").resetFakeWallet();
  jest.requireMock<typeof BreezFake>("@breeztech/breez-sdk-spark-react-native").resetFakeSend();
  // What the fake v2 server accepts (jest/legacy-v2-server.ts). The migration's own memory is
  // reset by its tests (migration-*.test.tsx), the only ones that load it.
  jest
    .requireActual<typeof import("./jest/legacy-v2-server")>("./jest/legacy-v2-server")
    .resetLegacyV2Server();
  // The fake v2 LNURL-withdraw services a test registered (jest/legacy-card-server.ts).
  jest
    .requireActual<typeof import("./jest/legacy-card-server")>("./jest/legacy-card-server")
    .resetLegacyServers();
  // Required here, as the team's modules below: it loads the settings (a card holder's profile,
  // profile-cache.ts), and with them the network's config.
  jest
    .requireActual<typeof import("@/features/terminal/profile-cache")>(
      "./src/features/terminal/profile-cache"
    )
    .resetTerminalProfileCache();
  // The app in front, as on a device that shows it: React Native's AppState has no native module
  // in Jest (its state null), and the app's lock (src/features/app-lock/) asks in front only.
  (AppState as { currentState: unknown }).currentState = "active";
  // The device's profiles not read yet, back to slot 0 (src/lib/profiles/registry.ts), no reload
  // asked (jest/app-reload.ts).
  jest
    .requireActual<typeof import("@/lib/profiles/registry")>("./src/lib/profiles/registry")
    .resetDeviceProfiles();
  jest.requireActual<typeof import("./jest/app-reload")>("./jest/app-reload").resetAppReloads();
  jest
    .requireActual<typeof import("@/features/profiles/account-profile")>(
      "./src/features/profiles/account-profile"
    )
    .resetAccountProfile();
  jest
    .requireActual<typeof import("@/features/profiles/card-summary")>(
      "./src/features/profiles/card-summary"
    )
    .resetProfileCards();
  jest
    .requireActual<typeof import("@/features/profiles/ProfileNotice")>(
      "./src/features/profiles/ProfileNotice"
    )
    .resetProfileNotice();
  // The hint "Your cards are here" not read yet (src/features/profiles/hint.ts).
  jest
    .requireActual<typeof import("@/features/profiles/hint")>("./src/features/profiles/hint")
    .resetProfilesHint();
  // No sale waiting: a point of sale of another test told its own (src/features/profiles/guards.ts).
  jest
    .requireActual<typeof import("@/features/profiles/guards")>("./src/features/profiles/guards")
    .resetGuards();
  // Back to the default relays: a test may have given the device a list of its own. Required here,
  // as the team's modules below: their store reads the app group (card-keychain.ts), which a test
  // file mocks (expo-constants).
  jest
    .requireActual<typeof import("@/features/relays/device-relays")>(
      "./src/features/relays/device-relays"
    )
    .resetDeviceRelays();
  // No holder of export epochs' keys of an earlier test (src/lib/nostr/epochs.ts).
  jest
    .requireActual<typeof import("@/lib/nostr/epochs")>("./src/lib/nostr/epochs")
    .resetEpochHolders();
  jest
    .requireActual<typeof import("@/features/team/export-epochs")>(
      "./src/features/team/export-epochs"
    )
    .resetExportEpochs();
  // Nor a login of an earlier test that found no account ("No account found").
  jest
    .requireActual<typeof import("@/features/account/not-found")>(
      "./src/features/account/not-found"
    )
    .clearAccountNotFound();
  // Required here, once the test file's own mocks are set (jest.mock): imported above, the team's
  // modules and those they load (the network's config, src/features/team/member-addresses.ts)
  // would keep the real modules for the whole file.
  jest
    .requireActual<typeof import("@/features/team/member")>("./src/features/team/member")
    .resetMembershipCache();
  // The owner's device's record (registered at each unlock, src/features/team/owner-device.ts),
  // the images and the relays' lights read by an earlier test: the secure store is empty again.
  jest
    .requireActual<typeof import("@/features/team/owner-device")>(
      "./src/features/team/owner-device"
    )
    .resetOwnerDeviceCache();
  jest
    .requireActual<typeof import("@/features/media/images")>("./src/features/media/images")
    .resetImages();
  // The release notes opened by an earlier test (src/features/release-notes/seen.ts): read again
  // from the secure store, empty again.
  jest
    .requireActual<typeof import("@/features/release-notes/seen")>(
      "./src/features/release-notes/seen"
    )
    .resetSeenReleaseNotesCache();
  // Nothing known of the feature previews seen (src/features/feature-previews/sync.ts).
  jest
    .requireActual<typeof import("@/features/feature-previews/sync")>(
      "./src/features/feature-previews/sync"
    )
    .resetFeaturePreviews();
  // Nor a v2 card's visual downloaded by an earlier test (src/features/card/issuer-visual.ts).
  jest
    .requireActual<typeof import("@/features/card/issuer-visual")>(
      "./src/features/card/issuer-visual"
    )
    .resetIssuerVisuals();
  jest
    .requireActual<typeof import("@/features/relays/relay-test")>(
      "./src/features/relays/relay-test"
    )
    .resetRelayStatuses();
  // Back to the device's clock: an invoice of a test may have corrected it (src/lib/clock.ts).
  resetClock();
  // No paced read of an earlier test waiting for a turn its fake clock never gave (src/lib/pace.ts).
  resetPace();
  // No node announces an alias but those the test names (jest/node-aliases.ts).
  jest
    .requireActual<typeof import("./jest/node-aliases")>("./jest/node-aliases")
    .resetNodeAliases();
  // No invoice printed nor shared yet, none read (src/features/invoices/).
  jest.requireMock<typeof PrintFake>("expo-print").resetPrint();
  // No receipt printer in the build (jest/receipt-printer.ts), this device's choice not read yet,
  // no receipt come out by itself (src/features/receipt/).
  resetReceiptPrinter();
  jest
    .requireActual<typeof import("@/features/receipt/printer")>("./src/features/receipt/printer")
    .resetPrinterSetting();
  jest
    .requireActual<typeof import("@/features/receipt/print")>("./src/features/receipt/print")
    .resetAutoPrint();
  // Notifications not allowed nor refused yet (jest/expo-notifications.ts).
  jest
    .requireMock<typeof import("./jest/expo-notifications")>("expo-notifications")
    .resetNotifications();
  // No card relay but those the test adds (jest/card-relay.ts), nor what one announced
  // (src/features/card/relay-sync.ts).
  jest.requireActual<typeof import("./jest/card-relay")>("./jest/card-relay").resetCardRelays();
  jest
    .requireActual<typeof import("@/features/card/relay-sync")>("./src/features/card/relay-sync")
    .resetRelayInfo();
  jest.requireMock<typeof SharingFake>("expo-sharing").resetSharing();
  // Nothing given to Expo Observe yet (jest/expo-observe.ts), and this device's choice of what it
  // sends back to its variant's default, as with an empty secure store (src/lib/observe/).
  jest.requireMock<typeof import("./jest/expo-observe")>("expo-observe").resetObserve();
  jest
    .requireActual<typeof import("@/lib/observe/observe")>("./src/lib/observe/observe")
    .resetObserveChoice();
  jest.requireMock<typeof MailComposerFake>("expo-mail-composer").resetMailComposer();
  // No copy round of the cards' months yet (src/features/card/history-copies.ts).
  jest
    .requireActual<typeof import("@/features/card/history-copies")>(
      "./src/features/card/history-copies"
    )
    .resetCardHistoryCopies();
  // "Ask for biometrics to unlock the app" not read yet (src/features/app-lock/preference.ts), the
  // app just opened (AppLock.tsx), the device's biometrics as the test sets them
  // (jest/expo-local-authentication.ts), nothing of the system's open over the app
  // (src/lib/system-ui.ts).
  jest
    .requireActual<typeof import("@/features/app-lock/preference")>(
      "./src/features/app-lock/preference"
    )
    .resetAppLock();
  jest
    .requireActual<typeof import("@/features/app-lock/AppLock")>("./src/features/app-lock/AppLock")
    .resetAppLockState();
  // "Currency shown first" not read yet (src/features/settings/amount-unit.ts).
  jest
    .requireActual<typeof import("@/features/settings/amount-unit")>(
      "./src/features/settings/amount-unit"
    )
    .resetAmountUnit();
  // "Theme" not read yet (src/features/appearance/theme-preference.ts), the device in its light
  // mode (React Native's own mock of useColorScheme), the root view without a colour.
  jest
    .requireActual<typeof import("@/features/appearance/theme-preference")>(
      "./src/features/appearance/theme-preference"
    )
    .resetThemePreference();
  jest
    .requireMock<{ default: jest.Mock }>("react-native/Libraries/Utilities/useColorScheme")
    .default.mockImplementation(() => "light");
  jest.requireMock<typeof import("./jest/expo-system-ui")>("expo-system-ui").resetRootBackground();
  // Nor the passkey a card holder's phone asks as the app opens (navigation/launch-unlock.ts).
  jest
    .requireActual<typeof import("@/features/navigation/launch-unlock")>(
      "./src/features/navigation/launch-unlock"
    )
    .resetLaunchUnlock();
  jest
    .requireMock<typeof import("./jest/expo-local-authentication")>("expo-local-authentication")
    .resetLocalAuthentication();
  jest.requireActual<typeof import("@/lib/system-ui")>("./src/lib/system-ui").resetSystemUi();
  // This device's NFC not asked yet (src/features/card/useReadsCards.ts): a test may remove it.
  jest
    .requireActual<typeof import("@/features/card/useReadsCards")>(
      "./src/features/card/useReadsCards"
    )
    .resetReadsCards();
  // No deleted card's wallet read yet (src/features/card/useErasedFunds.ts).
  jest
    .requireActual<typeof import("@/features/card/useErasedFunds")>(
      "./src/features/card/useErasedFunds"
    )
    .resetErasedFunds();
  // No rate known (jest/coingecko.ts), nor any read by an earlier test (src/lib/rates/sources.ts).
  jest.requireActual<typeof import("./jest/coingecko")>("./jest/coingecko").resetCoingecko();
  jest
    .requireActual<typeof import("@/lib/rates/sources")>("./src/lib/rates/sources")
    .resetRatePoints();
  jest.requireActual<typeof import("@/lib/rates/feed")>("./src/lib/rates/feed").resetRateFeeds();
  // No DNS record on the fake resolvers (jest/dns-resolvers.ts), every one of them up.
  jest
    .requireActual<typeof import("./jest/dns-resolvers")>("./jest/dns-resolvers")
    .resetDnsResolvers();
  // Nor any proof of a business's domain an earlier test's point of sale read
  // (src/features/domain-proof/device-domain.ts).
  jest
    .requireActual<typeof import("@/features/domain-proof/device-domain")>(
      "./src/features/domain-proof/device-domain"
    )
    .resetDeviceDomain();
  // An empty journal (src/lib/log/): an earlier test's failures are not this one's.
  jest.requireActual<typeof import("@/lib/log/log")>("./src/lib/log/log").clearLog();
  jest
    .requireActual<typeof import("@/features/invoices/store")>("./src/features/invoices/store")
    .resetInvoicesStore();
  jest
    .requireActual<typeof import("@/features/invoices/rows")>("./src/features/invoices/rows")
    .resetOwnerRows();
  jest.requireMock<typeof CameraFake>("expo-camera").resetCamera();
  jest.requireMock<typeof AudioFake>("expo-audio").resetAudio();
  jest.requireMock<typeof WebViewFake>("react-native-webview").resetWebView();
  jest
    .requireMock<typeof import("./jest/expo-screen-capture")>("expo-screen-capture")
    .resetScreenCapture();
  resetSoftKeyboard();
  resetFieldCalls();
  // Each still of a change of theme taken at once (jest/theme-crossfade.ts).
  resetThemeCrossfade();
  // The card socket off, without tokens nor relays (jest/card-socket.ts).
  resetCardSocket();
  // A phone that cannot offer an invoice as a tag (jest/invoice-tag.ts).
  resetInvoiceTag();
  // Each passkey report taken at once, none given yet (jest/passkey-signal.ts).
  resetPasskeySignal();
  // A Mt Pelerin without any profile (jest/mtpelerin.ts).
  jest
    .requireMock<typeof import("./jest/mtpelerin")>("./src/lib/mtpelerin/transport")
    .resetMtPelerin();
  // Nor any order read of it by an earlier test, in memory or on the device, its pace the first
  // (src/lib/mtpelerin/orders-book.ts, orders-pace.ts).
  jest
    .requireActual<typeof import("@/lib/mtpelerin/orders-book")>("./src/lib/mtpelerin/orders-book")
    .forgetMtpOrders();
  jest
    .requireActual<typeof import("@/lib/mtpelerin/orders-pace")>("./src/lib/mtpelerin/orders-pace")
    .mtpOrdersPace.reset();
  // A phone whose system shows no sign of a modification, read anew (jest/jail-monkey.ts).
  jest.requireMock<typeof import("./jest/jail-monkey")>("jail-monkey").resetJailMonkey();
  jest
    .requireActual<typeof import("@/lib/device-integrity")>("./src/lib/device-integrity")
    .forgetPhoneRiskSignals();
  jest.requireMock<typeof MempoolFake>("./src/lib/onchain/esplora").resetMempool();
  // No bitcoin address of "Receive" read, none being taken (src/features/wallet/receive/).
  jest
    .requireActual<typeof import("@/features/wallet/receive/onchain-receive")>(
      "./src/features/wallet/receive/onchain-receive"
    )
    .resetReceiveOnchain();
  // No explorer known to have failed (src/features/onchain/explorer.ts).
  jest
    .requireActual<typeof import("@/features/onchain/explorer")>("./src/features/onchain/explorer")
    .resetExplorerFailures();
  jest
    .requireMock<typeof DatePickerFake>("@react-native-community/datetimepicker")
    .resetDatePicker();
});

// A device that joined a team reads its membership again 20 s later (JOIN_RECHECK_MS): that timer
// never outlives its test (after the last test of a file, it kept the worker running).
afterEach(() => {
  jest
    .requireActual<typeof import("@/features/team/member")>("./src/features/team/member")
    .resetMembershipCache();
  // Nor does a card relay's session (a minute): its timers and its sockets end with the test.
  jest.requireActual<typeof import("./jest/card-relay")>("./jest/card-relay").resetCardRelays();
  // Nor does an update of the Lightning address's name, started by an unlock or a rename
  // (src/features/terminal/address-description.ts): it connects no wallet, writes nothing.
  jest
    .requireActual<typeof import("@/features/terminal/address-description")>(
      "./src/features/terminal/address-description"
    )
    .resetAddressDescription();
  // Nor does the measure of an unlock's load (src/features/navigation/unlock-load.ts).
  jest
    .requireActual<typeof import("@/features/navigation/unlock-load")>(
      "./src/features/navigation/unlock-load"
    )
    .dropUnlockLoad();
});
