/**
 * Fake of the app's PasskeySignal module for Jest (modules/passkey-signal, the apps): the reports
 * it was given, in order (`passkeySignals`), and the prompts it showed to read a passkey's user
 * handle (`passkeyPrompts`). Each report is taken at once unless a test answers otherwise
 * (`answerPasskeySignals`: no such API on the OS, a refusal, no answer); each prompt is answered
 * by the passkey asked, with PASSKEY_USER_HANDLE, unless a test answers otherwise
 * (`answerPasskeyPrompts`: another passkey, no handle, dismissed, a failure).
 */

export type PasskeyReport = { rpId: string; userHandle: string; name: string };
export type PasskeyPrompt = { rpId: string; credentialId: string; challenge: string };
type PasskeyAnswer = { credentialId: string; userHandle?: string };

/** A fictitious user handle: the Breez SDK draws 16 random bytes. */
export const PASSKEY_USER_HANDLE = "8a7b6c5d4e3f20110213243546576879";

/** How the next reports answer; by default, taken. */
let answer: () => Promise<boolean> = async () => true;
/** How the next prompts answer; by default, the passkey asked, with PASSKEY_USER_HANDLE. */
let promptAnswer: (prompt: PasskeyPrompt) => Promise<PasskeyAnswer> = async (prompt) => ({
  credentialId: prompt.credentialId,
  userHandle: PASSKEY_USER_HANDLE
});
let supported = true;
let signals: PasskeyReport[] = [];
let prompts: PasskeyPrompt[] = [];

export const PasskeySignal = {
  isSupported: (): boolean => supported,
  signalCurrentUserDetails: (rpId: string, userHandle: string, name: string): Promise<boolean> => {
    signals.push({ rpId, userHandle, name });
    return answer();
  },
  readUserHandle: (
    rpId: string,
    credentialId: string,
    challenge: string
  ): Promise<PasskeyAnswer> => {
    const prompt = { rpId, credentialId, challenge };
    prompts.push(prompt);
    return promptAnswer(prompt);
  }
};

/** The reports given since the test started, in order. */
export function passkeySignals(): PasskeyReport[] {
  return [...signals];
}

/** The prompts shown since the test started, in order. */
export function passkeyPrompts(): PasskeyPrompt[] {
  return [...prompts];
}

/** How the reports answer from now on, until the test ends. */
export function answerPasskeySignals(next: () => Promise<boolean>): void {
  answer = next;
}

/** How the prompts answer from now on, until the test ends. */
export function answerPasskeyPrompts(
  next: (prompt: PasskeyPrompt) => Promise<PasskeyAnswer>
): void {
  promptAnswer = next;
}

/** A dismissed prompt, as the module rejects it. */
export function dismissedPrompt(): Error {
  return Object.assign(new Error("The passkey prompt was dismissed"), {
    code: "ERR_PASSKEY_CANCELLED"
  });
}

/** Whether the OS has the Signal API, from now on until the test ends (by default, it has). */
export function setPasskeySignalSupported(value: boolean): void {
  supported = value;
}

export function resetPasskeySignal(): void {
  signals = [];
  prompts = [];
  supported = true;
  answer = async () => true;
  promptAnswer = async (prompt) => ({
    credentialId: prompt.credentialId,
    userHandle: PASSKEY_USER_HANDLE
  });
}

/** Registers the module, as `requireOptionalNativeModule` finds a native one. */
export function installPasskeySignal(): void {
  globalThis.expo.modules.PasskeySignal = PasskeySignal;
}
