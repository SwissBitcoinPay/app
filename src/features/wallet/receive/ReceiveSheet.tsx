import * as Clipboard from "expo-clipboard";
import { useTranslation } from "react-i18next";
import { Platform, View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { CodePlate } from "@/components/ui/CodePlate";
import { Sheet } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { logFailure } from "@/lib/log/log";
import { shareWithSystem } from "@/lib/system-ui";
import { makeStyles, sans, space, type } from "@/theme";

/** A permanent address's code (25 modules of 8 px), as a card's in its "Top up". */
const CODE_SIZE = 200;
/** On a desktop (a plate of 204 px, its quiet zone of 18 kept). */
const DESKTOP_CODE_SIZE = 168;

/**
 * "Receive", from the wallet's balance: the owner's Lightning address, as this device's point of
 * sale holds it (no network: offline and while syncing too), its code (the address alone, as a
 * card's), the address in full, selectable, and what it is for. On a phone, "Copy" and "Share"
 * side by side, "Copy" alone in a browser without a share sheet; on a desktop, "Copy the address"
 * alone. "Discreet" leaves it shown: an address, no amount.
 */
export function ReceiveSheet({
  visible,
  onClose,
  address
}: {
  visible: boolean;
  onClose: () => void;
  address: string;
}) {
  const { t } = useTranslation();
  return (
    <Sheet
      title={t("wallet.receive.title")}
      closeLabel={t("wallet.receive.close")}
      visible={visible}
      onClose={onClose}
      testID="wallet-receive"
    >
      <ReceiveContent address={address} />
    </Sheet>
  );
}

function ReceiveContent({ address }: { address: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const copy = useCopy();
  return (
    <View style={[styles.content, !desktop && styles.contentMobile]}>
      <View style={[styles.code, desktop && styles.codeDesktop]}>
        <CodePlate
          value={address}
          size={desktop ? DESKTOP_CODE_SIZE : CODE_SIZE}
          testID="wallet-receive-code"
        />
        <Text
          selectable
          style={[styles.address, desktop && styles.addressDesktop]}
          testID="wallet-receive-address"
        >
          {address}
        </Text>
        <Text style={[styles.note, desktop && styles.noteDesktop]}>{t("wallet.receive.note")}</Text>
      </View>
      {desktop ? (
        <Button
          variant="secondary"
          size="sm"
          icon="copy"
          fullWidth={false}
          style={styles.centred}
          onPress={() => copy(address)}
          testID="wallet-receive-copy"
        >
          {t("wallet.receive.copyAddress")}
        </Button>
      ) : (
        <View style={styles.pair}>
          <View style={styles.half}>
            <Button
              variant="secondary"
              size="md"
              icon="copy"
              onPress={() => copy(address)}
              testID="wallet-receive-copy"
            >
              {t("wallet.receive.copy")}
            </Button>
          </View>
          {canShare() ? (
            <View style={styles.half}>
              <Button
                variant="secondary"
                size="md"
                icon="share-nodes"
                onPress={() => share(address)}
                testID="wallet-receive-share"
              >
                {t("wallet.receive.share")}
              </Button>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

/** Copies `text`, said by a notification over the panel. */
function useCopy(): (text: string) => void {
  const { t } = useTranslation();
  const { notify } = useNotifications();
  return (text) => {
    const fail = () =>
      notify({ tone: "error", title: t("wallet.receive.copyFailed"), key: "wallet-receive" });
    Clipboard.setStringAsync(text).then(
      (copied) =>
        copied
          ? notify({ tone: "success", title: t("wallet.receive.copied"), key: "wallet-receive" })
          : fail(),
      fail
    );
  };
}

/** Whether a share sheet opens here: in the apps, and in a browser that has one. */
function canShare(): boolean {
  return (
    Platform.OS !== "web" ||
    (typeof navigator !== "undefined" && typeof navigator.share === "function")
  );
}

/** Opens the system's share sheet with `text`, within the tap (a browser asks a gesture). */
function share(text: string): void {
  shareWithSystem({ message: text }).catch((error: unknown) => {
    // Dismissed in a browser (a DOMException, not an Error in every browser): nothing to say.
    if ((error as { name?: unknown } | null)?.name === "AbortError") return;
    logFailure("Sharing the wallet's Lightning address failed", error);
  });
}

const useStyles = makeStyles(({ colors }) => ({
  content: { gap: space[5] },
  contentMobile: { gap: 14 },
  // 10 between the code, the address and the note; 12 on a desktop.
  code: { alignItems: "center", gap: 10 },
  codeDesktop: { gap: 12 },
  // In full, on two lines if it must: never cut.
  address: {
    ...sans(600),
    fontSize: type.prose,
    textAlign: "center",
    color: colors.text.primary
  },
  addressDesktop: { fontSize: type.body },
  note: {
    ...sans(500),
    maxWidth: 320,
    fontSize: type.caption,
    lineHeight: 18,
    textAlign: "center",
    color: colors.text.secondary
  },
  noteDesktop: { maxWidth: 360, fontSize: 13, lineHeight: 19 },
  pair: { flexDirection: "row", gap: 8 },
  half: { flex: 1 },
  centred: { alignSelf: "center" }
}));
