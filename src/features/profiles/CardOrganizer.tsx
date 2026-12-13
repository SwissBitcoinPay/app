import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { devicePasskeyOf } from "@/features/account/device-passkey";
import { OtherAccountError, seedHasBackupKey } from "@/features/account/session";
import { toUnlockFailure, unlockFailureMessage } from "@/features/account/usePasskeyAccount";
import type { CarouselCard } from "@/features/card/CardCarousel";
import { CardOrderSheet } from "@/features/card/CardOrderSheet";
import { cardLabel } from "@/features/card/card-label";
import {
  refreshCardStates,
  saveCardOrder,
  withCardAccess,
  withCardAccessOf,
  type CardAccess
} from "@/features/card/states";
import { useUnlocked } from "@/features/navigation/lock";
import { useShellUnlock } from "@/features/navigation/unlock-context";
import { useOptionalNotifications } from "@/features/notifications/NotificationsProvider";
import { useOptionalPos } from "@/features/terminal/pos";
import { signInWithPasskey } from "@/lib/breez/passkey";
import type { WalletSeed } from "@/lib/breez/types";
import { orderCards } from "@/lib/card/card-order";
import { isCardShown } from "@/lib/card/card-record";
import { logFailure } from "@/lib/log/log";
import { NewerRecordError } from "@/lib/nostr/record";
import { accountProfile, type AccountProfile } from "@/lib/terminal/model";

import { useAccountProfile } from "./account-profile";

/** Runs `run` with the account's card keys (states.ts), wiped after. */
type CardAccessRun = <T>(run: (access: CardAccess) => Promise<T>) => Promise<T>;

export type CardOrganizer = {
  /** "Organise" of the profiles' list, null where the device keeps no account. */
  organize: (() => void) | null;
  /** Whether "Organise" asks the passkey first: the account is not open here. */
  locked: boolean;
  /** "Card order", over the screens. */
  sheet: ReactNode;
};

/**
 * "Organise" of the profiles' list (ProfilesPanel.tsx): the account's cards in the order its lines
 * show them (card-order.ts, saveCardOrder), in "Card order" (CardOrderSheet.tsx). The account's
 * profile shown: the account opens, the passkey asked first when it is not (the shell's unlock).
 * An employee's profile shown: the account's passkey (its slot's profile, account-profile.ts)
 * opens the cards' keys for "Card order" alone, the account staying closed; its seed is dropped as
 * the sheet closes.
 */
export function useCardOrganizer(): CardOrganizer {
  const { t } = useTranslation();
  const notify = useOptionalNotifications()?.notify;
  const shell = useShellUnlock();
  const shown = accountProfile(useOptionalPos()?.profile ?? null);
  const stored = useAccountProfile();
  const account: AccountProfile | null = shown ?? stored ?? null;
  const unlocked = useUnlocked(shown?.walletId ?? "");
  // Asked while locked: read once the passkey opened the account.
  const asked = useRef(false);
  // An employee's profile shown: what the passkey gave, while "Card order" shows.
  const given = useRef<{ seed: WalletSeed; walletId: string } | null>(null);
  useEffect(
    () => () => {
      given.current = null;
    },
    []
  );
  const access: CardAccessRun = useCallback((run) => {
    const passkey = given.current;
    return passkey ? withCardAccessOf(passkey.seed, passkey.walletId, run) : withCardAccess(run);
  }, []);
  const [cards, setCards] = useState<CarouselCard[] | null>(null);
  const read = useCallback(() => {
    access(refreshCardStates).then(
      (refreshed) => {
        const order = orderCards(
          refreshed.states.filter(isCardShown).sort((a, b) => a.cardId.localeCompare(b.cardId)),
          refreshed.order
        );
        setCards(
          order.map((card) => ({
            card,
            label: cardLabel(card, t),
            status: null,
            paused: card.suspended
          }))
        );
      },
      (error: unknown) => {
        given.current = null;
        logFailure("Reading the cards to order failed", error);
      }
    );
  }, [access, t]);
  useEffect(() => {
    if (!unlocked || !asked.current) return;
    asked.current = false;
    read();
  }, [unlocked, read]);
  // The prompt closed without opening the account (dismissed, failed): nothing asked any more.
  const unlocking = shell?.unlocking ?? false;
  const wasUnlocking = useRef(false);
  useEffect(() => {
    if (wasUnlocking.current && !unlocking && !unlocked) asked.current = false;
    wasUnlocking.current = unlocking;
  }, [unlocking, unlocked]);
  if (!account || !notify || (shown && !shell)) {
    return { organize: null, locked: false, sheet: null };
  }

  /** An employee's profile shown: the account's passkey, checked, then its cards read. */
  const openWithPasskey = async (profile: AccountProfile) => {
    try {
      const { seed } = await signInWithPasskey(await devicePasskeyOf(profile.walletId));
      // Another account's passkey opens nothing of this one's (as a card's payment, payment.ts).
      if (!seedHasBackupKey(seed, profile.backupKey)) throw new OtherAccountError();
      given.current = { seed, walletId: profile.walletId };
      read();
    } catch (error) {
      const failure = toUnlockFailure(error);
      // A dismissed prompt: nothing to say, nothing done.
      if (!failure) return;
      logFailure("Opening the cards' order failed", error);
      notify({
        tone: "error",
        title: t("navigation.lock.failedTitle"),
        body: unlockFailureMessage(failure, t),
        key: "card-order"
      });
    }
  };
  const save = async (ids: string[]): Promise<boolean> => {
    if (!cards) return false;
    const byId = new Map(cards.map(({ card }) => [card.cardId, card]));
    const order = ids
      .map((id) => byId.get(id))
      .filter((card) => card !== undefined)
      .map(({ cardId, walletGeneration }) => ({ cardId, walletGeneration }));
    if (order.length === 0) return false;
    try {
      await access((keys) => saveCardOrder(keys, order));
      notify({ tone: "success", title: t("cards.order.saved"), key: "card-order" });
      return true;
    } catch (error) {
      logFailure("Saving the cards' order failed", error);
      notify({
        tone: "error",
        title: t("cards.order.failedTitle"),
        body: t(error instanceof NewerRecordError ? "cards.order.newer" : "cards.order.unsaved"),
        key: "card-order"
      });
      return false;
    }
  };
  return {
    organize: () => {
      if (!shown) void openWithPasskey(account);
      else if (unlocked) read();
      else {
        asked.current = true;
        shell!.unlock(null);
      }
    },
    locked: shown ? !unlocked : true,
    sheet: (
      <CardOrderSheet
        visible={cards !== null}
        cards={cards ?? []}
        onSave={save}
        onClose={() => {
          given.current = null;
          setCards(null);
        }}
      />
    )
  };
}
