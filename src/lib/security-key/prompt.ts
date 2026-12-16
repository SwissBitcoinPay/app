import type { SecurityKeyFailure } from "./failures";

/*
 * What the security key's panel shows (src/features/security-key/SecurityKeySheet.tsx), while a
 * ceremony on a key runs (security-key.ts): the panel answers through the functions below. One
 * ceremony at a time.
 */

/**
 * Why the key is asked: plugged when the user tapped; after the system's prompt gave no PRF
 * (`fallback`); after it found no password manager to save the account's passkey (`noProvider`);
 * after it offered no passkey of the app at a sign-in (`noPasskey`).
 */
export type SecurityKeyReason = "plugged" | "fallback" | "noProvider" | "noPasskey";

export type SecurityKeyStep =
  /** Waiting for a key, plugged or held against the phone; `notice`: why it is asked again. */
  | { step: "connect"; reason: SecurityKeyReason; notice: "keyMoved" | "uvInvalid" | null }
  /** A key found: its touch, or the finger on its sensor. */
  | { step: "touch" }
  /** The key's PIN; `retries` left after a wrong one (null: not told, or none wrong yet). */
  | { step: "pin"; wrong: boolean; retries: number | null }
  /** Several accounts of the app on the key: their passkeys' names. */
  | { step: "choose"; names: string[] }
  /**
   * It failed: shown until closed. `code`: what failed, for support (`ctap-27`), shown with the
   * failures the panel tells without a message of their own; null when unknown.
   */
  | { step: "failed"; failure: SecurityKeyFailure; code: string | null };

type Answer =
  | { kind: "pin"; pin: string }
  | { kind: "choice"; index: number }
  | { kind: "closed" }
  | { kind: "cancelled" };

let shown: SecurityKeyStep | null = null;
const listeners = new Set<() => void>();
let answerWaiting: ((answer: Answer) => void) | null = null;
let cancelWaiting: (() => void) | null = null;

function show(step: SecurityKeyStep | null): void {
  shown = step;
  for (const listener of listeners) listener();
}

export function subscribeSecurityKeyPrompt(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The step shown, if any. */
export function currentSecurityKeyStep(): SecurityKeyStep | null {
  return shown;
}

/** The panel's "Cancel": the ceremony stops, whatever its step. */
export function cancelSecurityKey(): void {
  answer({ kind: "cancelled" });
  cancelWaiting?.();
}

export function submitSecurityKeyPin(pin: string): void {
  answer({ kind: "pin", pin });
}

export function chooseSecurityKeyAccount(index: number): void {
  answer({ kind: "choice", index });
}

/** The failure read: the panel closes. */
export function closeSecurityKeyFailure(): void {
  answer({ kind: "closed" });
}

function answer(value: Answer): void {
  const waiting = answerWaiting;
  answerWaiting = null;
  waiting?.(value);
}

/** The panel of one ceremony: what it shows, and the user's answers. */
export type PromptSession = {
  show(step: SecurityKeyStep): void;
  /** Shows `step` and waits for the user's answer to it. */
  ask(step: SecurityKeyStep): Promise<Answer>;
  /** Settles when the user cancels, at any step. */
  cancelled: Promise<void>;
  close(): void;
};

export function openSecurityKeyPrompt(): PromptSession {
  let onCancel = () => {};
  const cancelled = new Promise<void>((resolve) => {
    onCancel = resolve;
  });
  cancelWaiting = onCancel;
  return {
    show,
    ask(step) {
      return new Promise<Answer>((resolve) => {
        answerWaiting = resolve;
        show(step);
      });
    },
    cancelled,
    close() {
      if (cancelWaiting === onCancel) cancelWaiting = null;
      answerWaiting = null;
      show(null);
    }
  };
}
