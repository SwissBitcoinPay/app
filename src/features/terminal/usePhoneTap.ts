import { useEffect, useEffectEvent, useRef, useState } from "react";

import { logFailure } from "@/lib/log/log";
import { getCardReading } from "@/lib/nfc/boltcard";
import { offerInvoice, onInvoiceRead, phoneTapSupported, stopOffer } from "@/lib/nfc/phone-tap";

/**
 * What the payer's phone is told: not yet (`starting`: this phone still reads cards), to come
 * (`offered`), or to confirm (`read`: it has read the invoice).
 */
export type PhoneTapStep = "starting" | "offered" | "read";

/** How long the invoice shows as read before a phone is invited again: the payer may have given up. */
export const READ_SHOWN_MS = 20_000;

/**
 * The sale's invoice offered to the payer's phone held to this one (src/lib/nfc/phone-tap.ts), once
 * asked (`enter`) and until `leave`: for this sale only, never saved. `uri` is what it offers now,
 * always the invoice shown: null, nothing is offered but the mode stays, and the next one is
 * offered in turn. `onFailure`: it could not be offered, the cards are read again.
 *
 * `available`: whether this phone can (Android 15 and later, NFC on), null until known. `step`:
 * null while cards are read. `leave` resolves once this phone may read again, with whether the
 * invoice still shows.
 */
export function usePhoneTap(uri: string | null, onFailure: () => void) {
  const [available, setAvailable] = useState(() => (phoneTapSupported() ? null : false));
  useEffect(() => {
    if (available !== null) return;
    let live = true;
    void getCardReading().then((reading) => {
      if (live) setAvailable(reading === "auto");
    });
    return () => {
      live = false;
    };
  }, [available]);

  const [active, setActive] = useState(false);
  const [step, setStep] = useState<PhoneTapStep>("starting");
  // Adjusted while rendering: no phone is invited to an invoice not offered yet. With none to offer
  // (the sale paid, its screen leaving), the line keeps what it showed.
  const wanted = active ? uri : null;
  const [lastWanted, setLastWanted] = useState(wanted);
  if (wanted !== lastWanted) {
    setLastWanted(wanted);
    if (wanted !== null) setStep("starting");
  }

  const failed = useEffectEvent(onFailure);
  useEffect(() => {
    if (wanted === null) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopListening = onInvoiceRead(() => {
      setStep("read");
      clearTimeout(timer);
      timer = setTimeout(() => setStep("offered"), READ_SHOWN_MS);
    });
    offerInvoice(wanted).then(
      (offered) => {
        if (live && offered) setStep((current) => (current === "read" ? current : "offered"));
      },
      (error: unknown) => {
        logFailure("Offering the invoice to a phone failed", error);
        if (!live) return;
        setActive(false);
        failed();
      }
    );
    return () => {
      live = false;
      clearTimeout(timer);
      stopListening();
      void stopOffer();
    };
  }, [wanted]);

  const shown = useRef(false);
  useEffect(() => {
    shown.current = uri !== null;
    return () => {
      shown.current = false;
    };
  }, [uri]);

  return {
    available,
    step: active ? step : null,
    enter: () => setActive(true),
    leave: async (): Promise<boolean> => {
      await stopOffer();
      setActive(false);
      return shown.current;
    }
  };
}
