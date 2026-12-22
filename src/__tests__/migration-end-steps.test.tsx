import { render, screen, waitFor } from "@testing-library/react-native";

import i18n from "@/i18n";
import { freezeStep, historyStep, walletStep } from "@/features/migration/end-steps";
import { MigrationTimeline, type TimelineStep } from "@/features/migration/MigrationTimeline";
import type { LegacyTransferPhase } from "@/features/migration/useLegacyTransfer";

/*
 * The steps of "Your account is up to date" (end-steps.tsx) as each outcome says them, and the
 * timeline that draws them (MigrationTimeline.tsx). The screen's flow is migration-flow.test.tsx's.
 */

const t = i18n.t;
const LOCALE = { languageTag: "en-CH" };
const amount = (sats: bigint) => `${sats} sats`;

describe("the freeze's step", () => {
  it("says the money in a few words, never the Lightning address it went to", () => {
    const step = freezeStep(
      t,
      { phase: "done", lightningAddress: "sattleme02c6047f94@breez.tips", payout: "pending" },
      undefined
    );
    expect(step).toMatchObject({ state: "done", title: "Old account frozen" });
    expect(step.caption).toMatch(
      /^It no longer accepts payments\. The funds will be transferred to your new sattle\.me wallet by 0:00\sUTC at the latest\.$/
    );
    expect(step.caption).not.toMatch(/breez/);
  });

  it('offers "Try again" only when asked to and the freeze may be tried again', () => {
    const retry = () => undefined;
    expect(freezeStep(t, { phase: "failed", retry: true }, retry).actions).toBeTruthy();
    expect(freezeStep(t, { phase: "failed", retry: true }, undefined).actions).toBeUndefined();
    const lost = freezeStep(t, { phase: "failed", retry: false }, retry);
    expect(lost.actions).toBeUndefined();
    expect(lost).toMatchObject({ state: "error", title: "Old account not frozen" });
  });

  it("says a freeze the v2 server refused for this network, and offers to try it again", () => {
    const step = freezeStep(t, { phase: "failed", retry: true, blocked: true }, () => undefined);
    expect(step).toMatchObject({ state: "error", title: "Old account not frozen" });
    expect(step.caption).toMatch(
      /^Your old account could not be frozen: it still accepts payments\. Swiss\sBitcoin\sPay refuses the connection from your network\. Try from another network \(Wi-Fi, mobile data, no VPN\), or write to us at support@sattle\.me\.$/
    );
    expect(step.actions).toBeTruthy();
  });
});

describe("the history's step", () => {
  it("waits for the freeze, then runs as soon as the session is handed on", () => {
    expect(historyStep(t, { phase: "idle" }, { copy: "waiting", ...LOCALE })).toMatchObject({
      state: "pending",
      caption: "As soon as your old account is frozen."
    });
    expect(historyStep(t, { phase: "idle" }, { copy: "running", ...LOCALE })).toMatchObject({
      state: "running",
      title: "Copying your history…"
    });
  });

  it("counts the rows read, then those written, with a bar", () => {
    expect(
      historyStep(t, { phase: "running", step: "reading", rows: 1 }, { copy: "running", ...LOCALE })
        .caption
    ).toBe("1 movement read");
    const writing = historyStep(
      t,
      { phase: "running", step: "writing", copied: 840, total: 1392 },
      { copy: "running", ...LOCALE }
    );
    expect(writing.caption).toMatch(/^840\s\/\s1'392 movements$/);
    expect(writing.progress).toEqual({ now: 840, max: 1392 });
  });

  it("says a history without any movement copied, never nothing", () => {
    expect(historyStep(t, { phase: "done", rows: 0 }, { copy: "ended", ...LOCALE })).toMatchObject({
      state: "done",
      title: "History copied",
      caption: "No movement to copy."
    });
  });

  it('says a history not copied here, with no session to copy with, as "Settings" offers it', () => {
    const step = historyStep(t, { phase: "idle" }, { copy: "ended", ...LOCALE });
    expect(step).toMatchObject({ state: "warning", title: "History not copied" });
    expect(step.caption).toMatch(/Start it again from “Settings”/);
  });
});

describe("the v2 wallet's step", () => {
  const sent = {
    phase: "done" as const,
    outcome: {
      status: "sent" as const,
      txid: "a".repeat(64),
      outputSats: 49_000n,
      feeSats: 1_000n,
      waitingSats: 0n
    }
  };

  it("is none without a v2 wallet to speak of", () => {
    const none = { state: { phase: "idle" as const }, showTransfer: false, amount, ...LOCALE };
    expect(walletStep(t, { ...none, wordsNeeded: { status: "none" } }, {})).toBeNull();
    expect(walletStep(t, { ...none, wordsNeeded: null }, {})).toMatchObject({
      state: "running",
      title: "Checking your old wallet…"
    });
  });

  it("is done once sent, a warning while more is on its way to the old wallet", () => {
    const step = walletStep(
      t,
      { state: sent, wordsNeeded: null, showTransfer: true, amount, ...LOCALE },
      {}
    );
    expect(step).toMatchObject({
      state: "done",
      title: "49000 sats on its way to your new account"
    });
    const more = walletStep(
      t,
      {
        state: { ...sent, outcome: { ...sent.outcome, waitingSats: 5_000n } },
        wordsNeeded: null,
        showTransfer: true,
        amount,
        ...LOCALE
      },
      {}
    );
    expect(more?.state).toBe("warning");
    expect(more?.caption).toMatch(/Another 5000 sats is on its way to your old account/);
  });

  it("says the words erased from the phone after the transfer", () => {
    const step = walletStep(
      t,
      {
        state: { ...sent, outcome: { ...sent.outcome, erased: true } },
        wordsNeeded: null,
        showTransfer: true,
        amount,
        ...LOCALE
      },
      {}
    );
    expect(step?.caption).toMatch(/The 12 words were erased from this phone\.$/);
    const dust = walletStep(
      t,
      {
        state: {
          phase: "done",
          outcome: { status: "tooSmall", sats: 600n, waitingSats: 0n, erased: true }
        },
        wordsNeeded: null,
        showTransfer: true,
        amount,
        ...LOCALE
      },
      {}
    );
    expect(dust?.caption).toBe(
      "Your old wallet holds 600 sats, less than the fees to move it: it stays where it is. The 12 words were erased from this phone."
    );
  });

  it("waits for the owner's answer to the offer, then says the words erased without a transfer", () => {
    const idle = {
      state: { phase: "idle" as const },
      wordsNeeded: null,
      showTransfer: true,
      amount,
      ...LOCALE
    };
    expect(walletStep(t, idle, {})).toMatchObject({
      state: "running",
      title: "Old wallet"
    });
    expect(walletStep(t, { ...idle, skipped: "erasing" }, {})?.state).toBe("running");
    const erased = walletStep(t, { ...idle, skipped: "erased" }, { typeWords: () => undefined });
    expect(erased).toMatchObject({ state: "done", testID: "migration-transfer-skipped" });
    expect(erased?.actions).toBeTruthy();
    const failed = walletStep(t, { ...idle, skipped: "failed" }, {});
    expect(failed).toMatchObject({ state: "error", testID: "migration-transfer-erase-failed" });
    expect(failed?.actions).toBeUndefined();
    expect(
      walletStep(t, { ...idle, skipped: "failed" }, { eraseAgain: () => undefined })?.actions
    ).toBeTruthy();
  });

  it("says how far the look read past a few seconds, and the explorer's pause", () => {
    const running: Extract<LegacyTransferPhase, { phase: "running" }> = {
      phase: "running",
      read: 0,
      pause: null,
      long: false,
      now: 1_790_000_000_000
    };
    const step = (state: LegacyTransferPhase) =>
      walletStep(t, { state, wordsNeeded: null, showTransfer: true, amount, ...LOCALE }, {});
    expect(step(running)).toMatchObject({
      state: "running",
      title: "Moving your money…",
      caption: undefined,
      transfer: { pause: null },
      phase: "reading",
      testID: "migration-transfer-running"
    });
    expect(step({ ...running, long: true })?.caption).toBe(
      "This can take a few minutes. Keep the app open."
    );
    expect(step({ ...running, long: true, read: 1 })?.caption).toBe(
      "1 address read. This can take a few minutes. Keep the app open."
    );
    const pause = {
      since: running.now - 20_000,
      until: running.now + 100_500,
      reason: "refused" as const
    };
    expect(step({ ...running, read: 142, pause })).toMatchObject({
      state: "warning",
      icon: "clock-regular",
      // 100.5 s left, rounded up.
      title: "Resuming in 1:41",
      caption:
        "The service that reads your old wallet is very busy. Nothing has been sent. Keep the app open: reading resumes on its own.",
      transfer: { pause, now: running.now },
      phase: "paused"
    });
    // Silent: the same step, its own reason.
    expect(step({ ...running, pause: { ...pause, reason: "silent" } })).toMatchObject({
      state: "warning",
      title: "Resuming in 1:41",
      caption:
        "The service that reads your old wallet is not answering for now. Keep the app open: it tries again on its own."
    });
    // Never "Try again" while it runs.
    expect(step({ ...running, pause })?.actions).toBeUndefined();
  });

  it.each([
    [undefined, "The transfer did not go through. Check your connection and try again."],
    [
      "explorer",
      "The service that reads your old wallet is unavailable for now. Nothing has been sent. Try again in a few minutes."
    ],
    [
      "unconfirmed",
      "We could not confirm that your money was sent. Try again in a few minutes: if it already left, your old wallet will show as empty and the money will arrive in “Wallet”."
    ]
  ] as const)("says why the transfer failed (%s), and offers to try again", (reason, caption) => {
    const state = { phase: "done" as const, outcome: { status: "failed" as const, reason } };
    expect(
      walletStep(
        t,
        { state, wordsNeeded: null, showTransfer: true, amount, ...LOCALE },
        { retry: () => undefined }
      )
    ).toMatchObject({
      state: "error",
      caption,
      actions: expect.anything(),
      testID: "migration-transfer-failed"
    });
  });

  it("offers the words' screen only when asked to", () => {
    const funds = {
      state: { phase: "idle" as const },
      wordsNeeded: { status: "funds" as const, sats: 70_000n },
      showTransfer: false,
      amount,
      ...LOCALE
    };
    expect(walletStep(t, funds, {})?.actions).toBeUndefined();
    expect(walletStep(t, funds, { typeWords: () => undefined })?.actions).toBeTruthy();
  });
});

describe("MigrationTimeline", () => {
  const steps: TimelineStep[] = [
    { key: "a", state: "done", title: "Account created", caption: "Ready", testID: "step-a" },
    {
      key: "b",
      state: "running",
      title: "Copying…",
      caption: "840 / 1392",
      progress: { now: 840, max: 1392 },
      testID: "step-b"
    },
    { key: "c", state: "pending", title: "Next", testID: "step-c" }
  ];

  it("reads each step as its title and sentence, a counted one as a progress bar", async () => {
    await render(<MigrationTimeline steps={steps} />);
    expect(screen.getByLabelText("Account created. Ready")).toBeTruthy();
    const running = screen.getByLabelText("Copying…. 840 / 1392");
    expect(running.props.accessibilityRole).toBe("progressbar");
    expect(running.props.accessibilityValue).toEqual({ min: 0, max: 1392, now: 840 });
    // A pending step shows its number.
    expect(screen.getByTestId("step-c")).toHaveTextContent(/^3Next$/);
  });

  it("reads a transfer's step as a progress bar, a pause counted in seconds", async () => {
    const now = 1_790_000_000_000;
    const reading: TimelineStep = {
      key: "wallet",
      state: "running",
      title: "Moving your money…",
      transfer: { pause: null, now },
      phase: "reading"
    };
    const { rerender } = await render(<MigrationTimeline steps={[reading]} />);
    const step = () => screen.getByRole("progressbar");
    expect(step().props.accessibilityLabel).toBe("Moving your money…");
    expect(step().props.accessibilityValue).toBeUndefined();
    await rerender(
      <MigrationTimeline
        steps={[
          {
            ...reading,
            state: "warning",
            icon: "clock-regular",
            title: "Resuming in 0:30",
            caption: "Busy.",
            transfer: {
              pause: { since: now - 10_000, until: now + 30_000, reason: "refused" },
              now
            },
            phase: "paused"
          }
        ]}
      />
    );
    expect(step().props.accessibilityLabel).toBe("Resuming in 0:30. Busy.");
    expect(step().props.accessibilityValue).toEqual({ min: 0, max: 40, now: 10 });
    // Its words fade into the pause's.
    await waitFor(() => expect(screen.getByText("Resuming in 0:30")).toBeTruthy());
  });
});
