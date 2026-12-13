import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useScrollToContentTop } from "@/components/layout/content-scroll";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

import type { SellFlow } from "./flow";

/*
 * "Log out of Mt Pelerin" outside "Sale settings", to log in with another number: "Change number"
 * under an IBAN another Mt Pelerin profile has (IbanTakenSwitch: "Sell › Add an account",
 * "Settings › Bank account", the sign-up's and "Create my merchant profile"'s bank step), and the
 * e-mail's step of the Mt Pelerin login of the settings and the sign-up (LogoutButton), in words:
 * never an icon alone. Each asks first with "Sale settings"' dialog (on every device of the
 * account). Confirmed, the dialog leaves first, as "Sale settings"' does; once it is out of sight,
 * the logout runs, its button waiting, then `onLoggedOut`. So the page under it changes (the
 * number, "Sell"'s or the login's, takes its place) only once the dialog is gone: never cut short
 * in its exit by its page leaving. And a panel opened then (the login) shows once the dialog is out
 * of sight, iOS presenting a Modal only from the one presented last.
 */

/**
 * The logout, confirmed by its dialog: `logout` resolves true once the session is forgotten, false
 * when it could not be (its failure said by its caller). `working` while it runs.
 */
function useConfirmedLogout(logout: () => Promise<boolean>, onLoggedOut?: () => void) {
  const [asking, setAsking] = useState(false);
  const [working, setWorking] = useState(false);
  // Confirmed: the logout runs once the dialog has left.
  const confirmed = useRef(false);
  return {
    asking,
    working,
    ask: () => setAsking(true),
    cancel: () => setAsking(false),
    confirm: () => {
      confirmed.current = true;
      setAsking(false);
    },
    hidden: async () => {
      if (!confirmed.current) return;
      confirmed.current = false;
      setWorking(true);
      const loggedOut = await logout();
      setWorking(false);
      if (loggedOut) onLoggedOut?.();
    }
  };
}

type Logout = ReturnType<typeof useConfirmedLogout>;

/** "Log out of Mt Pelerin?", "Sale settings"' own (SettingsPage.tsx). */
function LogoutDialog({ logout, confirmTestID }: { logout: Logout; confirmTestID: string }) {
  const { t } = useTranslation();
  return (
    <ConfirmDialog
      visible={logout.asking}
      title={t("sell.settings.logoutTitle")}
      body={t("sell.settings.logoutBody")}
      confirmLabel={t("sell.settings.logoutConfirm")}
      tone="destructive"
      cancelLabel={t("sell.settings.cancel")}
      onConfirm={logout.confirm}
      onCancel={logout.cancel}
      onHidden={() => void logout.hidden()}
      confirmTestID={confirmTestID}
    />
  );
}

/** `flow`'s logout, as `useConfirmedLogout` takes it: true once done (no failure kept). */
export function flowLogout(flow: SellFlow): () => Promise<boolean> {
  return async () => {
    await flow.logout();
    return flow.getState().failure === null;
  };
}

/**
 * The IBAN typed is another Mt Pelerin profile's ("Duplicate account"): Mt Pelerin's refusal in
 * full, in a red callout, and "Change number", which logs out (confirmed first) so that the
 * merchant logs in with the number of the profile that has it. No other sentence. Shown above the
 * form, whose button is at its bottom: the content scrolls back to its top as it appears, the
 * callout itself not animated.
 */
export function IbanTakenSwitch({
  logout,
  onLoggedOut,
  disabled = false
}: {
  logout: () => Promise<boolean>;
  /** Once logged out, the dialog gone: the login, where the screen does not lead back to it. */
  onLoggedOut?: () => void;
  /** While the form is saved. */
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const confirmed = useConfirmedLogout(logout, onLoggedOut);
  useScrollToContentTop();
  return (
    <>
      <Callout
        tone="error"
        action={
          <Button
            variant="secondary"
            size="sm"
            fullWidth={false}
            icon="arrow-right-from-bracket"
            disabled={disabled}
            loading={confirmed.working}
            onPress={confirmed.ask}
            testID="iban-taken-switch"
          >
            {t("sell.ibanTaken.switch")}
          </Button>
        }
        testID="iban-taken"
      >
        {t("sell.failures.ibanTaken")}
      </Callout>
      <LogoutDialog logout={confirmed} confirmTestID="iban-taken-switch-confirm" />
    </>
  );
}

/**
 * "Log out of Mt Pelerin", a text button under the step's own: confirmed first, then `flow`'s
 * logout, back to the number, so that a merchant logged in with another number than meant is
 * never held there.
 */
export function LogoutButton({
  flow,
  disabled = false
}: {
  flow: SellFlow;
  /** While the step's own call runs. */
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const confirmed = useConfirmedLogout(flowLogout(flow));
  return (
    <>
      <Button
        variant="text"
        size="md"
        disabled={disabled}
        loading={confirmed.working}
        onPress={confirmed.ask}
        testID="mtp-login-logout"
      >
        {t("sell.settings.logout")}
      </Button>
      <LogoutDialog logout={confirmed} confirmTestID="mtp-login-logout-confirm" />
    </>
  );
}
