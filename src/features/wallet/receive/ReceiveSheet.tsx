import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { CodePlate } from "@/components/ui/CodePlate";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Sheet } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import { isOnchainAvailable } from "@/config/onchain";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { usePos } from "@/features/terminal/pos";
import { formatSats } from "@/features/wallet/send/amount";
import { MAX_DEPOSIT_CLAIM_FEE_SATS } from "@/lib/breez/config";
import { logFailure } from "@/lib/log/log";
import { shareWithSystem } from "@/lib/system-ui";
import { makeStyles, mono, sans, space, type } from "@/theme";

import { refreshReceiveOnchain, useReceiveOnchain } from "./onchain-receive";

/** A permanent address's code (25 modules of 8 px), as a card's in its "Top up". */
const CODE_SIZE = 200;
/** On a desktop (a plate of 204 px, its quiet zone of 18 kept). */
const DESKTOP_CODE_SIZE = 168;

type Network = "lightning" | "onchain";

/**
 * "Receive", from the wallet's balance: "Lightning" first, the owner's Lightning address as this
 * device's point of sale holds it (no network: offline and while syncing too), its code (the
 * address alone, as a card's), the address in full, selectable, and what it is for. "On-chain" (a
 * build that takes on-chain payments, isOnchainAvailable): the owner's bitcoin address of this
 * device, one payment's (onchain-receive.ts), its code (`bitcoin:` and the address, as a card's),
 * the address in two halves on a phone. On a phone, "Copy" and "Share" side by side, "Copy" alone
 * in a browser without a share sheet; on a desktop, "Copy the address" alone. "Discreet" leaves it
 * shown: an address, no amount.
 */
export function ReceiveSheet({
  visible,
  onClose,
  address,
  walletId
}: {
  visible: boolean;
  onClose: () => void;
  /** The owner's Lightning address. */
  address: string;
  /** The owner's wallet, whose bitcoin address "On-chain" shows. */
  walletId: string;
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
      <ReceiveContent address={address} walletId={walletId} />
    </Sheet>
  );
}

function ReceiveContent({ address, walletId }: { address: string; walletId: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  // Lightning at each opening (the sheet's content is mounted afresh).
  const [network, setNetwork] = useState<Network>("lightning");
  return (
    <View style={[styles.content, !desktop && styles.contentMobile]}>
      {isOnchainAvailable() ? (
        <SegmentedControl<Network>
          label={t("wallet.receive.network")}
          options={[
            { value: "lightning", label: t("wallet.receive.lightning"), icon: "bolt" },
            { value: "onchain", label: t("wallet.receive.onchain"), icon: "bitcoin-sign" }
          ]}
          value={network}
          onChange={setNetwork}
          stretch
          testID="wallet-receive-network"
        />
      ) : null}
      {network === "lightning" ? (
        <LightningAddress address={address} desktop={desktop} />
      ) : (
        <OnchainAddress walletId={walletId} desktop={desktop} />
      )}
    </View>
  );
}

function LightningAddress({ address, desktop }: { address: string; desktop: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <>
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
      <Actions value={address} desktop={desktop} />
    </>
  );
}

/**
 * The bitcoin address, read again as it shows (an address paid since is never shown: the next
 * one comes); a spinner in the code's place meanwhile, "Copy" and "Share" disabled. None could be
 * taken (no address left yet, the explorer silent, offline): said, with "Try again".
 */
function OnchainAddress({ walletId, desktop }: { walletId: string; desktop: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePos();
  const { address, busy, failed } = useReceiveOnchain(walletId);
  // Read just now at the arrival on the wallet: not asked again.
  useEffect(() => {
    void refreshReceiveOnchain(walletId, { recheck: false });
  }, [walletId]);
  if (address === null && failed && !busy) {
    return (
      <>
        <Callout tone="error" testID="wallet-receive-onchain-failed">
          {t("wallet.receive.onchainFailed")}
        </Callout>
        <Button
          variant="secondary"
          size="md"
          onPress={() => void refreshReceiveOnchain(walletId)}
          testID="wallet-receive-onchain-retry"
        >
          {t("wallet.retry")}
        </Button>
      </>
    );
  }
  // In two lines on a phone: easier to check by halves (the SDK's taproot address, 62 characters).
  const half = address ? Math.ceil(address.length / 2) : 0;
  return (
    <>
      <View style={[styles.code, desktop && styles.codeDesktop]}>
        <CodePlate
          value={address ? `bitcoin:${address}` : null}
          size={desktop ? DESKTOP_CODE_SIZE : CODE_SIZE}
          testID="wallet-receive-onchain-code"
        />
        {address ? (
          <Text
            selectable
            accessibilityLabel={address}
            style={styles.bitcoin}
            testID="wallet-receive-onchain-address"
          >
            {desktop ? address : `${address.slice(0, half)}\n${address.slice(half)}`}
          </Text>
        ) : null}
        <Text style={[styles.note, desktop && styles.noteDesktop]}>
          {t("wallet.receive.onchainNote", {
            fee: formatSats(MAX_DEPOSIT_CLAIM_FEE_SATS, languageTag)
          })}
        </Text>
      </View>
      <Actions value={address} desktop={desktop} />
    </>
  );
}

/**
 * "Copy" and "Share" of `value` (null: not there yet, both disabled); on a desktop, "Copy the
 * address" alone, centred.
 */
function Actions({ value, desktop }: { value: string | null; desktop: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const copy = useCopy();
  if (desktop) {
    return (
      <Button
        variant="secondary"
        size="sm"
        icon="copy"
        fullWidth={false}
        style={styles.centred}
        disabled={value === null}
        onPress={() => {
          if (value !== null) copy(value);
        }}
        testID="wallet-receive-copy"
      >
        {t("wallet.receive.copyAddress")}
      </Button>
    );
  }
  return (
    <View style={styles.pair}>
      <View style={styles.half}>
        <Button
          variant="secondary"
          size="md"
          icon="copy"
          disabled={value === null}
          onPress={() => {
            if (value !== null) copy(value);
          }}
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
            disabled={value === null}
            onPress={() => {
              if (value !== null) share(value);
            }}
            testID="wallet-receive-share"
          >
            {t("wallet.receive.share")}
          </Button>
        </View>
      ) : null}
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
    logFailure("Sharing the wallet's address failed", error);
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
  // As a card's bitcoin address.
  bitcoin: {
    ...mono(500),
    fontSize: type.label,
    lineHeight: 20,
    textAlign: "center",
    color: colors.text.primary
  },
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
