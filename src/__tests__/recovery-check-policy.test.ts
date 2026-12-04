import {
  RECOVERY_CHECK_INTERVAL,
  RECOVERY_CHECK_THRESHOLD_CHF_MINOR,
  RECOVERY_CHECK_WINDOW,
  daysLeft,
  isTakingsSuspended,
  plannedReminders,
  recoveryCheckState,
  seenAboveThreshold,
  takingsSuspendedFrom,
  verifiedCheck
} from "@/features/recovery-check/policy";
import type { RecoveryCheck } from "@/lib/settings/merchant";

/*
 * The check of the 12 words: an account the owner's app saw above 100 CHF has a deadline, 30 days
 * for a first check, a year after each check then; from it, the takings are suspended until the
 * words are checked. An account never seen so has none.
 */

const T = 1_795_000_000;
const DAY = 86_400;

describe("the threshold", () => {
  it("is 100 CHF", () => {
    expect(RECOVERY_CHECK_THRESHOLD_CHF_MINOR).toBe(10_000);
  });
});

describe("the deadline", () => {
  it("is none for an account never seen above the threshold, its words checked or not", () => {
    expect(takingsSuspendedFrom({ verifiedAt: null, dueSince: null })).toBeNull();
    expect(takingsSuspendedFrom({ verifiedAt: T, dueSince: null })).toBeNull();
    expect(recoveryCheckState({ verifiedAt: T, dueSince: null }, T + 10 * 365 * DAY)).toEqual({
      kind: "none"
    });
  });

  it("is 30 days after a first check became due", () => {
    const check = { verifiedAt: null, dueSince: T, aboveThresholdAt: T };

    expect(takingsSuspendedFrom(check)).toBe(T + RECOVERY_CHECK_WINDOW);
  });

  it("keeps the 30 days of a check due before this version, whatever its other dates", () => {
    // Due already (an older app's: checked once, seen above 1000 CHF a year later).
    const check = { verifiedAt: T - 400 * DAY, dueSince: T, aboveThresholdAt: T };

    expect(takingsSuspendedFrom(check)).toBe(T + RECOVERY_CHECK_WINDOW);
  });

  it("is a year after the last check of a marked account, whatever it keeps now", () => {
    const check = { verifiedAt: T, dueSince: null, aboveThresholdAt: T };

    expect(takingsSuspendedFrom(check)).toBe(T + RECOVERY_CHECK_INTERVAL);
    // Marked before that check (an older app's mark): the yearly check applies all the same.
    expect(takingsSuspendedFrom({ ...check, aboveThresholdAt: T - 50 * DAY })).toBe(
      T + RECOVERY_CHECK_INTERVAL
    );
  });
});

describe("the takings suspended", () => {
  it("from the deadline on, never before, never without one", () => {
    expect(isTakingsSuspended(T, T - 1)).toBe(false);
    expect(isTakingsSuspended(T, T)).toBe(true);
    expect(isTakingsSuspended(T, T + 1)).toBe(true);
    expect(isTakingsSuspended(null, T)).toBe(false);
  });
});

describe("the check's state", () => {
  const yearly: RecoveryCheck = { verifiedAt: T, dueSince: null, aboveThresholdAt: T };
  const deadline = T + RECOVERY_CHECK_INTERVAL;

  it("says nothing before 30 days ahead of a yearly deadline", () => {
    expect(recoveryCheckState(yearly, deadline - 31 * DAY)).toEqual({ kind: "none" });
    expect(recoveryCheckState(yearly, deadline - RECOVERY_CHECK_WINDOW - 1)).toEqual({
      kind: "none"
    });
  });

  it("is due from 30 days ahead, its days counted down", () => {
    const at30 = deadline - RECOVERY_CHECK_WINDOW;
    expect(recoveryCheckState(yearly, at30)).toEqual({ kind: "due", endsAt: deadline });
    expect(daysLeft(deadline, at30)).toBe(30);
    expect(recoveryCheckState(yearly, deadline - DAY)).toEqual({ kind: "due", endsAt: deadline });
    expect(daysLeft(deadline, deadline - DAY)).toBe(1);
    expect(recoveryCheckState(yearly, deadline - 1).kind).toBe("due");
  });

  it("is overdue from the deadline on", () => {
    expect(recoveryCheckState(yearly, deadline)).toEqual({ kind: "overdue", endedAt: deadline });
    expect(recoveryCheckState(yearly, deadline + DAY).kind).toBe("overdue");
  });

  it("is due as soon as a first check is, overdue 30 days later", () => {
    const first = { verifiedAt: null, dueSince: T, aboveThresholdAt: T };

    expect(recoveryCheckState(first, T)).toEqual({
      kind: "due",
      endsAt: T + RECOVERY_CHECK_WINDOW
    });
    expect(recoveryCheckState(first, T + RECOVERY_CHECK_WINDOW - 1).kind).toBe("due");
    expect(recoveryCheckState(first, T + RECOVERY_CHECK_WINDOW)).toEqual({
      kind: "overdue",
      endedAt: T + RECOVERY_CHECK_WINDOW
    });
  });

  it("is none again once the words are checked, early or late", () => {
    // Early: 3 months before the deadline. The next one is a year from then.
    const early = verifiedCheck(yearly, deadline - 90 * DAY);
    expect(takingsSuspendedFrom(early)).toBe(deadline - 90 * DAY + RECOVERY_CHECK_INTERVAL);
    expect(recoveryCheckState(early, deadline + DAY)).toEqual({ kind: "none" });
    // Late: the takings resume at once.
    const late = verifiedCheck(yearly, deadline + 10 * DAY);
    expect(recoveryCheckState(late, deadline + 10 * DAY)).toEqual({ kind: "none" });
    expect(isTakingsSuspended(takingsSuspendedFrom(late), deadline + 10 * DAY)).toBe(false);
  });
});

describe("the account seen above the threshold", () => {
  it("starts a first check of words never checked, its 30 days from then", () => {
    const seen = seenAboveThreshold({ verifiedAt: null, dueSince: null }, T);

    expect(seen).toEqual({ verifiedAt: null, dueSince: T, aboveThresholdAt: T });
    expect(takingsSuspendedFrom(seen!)).toBe(T + RECOVERY_CHECK_WINDOW);
  });

  it("marks words checked more than 30 days before their year ends, their year kept", () => {
    const checked = { verifiedAt: T, dueSince: null };

    const seen = seenAboveThreshold(checked, T + 200 * DAY);

    expect(seen).toEqual({ verifiedAt: T, dueSince: null, aboveThresholdAt: T + 200 * DAY });
    expect(takingsSuspendedFrom(seen!)).toBe(T + RECOVERY_CHECK_INTERVAL);
    // Exactly 30 days before: the year holds too.
    const edge = T + RECOVERY_CHECK_INTERVAL - RECOVERY_CHECK_WINDOW;
    expect(seenAboveThreshold(checked, edge)?.dueSince).toBeNull();
  });

  it("gives 30 days from then to words whose year ends sooner, or ended", () => {
    const checked = { verifiedAt: T, dueSince: null };
    const soon = T + RECOVERY_CHECK_INTERVAL - RECOVERY_CHECK_WINDOW + 1;

    const seen = seenAboveThreshold(checked, soon);

    expect(seen).toEqual({ verifiedAt: T, dueSince: soon, aboveThresholdAt: soon });
    expect(takingsSuspendedFrom(seen!)).toBe(soon + RECOVERY_CHECK_WINDOW);
    const late = T + 2 * RECOVERY_CHECK_INTERVAL;
    expect(takingsSuspendedFrom(seenAboveThreshold(checked, late)!)).toBe(
      late + RECOVERY_CHECK_WINDOW
    );
  });

  it("changes nothing once a check is due, or for an account checked and marked", () => {
    const due = { verifiedAt: null, dueSince: T, aboveThresholdAt: T };
    expect(seenAboveThreshold(due, T + 10 * DAY)).toBeNull();
    expect(seenAboveThreshold(due, T + 100 * DAY)).toBeNull();
    // Its deadline is fixed, even seen again within its last 30 days.
    const marked = { verifiedAt: T, dueSince: null, aboveThresholdAt: T };
    expect(seenAboveThreshold(marked, T + 20 * DAY)).toBeNull();
    expect(seenAboveThreshold(marked, T + RECOVERY_CHECK_INTERVAL - DAY)).toBeNull();
  });
});

describe("the words checked", () => {
  it("keep the mark of an account due or marked: its next deadline a year later", () => {
    const due = { verifiedAt: null, dueSince: T, aboveThresholdAt: T };
    expect(verifiedCheck(due, T + DAY)).toEqual({
      verifiedAt: T + DAY,
      dueSince: null,
      aboveThresholdAt: T + DAY
    });
    const marked = { verifiedAt: T, dueSince: null, aboveThresholdAt: T };
    expect(takingsSuspendedFrom(verifiedCheck(marked, T + 300 * DAY))).toBe(
      T + 300 * DAY + RECOVERY_CHECK_INTERVAL
    );
  });

  it("give no deadline to an account never seen above the threshold", () => {
    const done = verifiedCheck({ verifiedAt: null, dueSince: null }, T);

    expect(done).toEqual({ verifiedAt: T, dueSince: null });
    expect(takingsSuspendedFrom(done)).toBeNull();
  });
});

describe("the check's notifications", () => {
  it("are 7 days before a first check's end, the day before and its end", () => {
    const end = T + RECOVERY_CHECK_WINDOW;
    const first = { verifiedAt: null, dueSince: T, aboveThresholdAt: T };

    expect(plannedReminders(first, T)).toEqual([
      { kind: "week", at: end - 7 * DAY },
      { kind: "eve", at: end - DAY },
      { kind: "day", at: end }
    ]);
    expect(plannedReminders(first, end - 3 * DAY)).toEqual([
      { kind: "eve", at: end - DAY },
      { kind: "day", at: end }
    ]);
    expect(plannedReminders(first, end)).toEqual([]);
  });

  it("are 30 days, 7 days and a day before a yearly deadline, and at it", () => {
    const deadline = T + RECOVERY_CHECK_INTERVAL;

    expect(plannedReminders({ verifiedAt: T, dueSince: null, aboveThresholdAt: T }, T)).toEqual([
      { kind: "start", at: deadline - RECOVERY_CHECK_WINDOW },
      { kind: "week", at: deadline - 7 * DAY },
      { kind: "eve", at: deadline - DAY },
      { kind: "day", at: deadline }
    ]);
  });

  it("are none without a deadline", () => {
    expect(plannedReminders({ verifiedAt: null, dueSince: null }, T)).toEqual([]);
    expect(plannedReminders({ verifiedAt: T, dueSince: null }, T)).toEqual([]);
  });

  it("follow the words checked: the next year's", () => {
    const first = seenAboveThreshold({ verifiedAt: null, dueSince: null }, T)!;
    const checked = verifiedCheck(first, T + 10 * DAY);

    expect(plannedReminders(checked, T + 10 * DAY)[0]).toEqual({
      kind: "start",
      at: T + 10 * DAY + RECOVERY_CHECK_INTERVAL - RECOVERY_CHECK_WINDOW
    });
  });
});
