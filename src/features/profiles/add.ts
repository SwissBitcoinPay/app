import { lockTerminal } from "@/features/navigation/lock";
import { logFailure } from "@/lib/log/log";
import { accountSlotOf, type PendingStep } from "@/lib/profiles/registry-format";
import { addSlot, loadDeviceProfiles, updateDeviceProfiles } from "@/lib/profiles/registry";
import { activeSlot } from "@/lib/profiles/slots";
import { loadTerminalProfile } from "@/lib/terminal/profile";

import { assertMayRelaunch } from "./guards";
import { relaunchApp } from "./relaunch";

/*
 * "Add a profile": a team joined by its invitation, a card added to the device's account, or, on a
 * device without an account (an employee's phone), the account made or opened as on the welcome
 * screen. Each but a card of the account shown is set up in a new slot (src/lib/profiles/): the
 * slot is made, the step to take there noted (`pending`), and the app reloads in it, where the
 * launch takes the step (launch.ts). A device keeps one account: making or opening one is
 * offered only without one. Nothing starts while a reload would cut something short (guards.ts).
 */

/** What "Add a profile" offers. */
export type AddEntry = "join" | "addCard" | "logIn" | "boltCard" | "create";

/**
 * The entries of "Add a profile": the invitation always; a card for the device's account; without
 * an account, the account's own ways in instead (log in, a BoltCard's account, a new account).
 */
export function addEntriesOf(hasAccount: boolean): AddEntry[] {
  return hasAccount ? ["join", "addCard"] : ["join", "logIn", "boltCard", "create"];
}

/** The steps an entry takes in a new slot, and that slot's kind. */
const NEW_SLOT: Record<
  Exclude<AddEntry, "addCard">,
  { kind: "account" | "member"; pending: PendingStep }
> = {
  join: { kind: "member", pending: { kind: "join", url: "/join" } },
  logIn: { kind: "account", pending: { kind: "logIn" } },
  boltCard: { kind: "account", pending: { kind: "boltCard" } },
  create: { kind: "account", pending: { kind: "create" } }
};

/** The app leaves the slot shown: the account closes, then the app reloads in the new one. */
async function leaveForSlot(reason: string): Promise<void> {
  await lockTerminal().catch((error: unknown) => {
    logFailure("Disconnecting the wallet failed", error);
  });
  await relaunchApp(reason);
}

/**
 * The account's slot when it holds no account yet (left before its account was set up): the one
 * where the account's step is taken again, rather than a second account's slot. Null when none.
 */
async function emptyAccountSlot(): Promise<number | null> {
  const account = accountSlotOf(await loadDeviceProfiles());
  if (account === null) return null;
  return (await loadTerminalProfile(account)) ? null : account;
}

/**
 * Takes `entry` but "addCard" (addCardHere / openAccountForCard): a new slot of its kind with its
 * step (an account's slot left empty takes it instead), then the reload. Rejects with
 * RelaunchRefusedError (guards.ts), or TooManyProfilesError past MAX_PROFILE_SLOTS (registry.ts),
 * nothing changed.
 */
export async function addProfile(entry: Exclude<AddEntry, "addCard">): Promise<void> {
  assertMayRelaunch();
  const { kind, pending } = NEW_SLOT[entry];
  const empty = kind === "account" ? await emptyAccountSlot() : null;
  if (empty === null) await addSlot(kind, { pending });
  else {
    await updateDeviceProfiles((current) => ({
      ...current,
      previous: current.active.slot === empty ? current.previous : current.active,
      active: { slot: empty, cardId: null },
      pending,
      notice: undefined
    }));
  }
  await leaveForSlot("profile added");
}

/**
 * A team's link (`/join#…`) opened while the slot shown holds a profile: joined in a new slot,
 * the link taken up there once. Rejects as addProfile.
 */
export async function joinInNewSlot(url: string): Promise<void> {
  assertMayRelaunch();
  await addSlot("member", { pending: { kind: "join", url } });
  await leaveForSlot("profile added");
}

/**
 * Where "Add a card" leads: the card's pairing here when the account's slot is the one shown;
 * else the app reloads in the account's slot, which takes the step there ("reload"); "noAccount"
 * when the device keeps none (the BoltCard's account then: addProfile("boltCard")). Rejects with
 * RelaunchRefusedError when a reload would cut something short (guards.ts), nothing changed.
 */
export async function addCardFrom(
  step: Extract<PendingStep, { kind: "addCard" | "printedCard" }> = { kind: "addCard" }
): Promise<"here" | "reload" | "noAccount"> {
  const profiles = await loadDeviceProfiles();
  const account = accountSlotOf(profiles);
  if (account === null) return "noAccount";
  if (account === activeSlot()) return "here";
  assertMayRelaunch();
  await updateDeviceProfiles((current) => ({
    ...current,
    previous: current.active,
    active: { slot: account, cardId: null },
    pending: step
  }));
  await leaveForSlot("card added from another profile");
  return "reload";
}
