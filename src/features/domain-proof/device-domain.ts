import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { DEVICE_DOMAIN_MAX_AGE_MS, DEVICE_DOMAIN_REFRESH_MS } from "@/config/domain-proof";
import { getTerminalProfile } from "@/features/terminal/profile-cache";
import { checkDns, type DnsCheck } from "@/lib/domain-proof/dns";
import { readClaim } from "@/lib/domain-proof/records";
import { logFailure } from "@/lib/log/log";
import { currentRelays } from "@/lib/relays/current";
import { isCardHolderProfile, profileAccount, type TerminalProfile } from "@/lib/terminal/model";
import { loadRegistryRecord } from "@/lib/terminal/profile";

/*
 * The proof of the business's domain as this device last read it: the point of sale (the owner's
 * devices and the employees') shows the domain by its QR code while it holds. Read as a payer's
 * page reads it (src/lib/domain-proof/verify.ts), the voucher aside (the device shows its own
 * addresses): the claim of the business's link owner key (the registry record, model.ts) must name
 * this device's Lightning address, and the resolvers its DNS record. Kept in memory only, read
 * again at launch and back in the foreground, at most once per DEVICE_DOMAIN_REFRESH_MS; the
 * domain shows while its last proof is under DEVICE_DOMAIN_MAX_AGE_MS old (a resolver down for
 * a while does not hide it, a record removed does at the next read). Never stored: the owner's
 * settings and the payers' pages read it themselves.
 */

/** What this device knows of the proof of its business's domain. */
export type DeviceDomain = {
  /** The account it was read for (profileAccount: the wallet id, or an employee's team key). */
  account: string;
  /** The link owner key the proof was read for (the registry record's). */
  owner: string;
  /** The domain the claim names; null when none (no claim, removed, another Lightning address). */
  domain: string | null;
  /** The last answer of the resolvers for it; null before any (or without a domain). */
  dns: DnsCheck | null;
  /** When (ms) the resolvers last gave its record; null when never, or since they said absent. */
  verifiedAt: number | null;
  /** When (ms) it was last read, whatever came of it. */
  checkedAt: number;
};

let state: DeviceDomain | null = null;
const listeners = new Set<() => void>();

function publish(next: DeviceDomain | null): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What this device last read; null before any read. */
export function getDeviceDomain(): DeviceDomain | null {
  return state;
}

/**
 * Records what the owner's device found of its own domain (src/features/domain-proof/owner.ts):
 * the point of sale follows at once (its domain removed, verified, or its record gone).
 */
export function recordDeviceDomain(
  account: string,
  owner: string,
  domain: string | null,
  dns: DnsCheck | null
): void {
  const now = Date.now();
  const key = account.toLowerCase();
  const same = state?.account === key && state.owner === owner && state.domain === domain;
  const verifiedAt =
    domain === null || dns === "absent"
      ? null
      : dns === "verified"
        ? now
        : same
          ? (state?.verifiedAt ?? null)
          : null;
  publish({
    account: key,
    owner,
    domain,
    dns: domain === null ? null : dns,
    verifiedAt,
    checkedAt: now
  });
}

/** The business's link owner key and this device's Lightning address; null without both. */
async function deviceBusiness(
  profile: TerminalProfile | null
): Promise<{ account: string; owner: string; lightningAddress: string } | null> {
  if (!profile || isCardHolderProfile(profile)) return null;
  const account = profileAccount(profile).toLowerCase();
  const registry = await loadRegistryRecord();
  if (!registry || registry.account.toLowerCase() !== account) return null;
  return { account, owner: registry.owner, lightningAddress: profile.lightningAddress };
}

let reading: Promise<void> | null = null;

/**
 * Reads the proof again (see above), unless it was read less than DEVICE_DOMAIN_REFRESH_MS ago
 * (`force`: whatever its age). One read at a time. Never rejects.
 */
export function refreshDeviceDomain({ force = false }: { force?: boolean } = {}): Promise<void> {
  if (!force && state !== null && Date.now() - state.checkedAt < DEVICE_DOMAIN_REFRESH_MS) {
    return Promise.resolve();
  }
  reading ??= read().finally(() => {
    reading = null;
  });
  return reading;
}

async function read(): Promise<void> {
  try {
    const business = await deviceBusiness(await getTerminalProfile());
    if (!business) {
      publish(null);
      return;
    }
    const { account, owner, lightningAddress } = business;
    const claim = await readClaim(owner, currentRelays());
    // The relays did not answer: what was read before stays, its age counting on.
    if (claim.status === "unknown" || claim.newer) {
      if (state?.account === account && state.owner === owner) {
        publish({ ...state, checkedAt: Date.now() });
      }
      return;
    }
    const domain =
      claim.claim !== null && claim.claim.lightningAddress === lightningAddress
        ? claim.claim.domain
        : null;
    const dns = domain === null ? null : await checkDns(domain, owner);
    recordDeviceDomain(account, owner, domain, dns);
  } catch (error) {
    logFailure("Reading the proof of the business's domain failed", error);
  }
}

/** The domain the point of sale of `account` shows (see above), null when none. */
export function shownDomain(account: string, at: number = Date.now()): string | null {
  if (state === null || state.account !== account.toLowerCase()) return null;
  if (state.domain === null || state.verifiedAt === null) return null;
  return at - state.verifiedAt < DEVICE_DOMAIN_MAX_AGE_MS ? state.domain : null;
}

/**
 * The domain the point of sale of `account` shows by a QR code, as it was when the code's screen
 * opened: it never shows up, nor goes, while the screen stays.
 */
export function useShownDomain(account: string): string | null {
  const [domain] = useState(() => shownDomain(account));
  return domain;
}

/** What this device last read of the proof (the owner's settings show it), null before any. */
export function useDeviceDomain(): DeviceDomain | null {
  return useSyncExternalStore(subscribe, getDeviceDomain, getDeviceDomain);
}

/**
 * The app of a point of sale of `account` (the owner's devices, the employees'): the proof read at
 * launch, then back in the foreground (refreshDeviceDomain, at most once per
 * DEVICE_DOMAIN_REFRESH_MS). What was read for another account is read again at once.
 */
export function useDeviceDomainSync(account: string): void {
  useEffect(() => {
    void refreshDeviceDomain({ force: state !== null && state.account !== account.toLowerCase() });
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") void refreshDeviceDomain();
    });
    return () => subscription.remove();
  }, [account]);
}

/** Tests only: forgets what was read. */
export function resetDeviceDomain(): void {
  state = null;
  reading = null;
}
