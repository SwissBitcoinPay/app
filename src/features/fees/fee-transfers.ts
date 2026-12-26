import { getAccountTeamKeys, getAccountWalletId } from "@/features/account/session";
import type { WalletPayment } from "@/lib/breez/types";
import { feeTransferOf } from "@/lib/fees/fee-id";
import { deriveFeeKey } from "@/lib/team/keys";

/**
 * `payments` of the wallet `walletId` without the transfers of its fees (feeTransferOf), which
 * nothing shows nor publishes: they are counted only where a wallet must have no payment pending.
 * All of them without an open account.
 */
export function withoutFeeTransfers<T extends Pick<WalletPayment, "id" | "direction" | "network">>(
  payments: readonly T[],
  walletId: string | null = getAccountWalletId()
): T[] {
  const team = getAccountTeamKeys();
  if (team === null || walletId === null) return [...payments];
  const key = deriveFeeKey(team);
  return payments.filter((payment) => feeTransferOf(key, walletId, payment) === null);
}
