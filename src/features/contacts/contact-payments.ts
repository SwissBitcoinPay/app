import { CONTACT_PAYMENT_RETRY_MS } from "@/config/contacts";
import { majority } from "@/config/registry";
import { openTeam } from "@/features/team/owner";
import {
  contactPaymentEvent,
  contactPaymentsFilter,
  fetchContactPayments,
  type ContactPayment
} from "@/lib/contacts/payment-record";
import { logFailure } from "@/lib/log/log";
import { copyEveryEvent, publishAgainToQuorum, type RelayCall } from "@/lib/nostr/pool";
import { sameRelayList } from "@/lib/relays/list";
import { deriveContactPaymentKeys, type TeamKeys } from "@/lib/team/keys";
import { TEAM_TIMEOUT_MS } from "@/lib/team/shared";

/*
 * The notes of the sendings made to a contact (src/lib/contacts/payment-record.ts) on the account's
 * relays: written as each payment left ("Send"), never delaying it; read by "Wallet" and "Export"
 * for the sendings they list; copied by a change of the account's relays (moved-records.ts) and
 * deleted with the account (account-erasure.ts).
 */

/** A call to `relays` as the notes' author: a relay gives and takes its events from it only. */
function notesCall(team: TeamKeys, relays: readonly string[], timeoutMs: number): RelayCall {
  return {
    relays,
    timeoutMs,
    channel: "account",
    authKey: () => deriveContactPaymentKeys(team).nostr.secretKey
  };
}

/**
 * Writes `note` to a majority of the open account's relays, in the background: published again
 * every CONTACT_PAYMENT_RETRY_MS while no majority took it, as long as the same account is open.
 * Never rejects nor waits: the payment it names left already.
 */
export function noteContactPayment(note: ContactPayment): void {
  let team: TeamKeys;
  try {
    team = openTeam().team;
  } catch {
    return;
  }
  const event = contactPaymentEvent(deriveContactPaymentKeys(team), note);
  const attempt = async () => {
    let relays: readonly string[];
    try {
      const open = openTeam();
      // Another account, or none: the note is not this one's to write.
      if (open.team !== team) return;
      relays = open.settings.relays;
    } catch {
      return;
    }
    const call = notesCall(team, relays, TEAM_TIMEOUT_MS.background);
    if (await publishAgainToQuorum(event, call, majority(relays.length))) return;
    logFailure("No majority of the relays took a sending's contact: published again later");
    setTimeout(() => void attempt(), CONTACT_PAYMENT_RETRY_MS);
  };
  void attempt();
}

/**
 * The notes of the payments `paymentIds`, by payment id, from the open account's relays.
 * `complete`: a majority of them answered, so a payment without a note has none written yet.
 * Rejects with TeamError "noAccount" without the open account.
 */
export async function readContactPayments(
  paymentIds: readonly string[]
): Promise<{ notes: ReadonlyMap<string, ContactPayment>; complete: boolean }> {
  const { team, settings } = openTeam();
  const read = await fetchContactPayments(
    deriveContactPaymentKeys(team),
    notesCall(team, settings.relays, TEAM_TIMEOUT_MS.background),
    paymentIds
  );
  return { notes: read.notes, complete: read.answered >= majority(settings.relays.length) };
}

/**
 * Copies the notes to the relays `next` after a change of the account's relays
 * (copyMovedRecords), each as it is (copyEveryEvent). Resolves with whether a majority of `next`
 * holds every note. Never rejects.
 */
export async function copyContactPayments(
  team: TeamKeys,
  before: readonly string[],
  next: readonly string[]
): Promise<boolean> {
  if (sameRelayList(before, next)) return true;
  try {
    const copied = await copyEveryEvent(
      contactPaymentsFilter(deriveContactPaymentKeys(team)),
      notesCall(team, before, TEAM_TIMEOUT_MS.background),
      next
    );
    if (!copied)
      logFailure("Copying the sendings' contacts: not every note reached the new relays");
    return copied;
  } catch (error) {
    // The account closed meanwhile (its team keys wiped): copied again at its next opening.
    logFailure("Copying the sendings' contacts to the new relays failed", error);
    return false;
  }
}
