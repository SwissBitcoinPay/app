import { useEffect, useRef, useState } from "react";

import { legacyWebWallet } from "@/lib/legacy-v2/store";

import {
  forgetMigrationWebWallet,
  keepMigrationWalletPassword,
  migrationWalletPassword
} from "./flow";
import type { LegacyTransferChoice } from "./LegacyTransferSheet";
import type { LegacyTransferPhase } from "./useLegacyTransfer";
import { openMigrationWebWallet, webWalletOffer, type WebWalletOffer } from "./web-wallet";
import type { WordsNeeded } from "./words-needed";

/**
 * The offer of the browser's wallet on "Your account is up to date" (done.tsx, web-wallet.ts), as
 * the transfer's panel shows it (LegacyTransferSheet.tsx, `browser`): read once as the screen opens
 * (`offer`, undefined meanwhile), then its answer. "Move" with the password kept closes the panel at
 * once and moves the money (`startFrom`: the step says it runs); with a password typed, the panel
 * stays while it is checked, says when it does not open the wallet, then closes. "Don't move",
 * confirmed, declines: the money stays, the 12 words still move it ("Type my 12 words"). The
 * browser's wallet and its password are forgotten once the money moved (or the transfer found
 * nothing to move), and at any end without a transfer; a failed transfer keeps them for "Try
 * again".
 */
export function useWebWalletOffer(
  state: LegacyTransferPhase,
  startFrom: (words: () => Promise<string[] | null>) => void
) {
  const [hasWallet] = useState(() => legacyWebWallet() !== null);
  const [offer, setOffer] = useState<WebWalletOffer | undefined>(
    hasWallet ? undefined : { status: "none" }
  );
  // Null once answered: the panel closed (a transfer started, or the offer declined).
  const [choice, setChoice] = useState<LegacyTransferChoice | null>("offer");
  // How the offer ended without a transfer: declined, or the password typed opened another
  // wallet's words (or none).
  const [ended, setEnded] = useState<"declined" | "mismatch" | null>(null);
  const [password, setPassword] = useState("");
  const [wrong, setWrong] = useState(false);
  const [checking, setChecking] = useState(false);
  // A ref: a double tap must not open the wallet twice before the re-render.
  const busy = useRef(false);

  useEffect(() => {
    if (!hasWallet) return;
    let live = true;
    void webWalletOffer().then((found) => {
      if (live) setOffer(found);
    });
    return () => {
      live = false;
    };
  }, [hasWallet]);

  // Its money moved (or nothing was there to move): nothing of it is kept.
  const settled =
    state.phase === "invalid" || (state.phase === "done" && state.outcome.status !== "failed");
  useEffect(() => {
    if (hasWallet && settled) forgetMigrationWebWallet();
  }, [hasWallet, settled]);

  /** The words of the browser's wallet, with the password kept; null when it no longer opens. */
  const openKept = async (): Promise<string[] | null> => {
    const kept = migrationWalletPassword();
    if (kept === null) return null;
    const opened = await openMigrationWebWallet(kept);
    return opened.status === "words" ? opened.words : null;
  };

  const transfer = async () => {
    if (busy.current || offer?.status !== "offer" || choice === null) return;
    if (offer.passwordKept) {
      setChoice(null);
      startFrom(openKept);
      return;
    }
    busy.current = true;
    setChecking(true);
    setWrong(false);
    try {
      const typed = password;
      const opened = await openMigrationWebWallet(typed);
      if (opened.status === "refused") {
        setWrong(true);
        return;
      }
      setPassword("");
      setChoice(null);
      if (opened.status !== "words") {
        forgetMigrationWebWallet();
        setEnded("mismatch");
        return;
      }
      // "Try again" opens it with this one.
      keepMigrationWalletPassword(typed);
      const { words } = opened;
      startFrom(() => Promise.resolve(words));
    } finally {
      busy.current = false;
      setChecking(false);
    }
  };

  const decline = () => {
    forgetMigrationWebWallet();
    setChoice(null);
    setEnded("declined");
  };

  const shown = offer?.status === "offer" && choice !== null;
  return {
    /** Whether the offer is still read, or awaits its answer: the screen's steps are not over. */
    pending: offer === undefined || (shown && state.phase === "idle"),
    /** The panel's place (LegacyTransferSheet's `choice`): null while hidden. */
    choice: shown ? choice : null,
    /** What it holds by the v2 server's index; null when not proven (or no offer). */
    sats: offer?.status === "offer" ? offer.sats : null,
    /** The password the panel asks, when the one kept does not open the wallet. */
    password:
      offer?.status === "offer" && !offer.passwordKept
        ? {
            value: password,
            onChange: (value: string) => {
              setPassword(value);
              setWrong(false);
            },
            wrong
          }
        : undefined,
    checking,
    transfer: () => void transfer(),
    confirmSkip: () => setChoice("confirmSkip"),
    back: () => setChoice("offer"),
    decline,
    /** "Try again" after a failed transfer: the password that opened it, once more. */
    retry: () => startFrom(openKept),
    /**
     * What the screen says of the v2 wallet's words (words-needed.ts) beside the offer: not yet
     * while the offer is read; once declined, the money it proved is still there to move with them,
     * even when the v2 server lists no wallet of the v2 app (a deposit wallet without a type).
     */
    wordsNeeded: (needed: WordsNeeded | null): WordsNeeded | null => {
      if (offer === undefined || needed === null) return null;
      if (ended !== "declined" || offer.status !== "offer" || !offer.passwordKept) return needed;
      if (needed.status !== "none") return needed;
      return offer.sats !== null ? { status: "funds", sats: offer.sats } : { status: "unknown" };
    }
  };
}
