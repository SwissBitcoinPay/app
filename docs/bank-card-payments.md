# Bank card payments (Stripe Tap to Pay)

The point of sale takes Visa, Mastercard and other bank cards with the phone's own contactless
reader, through the merchant's Stripe account: Stripe's Tap to Pay on Android, and Apple's Tap to
Pay on iPhone through Stripe. The money goes to the merchant's Stripe account, in its country's
currency; sattle.me never holds it, runs no server for it and receives nothing of it. The payment
links and the invoices take bank cards the same way, on a page Stripe hosts (§2).

## 1. Architecture

| Part                         | Where                                                                                   |
| ---------------------------- | --------------------------------------------------------------------------------------- |
| Business rules               | `src/config/tap-to-pay.ts` (countries, currencies, minimum Android API, Stripe's links) |
| Key and link validation      | `src/lib/tap-to-pay/key.ts`, `src/lib/tap-to-pay/link.ts`                               |
| Stripe's REST API            | `src/lib/tap-to-pay/stripe-api.ts` (connection tokens, locations, Payment Links)        |
| Stripe Terminal's SDK        | `src/lib/tap-to-pay/terminal.ts`, mounted by `src/features/tap-to-pay/TapToPayHost.tsx` |
| Device copy, pending payment | `src/lib/tap-to-pay/store.ts` (secure store, per profile slot, wiped by `wipeDevice`)   |
| Owner's settings             | `src/features/tap-to-pay/BankCardScreen.tsx`, `BankCardSteps.tsx`, `LocationSheet.tsx`  |
| Charge screen                | `src/app/(app)/pos/charge.tsx`, `src/features/tap-to-pay/useBankCardPayment.ts`         |
| Sign-up's last step          | `src/app/onboarding/tap-to-pay.tsx`, `src/features/tap-to-pay/BankCardSignUpStep.tsx`   |
| Android card detection       | `src/lib/nfc/boltcard.ts` (`bankCards`), `src/lib/nfc/bank-card.ts`                     |
| History                      | `team-sale-card` records (`src/lib/team/member-records.ts`), `sale-record.ts`           |
| Payment links                | `card-link.ts`, `card-settle.ts`, `card-returns.ts` of `src/features/payment-link/`     |
| Native build                 | `plugins/tap-to-pay/app.plugin.ts`, `modules/tap-to-pay-education/` (iOS)               |

- **The sign-up ends on bank cards.** A merchant's sign-up, on a phone that can take them
  (`tapToPayUnavailable` null: an iPhone whose build carries Apple's entitlement, Android 13 or
  later with Stripe's module), ends after the device's setup on a last step (`bankCardStepDue`):
  "Tap to Pay on iPhone" on the iPhone, bank cards with Visa's and Mastercard's marks on Android.
  "Turn on" opens "Bank card" over the point of sale, "Later" the point of sale. It is not a saved
  step: never shown again, nor to a v2 migration, a card holder or an account already linked.
- **The link is the account's.** `MerchantSettings.bankCard` (format 24) holds the restricted key,
  the Stripe location, its name and country, and whether the employees' phones use it. The owner's
  devices copy it into their secure store from the settings; employees' devices receive it in
  their team channel (`bankCard`, employees only, never integrations nor assistants) while the
  switch is on. "Disconnect Stripe" empties it everywhere.
- **The key** is a restricted key (`rk_live_` / `rk_test_`) with three permissions only:
  Terminal connection tokens, Terminal locations and Payment Links, created from a link that fills
  them in. One made before the payment links took cards lacks the third: the settings ask for it
  when the merchant turns them on. It cannot
  read payments, refund nor pay out. A secret or publishable key is refused before Stripe is
  asked.
- **Where the key is kept**: in the account's settings, stored as every setting of the account is:
  on a phone, the settings file of the app's documents directory (part of iCloud's device backups
  on iPhone; Android's backups are off); in the web app, the browser's `localStorage`; and the
  account's settings backup, encrypted, on the Nostr relays (`src/lib/backup/`). The owner's
  phones also copy the link into their secure store, left out of backups; the web app takes no
  card and keeps no such copy. Whoever reads the key gets its three permissions only. It stops
  working once deleted in Stripe's dashboard: "Disconnect Stripe" or a new key removes it from the
  account, not from Stripe.
- **Nothing of Stripe without a link**: the SDK is required lazily, only where its native module
  is in the build and the device holds a link; without one, no Stripe code runs and no Stripe call
  is made.
- **Money**: amounts stay integer minor units; the app's digits are converted to Stripe's
  (`stripeAmountOf`, exact or refused), as Stripe writes each currency it documents: whole units
  for its zero-decimal ones, whole units written with two decimals for ISK and UGX, a last digit 0
  for its three-decimal ones (`stripeCurrencyDigits`, `stripeAmountMultiple`). No amount is sent
  in a code of no currency the app knows. A payment counts as paid only when Stripe's confirmation
  says `succeeded`. A confirmation without an answer is never told paid nor failed: it is kept on
  the device (its PaymentIntent's id and client secret, either missing when the SDK gives none, and
  its sale) and read again from Stripe each time the reader is ready and at each return to the
  foreground (`src/features/tap-to-pay/pending-payment.ts`); paid, it enters the history dated
  when it was sent. The payment under way on the device is never read again before its
  confirmation's answer. While it can still be read with the device's link (same key and
  location, `bankCardLinkId`), no other card payment of the account starts; one whose confirmation
  never reached Stripe is cancelled, at least 2 minutes after it was sent, before it counts as not
  charged. Its sale never takes a card again meanwhile, even without a client secret to read it
  with or taken with another link (then it is checked in Stripe's dashboard, by the id shown).
  Once checked there, "Checked in Stripe" forgets it, after a confirmation, without recording it.
- **Capture** is `automatic` in every country. Canada also accepts Interac (`interacPresent`). No
  network priority is sent: the payer's card chooses (France shows CB, Visa and Mastercard).
- **Test keys** use Stripe's simulated reader. In the production app, their payments never enter
  the history and the screens say so; in the staging app, they are shown and recorded as a live
  payment's (`testBankCardSalesRecorded`), their record marked `test` for its link only.
- **In the history**, the owner's details of a card sale link its Stripe reference to the payment's
  page in the dashboard (`stripePaymentUrl`, under `test/` for a record marked `test`); without the
  account's id, which the key cannot read, Stripe opens it in the account the browser is signed in
  to. Employees see the reference as text, with its copy button.
- **The phone's refusal**: Stripe checks the phone itself, its simulated reader as strictly as the
  real one: Android 13 or later, NFC and an ARM processor, a hardware keystore, the manufacturer's
  original system (not rooted, its bootloader locked), Google's services, a security update less
  than 12 months old; developer options off (the real reader only). `failureOf` tells its refusals
  apart. `TAP_TO_PAY_DEVICE_TAMPERED` (`modifiedSystem`) and `TAP_TO_PAY_UNSUPPORTED_DEVICE`,
  `_PROCESSOR`, `_ANDROID_VERSION` (`unsupportedDevice`) refuse the phone for good
  (`isDeviceRefusal`): the settings say why, without a retry, and Android's charge screen hides its
  card button and no longer detects bank cards. That refusal is remembered on the device, for every
  profile (`src/features/tap-to-pay/device-refusal.ts`), until a reader is ready or the device is
  wiped: the button does not come back at the next launch, even without a network. Pressed before
  Stripe told it, the button tells it, then goes. An outdated security update (API code
  `terminal_unsupported_android_patch`, `securityUpdate`) and an SDK Stripe no longer takes
  (`appOutdated`) are fixed by an update, then retried; as every failure but a refusal for good,
  they are not stored and keep the button, whose press says what to do. The reader is prepared
  again at each launch and each return to the foreground, on a refused phone too.

## 2. Payment links

- **A Payment Link of the merchant's Stripe account** per link shared (`cardOfferOf`), when "Bank
  card on payment links" is on: the sale's exact amount in its currency, cards only, paid once at
  most. It is made as the link is shared or the invoice sent, within a few seconds; without an
  answer, or refused, the link goes out in bitcoin only and the merchant is told why. None for a
  sale in sats or bitcoin, nor with a test key outside the staging app. The payer's page only sends
  its payer to `buy.stripe.com`: it never calls Stripe.
- **The payer's return is a signal, never a proof.** Stripe sends the payer back to
  `/pay?card=<random secret>`; the page announces it on the link's relays
  (`src/lib/payment-link/card-announcement.ts`), shows "Card payment sent", and has the business's
  open devices read Stripe at once.
- **Paid only when Stripe says so** (`readCard`: the link's completed sessions), read by a device
  that holds the key: the one that made the link, an employee's too when the key is shared, or the
  owner's with its account open. The charge screen reads it every 5 seconds while it shows the sale;
  the others at each round of the links' workers.
- **No final version before Stripe's page is closed** and read in the same answer (`settleCard`).
  Paid by card, it is "expired" with `card` (nothing came in bitcoin); Stripe out of reach, it waits.
  Paid in bitcoin and by card, it is the bitcoin payment's, and the merchant is told to refund the
  card in Stripe. A session already open as the page closes may still be paid: it shows in Stripe
  only.
- **A sale shared, then paid by a card held to the phone**: the device keeps it with the link
  (`markPhoneCardSale`), closes its Stripe page and publishes the same final version at once, tried
  again until Stripe answers, after a restart too. The history keeps the phone's payment alone, and
  the merchant is told when the link was paid as well.
- **A device without the key** (the sharing stopped since, the owner's web app in till mode) shows
  the announced payment "being validated", and publishes nothing: the owner's account settles it as
  soon as it is open.
- **In the history**, paid and "off balance", its reference the Payment Link's (`plink_…`). No
  `team-sale-card` record: the link's final version is its trace.

## 3. What Stripe receives

From the phone, with the merchant's key: the location's name and address when the merchant
creates one (as typed in its form, filled in with the business's), connection tokens, and for each
payment its amount, currency, the sale's note as description and `metadata.source = sattle.me`.
Stripe's SDK reads the card and the phone's position (Stripe requires it while taking payments).
For each payment link that takes a card, its amount, currency, the sale's note (the invoice's
number), else the business's name, as the product's name, the note as description,
`metadata.source`, and the address the payer comes back to, with its random secret: never the link
itself nor its key. The payer gives Stripe their card on its page. Nothing else of the account, its
wallet or its customers.

## 4. Apple's requirements for Tap to Pay on iPhone

- The button "Tap to Pay on iPhone" (Apple's translation of its name, the `wave.3.right.circle`
  symbol, never Apple's logo) shows on the charge screen of every iPhone that can take bank cards,
  Stripe linked or not, never hidden, greyed nor disabled, even while the reader is prepared; its
  press says why when the sale cannot be paid by card. Without a link, its press on the owner's
  iPhone opens Settings › Payments › Bank card over the sale (the passkey first in till mode), whose
  back button returns to the sale; the passkey refused, it says Tap to Pay is not turned on yet and
  where to turn it on. On an employee's, it says the owner turns it on for the phone, and that the
  sale can be paid in bitcoin; the sale stays open. Android shows its button once linked,
  but on a phone Stripe refuses for good (§1).
- The reader is prepared at launch and each return to the foreground. Pressed meanwhile, the button
  shows "Preparing Tap to Pay on iPhone…" until Apple's screen comes, with the configuration's
  progress as Stripe's SDK reports it (`readerConfigurationProgress`); the settings' reader row
  shows it too. The iOS app declares its languages (`IOS_LOCALIZATIONS`): Apple's screens speak
  the device's language when the app does.
- Apple's terms are accepted by the owner only (`tosAcceptancePermitted`), at the reader's
  preparation or at a press of the button; an employee's phone says to ask the owner. Their status
  is read by Stripe's SDK from Apple, never kept by the app; iOS tells them not accepted by their
  native error codes (`APPLE_TERMS_ERRORS`).
- An outcome is told apart: approved, declined by the card's bank, or no card read before the
  reading screen timed out.
- A payment whose answer the app did not get (the merchant left it meanwhile), then told declined
  or never confirmed by Stripe, is told over the app until dismissed, with its amount and time, as
  soon as it is read again (`watchLeftBankCardRefusals`); its sale's screen, while it shows that
  payment, tells it instead.
- Apple's merchant education (`ProximityReaderDiscovery`, `modules/tap-to-pay-education`) shows
  once per device on the owner's iPhone, as soon as its reader first connects with a live key
  (Apple's terms accepted), and from the settings at any time.
- A digital receipt can be shared after an accepted or declined payment.
- An iOS app carries the entitlement only when its variant's grant covers its signing
  (`IOS_TAP_TO_PAY_GRANTS`, `IOS_SIGNING`, `app.config.ts`): Apple's development grant covers
  development provisioning profiles only, its publishing grant every profile. A build with the
  entitlement that the grant does not cover does not sign.

## 5. Outside the code

- Apple: request the Tap to Pay on iPhone entitlement for the App ID, then record its grant in
  `IOS_TAP_TO_PAY_GRANTS`. The staging App ID holds the development grant: the staging app is
  signed for development (`IOS_SIGNING`), by the staging deploy's own builds. Its credentials are
  secret file variables of the EAS environment preview (`scripts/staging-ios-credentials.js`): an
  Apple Development certificate (`STAGING_IOS_DEV_CERT`, `STAGING_IOS_DEV_CERT_PASSWORD`) and the
  development profiles of the app, with Tap to Pay on iPhone, and of its card extension
  (`STAGING_IOS_DEV_PROVISIONING_PROFILE`, `STAGING_IOS_DEV_CARD_EXTENSION_PROVISIONING_PROFILE`).
  Only the devices registered in those profiles install it, with iOS's Developer Mode on. Apple's
  publishing grant, after its review of the app (videos of the new user, existing user and checkout
  flows, and its checklist), lifts the development restriction (the App Store and TestFlight need
  it): the variant's grant then becomes `publishing`.
- Google Play: the Stripe SDK's permissions (location, Bluetooth, phone state) in the Data safety
  form.
- F-Droid: our F-Droid repository has the stores' build, Stripe's SDK included (`fdroid/`), and
  declares it in the app's anti-features. Bank cards need Google services on the phone: without
  them, Stripe refuses the device (§1, the phone's refusal).
- What needs a real device: Android's detection of a bank card held to the phone, Stripe's reading
  screens, Apple's terms and education.
