import { Platform } from "react-native";

import { logFailure } from "@/lib/log/log";
import { withCardPause } from "@/lib/system-ui";
import { within } from "@/lib/within";

import { BankCardDetected } from "./bank-card";
import { lnurlFromRecords, type RawRecord } from "./ndef";

type NfcModule = typeof import("react-native-nfc-manager");

/** Required lazily: a build without the native module (Jest, an old binary) must not crash. */
function loadNfc(): NfcModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy on purpose, see above
    return require("react-native-nfc-manager") as NfcModule;
  } catch {
    return null;
  }
}

/**
 * How the point of sale can read a BoltCard on this device:
 * - `auto`: it listens while an invoice is shown (Android, NFC on);
 * - `tap`: a tap opens the system's reading sheet first (iOS: Core NFC only reads in a session);
 * - `none`: no NFC reader (or NFC off on Android): the BoltCard line is not shown.
 * Same API on the web: boltcard.web.ts.
 */
export type CardReading = "auto" | "tap" | "none";

let started: Promise<boolean> | null = null;

async function start(nfc: NfcModule): Promise<boolean> {
  started ??= (async () => {
    try {
      if (!(await nfc.default.isSupported())) return false;
      await nfc.default.start();
      return true;
    } catch {
      return false;
    }
  })();
  return started;
}

export async function getCardReading(): Promise<CardReading> {
  const nfc = loadNfc();
  if (!nfc || !(await start(nfc))) return "none";
  if (Platform.OS === "ios") return "tap";
  try {
    return (await nfc.default.isEnabled()) ? "auto" : "none";
  } catch {
    return "none";
  }
}

/** Thrown when a reading is cancelled by `CardRead.cancel`. */
class CardReadCancelled extends Error {
  constructor() {
    super("Cancelled");
    this.name = "CardReadCancelled";
  }
}

/** Whether a reading ended because it was cancelled: by `cancel`, or by closing the iOS sheet. */
export function isReadCancelled(error: unknown): boolean {
  if (error instanceof CardReadCancelled) return true;
  const nfc = loadNfc();
  return nfc !== null && error instanceof nfc.NfcError.UserCancel;
}

/**
 * How long the end of a request may take before the app goes on without it. react-native-nfc-manager
 * 4.2.0 ends one on iOS once Core NFC tells its session closed (`didInvalidateWithError`), which
 * Apple does not document for a session the app closes; on Android, a second after the request
 * (`delayMsAndroid`). Past this, a session Core NFC never said closed holds no later one: its next
 * request fails ("Duplicated registration") instead of waiting forever.
 */
export const NFC_CLOSE_WAIT_MS = 10_000;

/** Once `ending` (a request's end, or its sheet's) settled, or NFC_CLOSE_WAIT_MS later. */
export async function untilClosed(ending: Promise<unknown>): Promise<void> {
  const settled = ending.then(
    () => true,
    () => true
  );
  if ((await within(settled, NFC_CLOSE_WAIT_MS)) === null) {
    logFailure("An NFC session did not close in time");
  }
}

/**
 * The end of the last reading's request. On Android, react-native-nfc-manager unregisters its tag
 * events a second after a request ends (`delayMsAndroid`): a reading started meanwhile would lose
 * them and never see a card, so it waits for this first. Not awaited by the reading that ends: its
 * card's LNURL is returned at once.
 */
let released: Promise<void> = Promise.resolve();

function release(nfc: NfcModule): void {
  // iOS refuses at once an end asked while another one waits (`cancel`, then the reading's own
  // end): the next reading waits for both.
  released = Promise.all([released, untilClosed(nfc.default.cancelTechnologyRequest())]).then(
    () => undefined
  );
}

export type CardRead = {
  /**
   * The card's LNURL, as written on it; rejects when the reading is cancelled or fails, or with
   * BankCardDetected (bank-card.ts) for a bank card (`bankCards`).
   */
  lnurl: Promise<string>;
  cancel: () => void;
};

/**
 * SELECT of the contactless payment directory, "2PAY.SYS.DDF01" (PPSE, EMV Book B): every
 * contactless bank card answers it with 9000, other ISO-DEP tags (transit cards, badges) with an
 * error (6A82, not found).
 */
const SELECT_PPSE = [
  0x00, 0xa4, 0x04, 0x00, 0x0e, 0x32, 0x50, 0x41, 0x59, 0x2e, 0x53, 0x59, 0x53, 0x2e, 0x44, 0x44,
  0x46, 0x30, 0x31, 0x00
];

/**
 * Whether the tag connected over ISO-DEP answers the payment directory's SELECT with 9000. Only
 * its status word is looked at: the directory's content (the card's applications) is not kept,
 * nor is anything else of the card read.
 */
async function answersPaymentDirectory(nfc: NfcModule): Promise<boolean> {
  try {
    const response = await nfc.default.isoDepHandler.transceive(SELECT_PPSE);
    return response.length >= 2 && response.at(-2) === 0x90 && response.at(-1) === 0x00;
  } catch {
    // Taken away, or not an ISO-DEP tag after all: not told apart from any other tag.
    return false;
  }
}

/** The point of sale's readings under way, for stopCardReading. */
const readings = new Set<CardRead>();

/**
 * Waits for one card and reads its LNURL-withdraw (NDEF). On iOS, `alertMessage` is the system
 * sheet's instruction.
 *
 * `bankCards` (Android, a Stripe link ready on the device): the request also takes ISO-DEP tags,
 * and one without NDEF that answers the payment directory's SELECT ends the reading with
 * BankCardDetected, for Stripe's reader to take it. A tag whose NDEF holds an LNURL is a BoltCard
 * either way: react-native-nfc-manager connects the first technology of the request a tag has,
 * NDEF before ISO-DEP. iOS reads bank cards with Tap to Pay on iPhone only, from its own button.
 */
export function readCard({
  alertMessage,
  bankCards = false
}: {
  alertMessage: string;
  bankCards?: boolean;
}): CardRead {
  const nfc = loadNfc();
  let cancelled = false;
  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    if (nfc) release(nfc);
  };
  const lnurl = (async () => {
    if (!nfc || !(await start(nfc))) throw new Error("NFC is not available");
    await released;
    // Cancelled meanwhile: no request may outlive the reading (one at a time, it would
    // take the next card).
    if (cancelled) throw new CardReadCancelled();
    const withBankCards = bankCards && Platform.OS === "android";
    // Android hands the card over in a new intent, which pauses the app (the library's foreground
    // dispatch): that pause only is not its holder leaving it (src/lib/system-ui.ts).
    return withCardPause(async () => {
      try {
        let connected: string | null;
        try {
          connected = await nfc.default.requestTechnology(
            withBankCards ? [nfc.NfcTech.Ndef, nfc.NfcTech.IsoDep] : nfc.NfcTech.Ndef,
            { alertMessage }
          );
        } catch (error) {
          // The request a cancel ended (UserCancel on Android) is the cancel's.
          if (cancelled) throw new CardReadCancelled();
          throw error;
        }
        if (cancelled) throw new CardReadCancelled();
        const tag = await nfc.default.getTag();
        const records: RawRecord[] = (tag?.ndefMessage ?? []).map((record) => ({
          tnf: record.tnf,
          type: record.type,
          payload: record.payload
        }));
        const found = lnurlFromRecords(records);
        if (found) return found;
        if (
          withBankCards &&
          connected === nfc.NfcTech.IsoDep &&
          records.length === 0 &&
          (await answersPaymentDirectory(nfc))
        ) {
          if (cancelled) throw new CardReadCancelled();
          throw new BankCardDetected();
        }
        throw new Error("Not a BoltCard");
      } finally {
        release(nfc);
      }
    });
  })();
  const read: CardRead = { lnurl, cancel };
  readings.add(read);
  const forget = () => {
    readings.delete(read);
  };
  void lnurl.then(forget, forget);
  return read;
}

/**
 * Cancels the point of sale's readings under way and resolves once their requests ended, as the
 * next reading waits for (`released`, NFC_CLOSE_WAIT_MS at most each): NFC is then free for
 * another reader, Stripe's, which takes the next card in its own activity.
 */
export async function stopCardReading(): Promise<void> {
  const ongoing = [...readings];
  for (const read of ongoing) read.cancel();
  await Promise.all(ongoing.map((read) => untilClosed(read.lnurl)));
  await released;
}
