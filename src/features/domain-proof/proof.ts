import { DOMAIN_PROOF_TIMEOUT_MS } from "@/config/domain-proof";
import {
  getAccountSettings,
  getAccountTeamKeys,
  getAccountWalletId,
  whenAccountSynced
} from "@/features/account/session";
import { getTerminalProfile } from "@/features/terminal/profile-cache";
import { domainProofAuthor, domainProofAuthorSecret } from "@/lib/domain-proof/keys";
import {
  claimEvent,
  publishDomainRecord,
  readClaim,
  voucherEvent,
  vouchedAddresses,
  type DomainClaim
} from "@/lib/domain-proof/records";
import { logFailure } from "@/lib/log/log";
import { COPIES_AT_ONCE, copyEveryEvent } from "@/lib/nostr/pool";
import { RECORD_KIND } from "@/lib/nostr/record";
import { nowUnix } from "@/lib/rates/snapshot";
import { sameRelayList } from "@/lib/relays/list";
import { deriveLinkOwner, type TeamKeys } from "@/lib/team/keys";
import { ownerProfile } from "@/lib/terminal/model";

/*
 * The owner's side of the records of the proof of a domain (src/lib/domain-proof/records.ts), on
 * the account's relays: the claim, a copy of the settings' domain with the account's Lightning
 * address, published again whenever it differs from them (at each opening of the account, and
 * after a change of the domain); and a voucher of each on-chain address the owner hands out (its
 * point of sale's pool, its employees' and assistants' lots), while the account has a domain. None
 * for the integrations' lots: their orders are paid on the merchant's own site.
 */

/** Whether the claim on a majority of the account's relays is the account's as it is now. */
export type ClaimOutcome = "held" | "failed";

/** The claim being brought in step: a second call meanwhile waits for it, then checks again. */
let claiming: Promise<unknown> = Promise.resolve();

/**
 * Brings the claim on the account's relays in step with its settings (the domain, null when none)
 * and its Lightning address: read from a majority, published again, dated after the one read,
 * when it differs. A claim of a newer format is never written over. `domain`: the claim to
 * publish instead of the settings' (a removal, published before the settings change). Resolves
 * with "held" once a majority holds it as it should be, "failed" otherwise (no account open,
 * the relays out of reach). Never rejects.
 */
export function ensureClaim({ domain }: { domain?: string | null } = {}): Promise<ClaimOutcome> {
  const next = claiming.then(() => bringClaim(domain));
  claiming = next;
  return next;
}

async function bringClaim(domain: string | null | undefined): Promise<ClaimOutcome> {
  try {
    await whenAccountSynced();
    const team = getAccountTeamKeys();
    const settings = getAccountSettings();
    const profile = ownerProfile(await getTerminalProfile());
    if (
      !team ||
      !settings ||
      settings.signUp !== "done" ||
      !profile ||
      getAccountWalletId()?.toLowerCase() !== profile.walletId.toLowerCase()
    ) {
      return "failed";
    }
    const owner = deriveLinkOwner(team);
    const { relays } = settings;
    const read = await readClaim(owner.publicKey, relays);
    if (read.status === "unknown") return "failed";
    // A newer app's claim: never written over.
    if (read.newer) return domain === undefined ? "held" : "failed";
    const expected: DomainClaim = {
      domain: domain === undefined ? (settings.domain?.name ?? null) : domain,
      lightningAddress: profile.lightningAddress
    };
    const held =
      read.claim === null
        ? expected.domain === null
        : read.claim.domain === expected.domain &&
          read.claim.lightningAddress === expected.lightningAddress;
    if (held) return "held";
    const createdAt = Math.max(nowUnix(), (read.createdAt ?? 0) + 1);
    await publishDomainRecord(
      claimEvent(owner.secretKey, owner.publicKey, expected, createdAt),
      domainProofAuthorSecret(owner.secretKey),
      relays
    );
    return "held";
  } catch (error) {
    // The relays out of reach, or the account closed meanwhile (its keys wiped).
    logFailure("Publishing the claim of the business's domain failed", error);
    return "failed";
  }
}

/**
 * Vouches for the on-chain addresses `addresses` (lower case) the owner hands out, while the
 * account has a domain: those no majority of its relays holds a voucher of are published,
 * COPIES_AT_ONCE at a time, each to a majority. Never rejects: a failure is logged, and never
 * holds up the addresses' distribution (tried again at the next opening).
 */
export async function ensureVouchers(addresses: readonly string[]): Promise<void> {
  if (addresses.length === 0) return;
  try {
    const team = getAccountTeamKeys();
    const settings = getAccountSettings();
    if (!team || !settings?.domain) return;
    const owner = deriveLinkOwner(team);
    const { relays } = settings;
    const vouched = await vouchedAddresses(owner.publicKey, addresses, relays);
    if (!vouched) {
      logFailure("Reading the vouchers of the on-chain addresses failed");
      return;
    }
    const missing = [...new Set(addresses)].filter((address) => !vouched.has(address));
    const author = domainProofAuthorSecret(owner.secretKey);
    for (let start = 0; start < missing.length; start += COPIES_AT_ONCE) {
      await Promise.all(
        missing.slice(start, start + COPIES_AT_ONCE).map((address) =>
          publishDomainRecord(
            voucherEvent(owner.secretKey, owner.publicKey, address, nowUnix()),
            author,
            relays
          ).catch((error: unknown) => {
            logFailure("Publishing the voucher of an on-chain address failed", error);
          })
        )
      );
    }
  } catch (error) {
    // The account closed meanwhile (its keys wiped): vouched for at its next opening.
    logFailure("Vouching for the on-chain addresses failed", error);
  }
}

/**
 * Copies the claim and the vouchers of the account (`team`) from the relays `left` to `next`,
 * after a change of its relays (copyMovedRecords), each as it is (copyEveryEvent). Resolves with
 * whether a majority of `next` holds every one. Never rejects.
 */
export async function copyDomainProof(
  team: TeamKeys,
  left: readonly string[],
  next: readonly string[]
): Promise<boolean> {
  if (sameRelayList(left, next)) return true;
  try {
    const owner = deriveLinkOwner(team);
    const copied = await copyEveryEvent(
      { kinds: [RECORD_KIND], authors: [domainProofAuthor(owner.publicKey)] },
      {
        channel: "anonymous",
        relays: left,
        timeoutMs: DOMAIN_PROOF_TIMEOUT_MS,
        authKey: domainProofAuthorSecret(owner.secretKey)
      },
      next
    );
    if (!copied) logFailure("Copying the proof of the domain: not every record reached the relays");
    return copied;
  } catch (error) {
    logFailure("Copying the proof of the domain to the new relays failed", error);
    return false;
  }
}
