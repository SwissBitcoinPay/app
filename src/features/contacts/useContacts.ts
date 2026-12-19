import { useCallback, useEffect, useRef, useState } from "react";

import type { Contact } from "@/lib/contacts/record";
import { logFailure } from "@/lib/log/log";

import { readContacts } from "./contacts";

/**
 * What "Send" shows of the contacts: never "none" unless a majority of the relays said so.
 * `loading`: not read yet. `unavailable`: no majority answered and nothing to show (a contact may
 * be missing). `ready`: the contacts read (some may be missing when `partial`).
 */
export type ContactsView =
  | { state: "loading" }
  | { state: "unavailable" }
  | { state: "ready"; contacts: Contact[]; partial: boolean; newerUnreadable: boolean };

/**
 * The contacts, read when "Send" opens and again at `retry`; `changed` applies a contact added,
 * changed or removed on this device at once. Not `enabled` (a card's "Withdraw"): never read.
 */
export function useContacts(enabled = true) {
  const [view, setView] = useState<ContactsView>({ state: "loading" });
  const seq = useRef(0);

  // Never sets the view before the read answers: the first is already "loading".
  const read = useCallback(() => {
    const at = ++seq.current;
    readContacts().then(
      ({ contacts, status, newerUnreadable }) => {
        if (at !== seq.current) return;
        setView(
          status === "read" || (status === "partial" && contacts.length > 0)
            ? { state: "ready", contacts, partial: status !== "read", newerUnreadable }
            : { state: "unavailable" }
        );
      },
      (error: unknown) => {
        if (at !== seq.current) return;
        logFailure("Reading the contacts failed", error);
        setView({ state: "unavailable" });
      }
    );
  }, []);

  useEffect(() => {
    if (!enabled) return;
    read();
    return () => {
      seq.current += 1;
    };
  }, [enabled, read]);

  /** "Retry": "loading" again, unless contacts show. */
  const retry = useCallback(() => {
    setView((shown) => (shown.state === "ready" ? shown : { state: "loading" }));
    read();
  }, [read]);

  const changed = useCallback((id: string, contact: Contact | null) => {
    setView((shown) => {
      if (shown.state !== "ready") return shown;
      const others = shown.contacts.filter((known) => known.id !== id);
      return { ...shown, contacts: contact ? [...others, contact] : others };
    });
  }, []);

  return { view, retry, changed };
}
