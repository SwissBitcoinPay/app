import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { Callout } from "@/components/ui/Callout";
import { ErrorMessage } from "@/components/ui/ErrorMessage";

import { accountFailureNotice, type AccountFailure } from "./usePasskeyAccount";

/**
 * The failure of the passkey's flow (usePasskeyAccount), above the action that caused it: the
 * welcome screen's and the migration's. A message, or, for a passkey created by a password
 * manager without PRF (`createdUnusable`), a callout titled with the problem, then what to do and
 * the passkey to delete, the box as wide as the column. The same callout for no password manager
 * to save the passkey (`noProvider`): how to get one, then the security key.
 */
export function AccountFailureMessage({
  failure,
  passkeyName,
  testID
}: {
  failure: AccountFailure;
  passkeyName: string | null;
  testID?: string;
}) {
  const { t } = useTranslation();
  const { title, text } = accountFailureNotice(failure, t, { passkeyName });
  if (title === null) return <ErrorMessage testID={testID}>{text}</ErrorMessage>;
  return (
    <View style={styles.wide}>
      <Callout tone="error" title={title} rich alert testID={testID}>
        {text}
      </Callout>
    </View>
  );
}

// The welcome screen's failures sit in a column whose items keep their own width (its "Open with
// my 12 words" button).
const styles = StyleSheet.create({ wide: { alignSelf: "stretch" } });
