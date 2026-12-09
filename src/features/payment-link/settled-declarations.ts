import { invoiceNetwork } from "@/features/terminal/invoice";
import type { Settlement } from "@/features/terminal/useSale";
import { logFailure } from "@/lib/log/log";
import type { NostrKeys } from "@/lib/nostr/keys";
import { ONCHAIN_PAYMENT_DECLARATIONS } from "@/lib/registry/onchain-payments";
import { copyDeclarations, sumCopies } from "@/lib/registry/registry";
import { currentRelays } from "@/lib/relays/current";
import { sameRelayList } from "@/lib/relays/list";
import { deriveRegistryReader, type TeamKeys } from "@/lib/team/keys";

/*
 * A payment link's payer's page declares its invoices in the business's registry on the relays its
 * URL names (useSharedInvoice.ts), where the link lives whatever the account's list. "Wallet"
 * reads the declarations on the account's list (readDeclarations): a link made before a change of
 * the account's relays, paid after the transition a change copies them for (declarations-copy.ts,
 * TRANSITION_SECONDS; an invoice sent lasts until its due date, months later), would leave its
 * payment's sale on the list left only. So the device that settles such a link copies them first.
 */

/**
 * The declarations of the payments that settled a sale of a link (`settlement`: its invoices'
 * payment hashes, the transactions that paid its address), copied as they are from the link's
 * relays to `to` (this device's: the account's list, or the business's on an employee's device),
 * before its final version is published (finalize.ts, owner-finals.ts). Nothing to copy when the
 * link lives on that list, or nothing paid it. The business's `registryKey` is the link's; with the
 * account open (`team`), its reading key too, wiped once copied (copyDeclarations). Resolves with
 * whether every declaration found is on a majority of `to`, each read having had a majority of the
 * link's relays: the final version waits otherwise, made again at the next round. Never rejects.
 */
export async function copySettledDeclarations(
  link: { registryKey: Uint8Array; relays: readonly string[] },
  settlement: Pick<Settlement, "lightning" | "onchain">,
  team: TeamKeys | null,
  to: readonly string[] = currentRelays()
): Promise<boolean> {
  const hashes = settlement.lightning.map(({ invoice }) =>
    invoice.decoded.paymentHash.toLowerCase()
  );
  const txids = settlement.onchain?.transactions.map(({ txid }) => txid) ?? [];
  if ((hashes.length === 0 && txids.length === 0) || sameRelayList(link.relays, to)) return true;
  let reader: NostrKeys | undefined;
  try {
    reader = team ? deriveRegistryReader(team) : undefined;
    const keys = () => ({ key: link.registryKey, ...(reader ? { reader } : {}) });
    const network = invoiceNetwork();
    const payments = await copyDeclarations(keys, hashes, network, link.relays, to);
    const deposits = await copyDeclarations(
      keys,
      txids,
      network,
      link.relays,
      to,
      undefined,
      ONCHAIN_PAYMENT_DECLARATIONS
    );
    const copy = sumCopies(payments, deposits);
    return copy.unread === 0 && copy.held === copy.found;
  } catch (error) {
    // The account closed meanwhile (its keys wiped): the next round copies them.
    logFailure("Copying a payment link's declarations failed", error);
    return false;
  } finally {
    reader?.secretKey.fill(0);
  }
}
