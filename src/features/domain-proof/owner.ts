import {
  getAccountSettings,
  getAccountTeamKeys,
  getAccountWalletId,
  whenAccountSynced
} from "@/features/account/session";
import {
  SettingsError,
  changeDomain,
  noteDomainProven
} from "@/features/settings/account-settings";
import { syncEmployeeAddresses } from "@/features/team/owner-addresses";
import { syncOnchainPool } from "@/features/terminal/onchain-pool";
import { checkDns, type DnsCheck } from "@/lib/domain-proof/dns";
import { parseDomain } from "@/lib/domain-proof/domain";
import { logFailure } from "@/lib/log/log";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { deriveLinkOwner } from "@/lib/team/keys";

import { recordDeviceDomain } from "./device-domain";
import { ensureClaim } from "./proof";

/*
 * "Verified domain" of "Settings › Identity", the owner's only: the domain is saved in the account's
 * settings, then its claim published (proof.ts), and the on-chain addresses handed out vouched for;
 * "Verify" reads its DNS record from the resolvers, as the payers' pages do. Removing it publishes
 * the claim's removal first: the payers' pages stop showing it even while its DNS record stays.
 */

/** The account's wallet id and link owner key (public half), null without an open account. */
function openBusiness(): { walletId: string; owner: string } | null {
  const team = getAccountTeamKeys();
  const walletId = getAccountWalletId();
  return team && walletId ? { walletId, owner: deriveLinkOwner(team).publicKey } : null;
}

/**
 * Saves `typed` as the business's domain (SettingsError "invalid" when parseDomain refuses it),
 * then, in the background, publishes its claim and vouches for the addresses handed out: those of
 * this device's point of sale and of the employees' and assistants' lots.
 */
export async function setDomain(typed: string): Promise<MerchantSettings> {
  const name = parseDomain(typed);
  if (name === null) throw new SettingsError("invalid", "Not a domain");
  const saved = await changeDomain(name);
  const business = openBusiness();
  if (business) {
    // Not proven yet: the point of sale shows nothing until a check finds its record.
    recordDeviceDomain(business.walletId, business.owner, name, null);
    void ensureClaim();
    void syncOnchainPool(business.walletId, { again: true });
    void syncEmployeeAddresses({ again: true });
  }
  return saved;
}

/**
 * Removes the business's domain: its claim's removal is published to a majority of the relays
 * first (SettingsError "unpublished" when it cannot be: nothing changes), then the settings saved.
 */
export async function removeDomain(): Promise<MerchantSettings> {
  const outcome = await ensureClaim({ domain: null });
  if (outcome !== "held") {
    throw new SettingsError("unpublished", "No majority of the relays took the claim's removal");
  }
  const saved = await changeDomain(null);
  const business = openBusiness();
  if (business) recordDeviceDomain(business.walletId, business.owner, null, null);
  return saved;
}

/**
 * What a check of the owner's domain gives: what the resolvers say (DnsCheck), or "relays" when
 * the record is there but the claim is not on a majority of the relays (the payers' pages could
 * not read it).
 */
export type OwnDomainCheck = DnsCheck | "relays";

/**
 * What the proof of the business's domain gives, as a payer's page would read it: the claim
 * brought in step (ensureClaim), then the DNS record read from the resolvers (OwnDomainCheck). A
 * proof found is recorded once in the settings (noteDomainProven), and this device's point of sale
 * follows (device-domain.ts). Null without a domain. Never rejects.
 */
export async function checkOwnDomain(): Promise<OwnDomainCheck | null> {
  try {
    await whenAccountSynced();
    const claim = await ensureClaim();
    const domain = getAccountSettings()?.domain ?? null;
    const business = openBusiness();
    if (!domain || !business) return null;
    const dns = await checkDns(domain.name, business.owner);
    const result: OwnDomainCheck = claim === "held" || dns === "absent" ? dns : "relays";
    recordDeviceDomain(
      business.walletId,
      business.owner,
      domain.name,
      result === "relays" ? "unknown" : result
    );
    if (result === "verified") {
      await noteDomainProven(domain.name).catch((error: unknown) => {
        logFailure("Recording the proof of the domain failed", error);
      });
    }
    return result;
  } catch (error) {
    logFailure("Checking the business's domain failed", error);
    return "unknown";
  }
}
