import type { RecoveryCheck } from "@/lib/settings/merchant";

/*
 * The yearly check of the recovery phrase:
 * once the owner's app has seen the account keep more than RECOVERY_CHECK_THRESHOLD (its wallet and
 * its cards, less the split's share still to sell; `aboveThresholdAt`), its owner types the 12
 * words back every year, whatever the account keeps afterwards: the employees' devices and the
 * integrations, which apply it, cannot read its balance. The account then has a deadline
 * (takingsSuspendedFrom): 30 days from the moment it was first seen so for words never checked, a
 * year after the last check otherwise, never fewer than 30 days ahead. From the deadline on, the
 * account takes no new payment (its points of sale, its employees' devices, its invoices, its
 * integrations: src/features/terminal/suspension.tsx), until its owner types the words back;
 * payments sent are never refused. The deadline is published ahead in the members' channels
 * (src/features/team/owner.ts), so that each of them stops on its own at that time. An account
 * never seen above the threshold has no deadline: never suspended. Pure: the times are the
 * caller's (Unix seconds), the state the account's settings'.
 */

/** 100 CHF, in centimes: what the account must keep for the yearly check to apply. */
export const RECOVERY_CHECK_THRESHOLD_CHF_MINOR = 10_000;

const DAY = 24 * 60 * 60;

/** The owner's notice before the deadline: 30 days, the banner's and the first reminder's. */
export const RECOVERY_CHECK_WINDOW = 30 * DAY;

/** How long a check holds: a year. */
export const RECOVERY_CHECK_INTERVAL = 365 * DAY;

/**
 * When the account takes no new payment any more, in Unix seconds; null for none (never seen
 * above the threshold). A first check due (`dueSince`): its 30 days. The words checked once the
 * account was seen above it: a year after that check.
 */
export function takingsSuspendedFrom(check: RecoveryCheck): number | null {
  if (check.dueSince !== null) return check.dueSince + RECOVERY_CHECK_WINDOW;
  if (check.verifiedAt !== null && check.aboveThresholdAt !== undefined) {
    return check.verifiedAt + RECOVERY_CHECK_INTERVAL;
  }
  return null;
}

/** Whether an account whose deadline is `suspendedFrom` (null: none) takes no new payment at `now`. */
export function isTakingsSuspended(suspendedFrom: number | null, now: number): boolean {
  return suspendedFrom !== null && now >= suspendedFrom;
}

/** An invoice or a payment not created: the account's takings are suspended. */
export class TakingsSuspendedError extends Error {
  constructor() {
    super("The account's takings are suspended until its owner checks the 12 words");
    this.name = "TakingsSuspendedError";
  }
}

/** Where the check of the words stands now. */
export type RecoveryCheckState =
  /** Nothing to do yet: no deadline, or more than 30 days before it. */
  | { kind: "none" }
  /** To be done before `endsAt`, the deadline. */
  | { kind: "due"; endsAt: number }
  /** Not done before `endedAt`: the account takes no new payment until it is. */
  | { kind: "overdue"; endedAt: number };

export function recoveryCheckState(check: RecoveryCheck, now: number): RecoveryCheckState {
  const deadline = takingsSuspendedFrom(check);
  if (deadline === null) return { kind: "none" };
  if (now >= deadline) return { kind: "overdue", endedAt: deadline };
  if (check.dueSince !== null || now >= deadline - RECOVERY_CHECK_WINDOW) {
    return { kind: "due", endsAt: deadline };
  }
  return { kind: "none" };
}

/** Whole days left before `endsAt`, the day under way counted: 30 on the first day, 1 on the last. */
export function daysLeft(endsAt: number, now: number): number {
  return Math.max(1, Math.ceil((endsAt - now) / DAY));
}

/**
 * The check to save once the account is seen keeping more than the threshold at `now`: the account
 * is marked (`aboveThresholdAt`), which gives it a deadline. Words never checked: a first check is
 * due, its 30 days from `now`. Words checked before the account was marked: their year holds when
 * it ends 30 days from `now` or later, else a check is due from `now` (never fewer than 30 days of
 * notice). Null when nothing changes: a check due already, or the account checked and marked (its
 * deadline is fixed: a check due set afterwards would move it).
 */
export function seenAboveThreshold(check: RecoveryCheck, now: number): RecoveryCheck | null {
  if (check.dueSince !== null) return null;
  if (check.verifiedAt === null) return { ...check, aboveThresholdAt: now, dueSince: now };
  if (check.aboveThresholdAt !== undefined) return null;
  const marked: RecoveryCheck = { ...check, aboveThresholdAt: now };
  return check.verifiedAt + RECOVERY_CHECK_INTERVAL - now >= RECOVERY_CHECK_WINDOW
    ? marked
    : { ...marked, dueSince: now };
}

/** A notification planned for the check (reminders.ts), at `at` (Unix seconds). */
export type RecoveryReminder = {
  kind: "start" | "week" | "eve" | "day";
  at: number;
};

/**
 * The notifications of the check still to come after `now`, before its deadline
 * (takingsSuspendedFrom): 30 days before it (the yearly check only: a first check's banner shows
 * as soon as it is due), 7 days before it, the day before and at the deadline itself (the takings
 * then suspended). None without a deadline.
 */
export function plannedReminders(check: RecoveryCheck, now: number): RecoveryReminder[] {
  const deadline = takingsSuspendedFrom(check);
  if (deadline === null) return [];
  const planned: RecoveryReminder[] = [
    ...(check.dueSince === null
      ? [{ kind: "start" as const, at: deadline - RECOVERY_CHECK_WINDOW }]
      : []),
    { kind: "week", at: deadline - 7 * DAY },
    { kind: "eve", at: deadline - DAY },
    { kind: "day", at: deadline }
  ];
  return planned.filter((reminder) => reminder.at > now);
}

/**
 * The check once its owner typed the 12 words back right at `now`: done, nothing due. The account
 * marked (or a check due, which marked it), the mark is kept (`aboveThresholdAt` = `now`): its next
 * deadline a year from now. Never marked: no deadline, the check is good practice only.
 */
export function verifiedCheck(check: RecoveryCheck, now: number): RecoveryCheck {
  return check.dueSince !== null || check.aboveThresholdAt !== undefined
    ? { verifiedAt: now, dueSince: null, aboveThresholdAt: now }
    : { verifiedAt: now, dueSince: null };
}
