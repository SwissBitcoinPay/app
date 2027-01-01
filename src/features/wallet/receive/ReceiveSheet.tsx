import * as Clipboard from "expo-clipboard";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, ScrollView, View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { CodePlate } from "@/components/ui/CodePlate";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Sheet } from "@/components/ui/Sheet";
import { SheetPages } from "@/components/ui/sheet-pages";
import { NotificationAmount } from "@/components/ui/Notification";
import { Text } from "@/components/ui/Text";
import { isOnchainAvailable } from "@/config/onchain";
import { KindIcon } from "@/features/contacts/kind";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { useOnchainWatch } from "@/features/onchain/useOnchainPayment";
import { usePosProfile } from "@/features/terminal/pos";
import { useAccountTakingsSuspended } from "@/features/terminal/suspension";
import { useWalletFormat } from "@/features/wallet/format";
import { PosterPage } from "@/features/wallet/poster/PosterPage";
import { formatSats } from "@/features/wallet/send/amount";
import { MAX_DEPOSIT_CLAIM_FEE_SATS } from "@/lib/breez/config";
import { watchWalletChanges } from "@/lib/breez/wallet";
import { logFailure } from "@/lib/log/log";
import { shareWithSystem } from "@/lib/system-ui";
import { makeStyles, mono, sans, space, type } from "@/theme";

import { refreshReceiveOnchain, useReceiveOnchain } from "./onchain-receive";
import { ReceiveFees } from "./ReceiveFees";
import { useReceiveSpark } from "./spark-receive";

/**
 * The codes, on a phone then on a desktop (their quiet zone of 18 px kept around): a Lightning
 * address's as a card's in its "Top up" (25 modules of 8 px), the longer addresses' smaller, so that
 * what a payment pays (ReceiveFees) holds under them.
 */
const CODE_SIZES = { lightning: [200, 168], onchain: [160, 168], spark: [132, 140] } as const;

/** The dialog's width while it shows the poster: the preview beside its settings. */
const POSTER_WIDTH = 720;

type Network = "lightning" | "onchain" | "spark";

/** A payment that reached one of the panel's addresses while it showed. */
type Received = { network: Network; sats: bigint };

/**
 * "Receive", from the wallet's balance: "Lightning" first, the owner's Lightning address as this
 * device's point of sale holds it (no network: offline and while syncing too), its code (the
 * address alone, as a card's), the address in full, selectable, and what it is for. "On-chain" (a
 * build that takes on-chain payments, isOnchainAvailable): the owner's bitcoin address of this
 * device, valid for life but replaced once paid (onchain-receive.ts), its code (`bitcoin:` and the address, as a card's),
 * the address in two halves. "Spark": the wallet's Spark address, permanent (spark-receive.ts), what
 * it does not take said before its code, the address in two halves too. A change of tab cross-fades
 * what is under the selector (SheetPages). On a phone, "Copy" and "Share" side by side, "Copy"
 * alone in a browser without a share sheet; on a desktop, "Copy the address" alone; what a payment
 * received there pays, under them (ReceiveFees.tsx). "Discreet"
 * leaves it shown: an address, no amount. While it shows, a payment received at any of them (the
 * wallet's, over Lightning or Spark; the explorer's watch of the bitcoin address) closes it, said
 * by a notification, its amount masked by "Discreet"; on-chain, the payment is recorded and the
 * next address taken (onchain-receive.ts). Under the three tabs, "Poster to print" leads to the
 * panel's second page (PosterPage.tsx), always of the Lightning address; a payment received there
 * is said alike, and the panel stays open. While the account's takings are suspended
 * (src/features/terminal/suspension.tsx), why, in place of them: no address shown, none taken, no
 * poster.
 */
export function ReceiveSheet({
  visible,
  onClose,
  address,
  walletId,
  hidden
}: {
  visible: boolean;
  onClose: () => void;
  /** The owner's Lightning address. */
  address: string;
  /** The owner's wallet, whose addresses "On-chain" and "Spark" show. */
  walletId: string;
  /** "Discreet" on: a payment received is said without its amount. */
  hidden: boolean;
}) {
  const { t } = useTranslation();
  const suspended = useAccountTakingsSuspended();
  const [posterOpen, setPosterOpen] = useState(false);
  const poster = posterOpen && !suspended;
  return (
    <Sheet
      title={t(poster ? "wallet.poster.title" : "wallet.receive.title")}
      back={poster ? { label: t("common.back"), onPress: () => setPosterOpen(false) } : undefined}
      closeLabel={t("wallet.receive.close")}
      visible={visible}
      onClose={onClose}
      onHidden={() => setPosterOpen(false)}
      dialogWidth={poster ? POSTER_WIDTH : undefined}
      dialogMaxHeight={700}
      testID="wallet-receive"
    >
      {suspended ? (
        <ReceiveSuspended />
      ) : (
        <ReceiveContent
          address={address}
          walletId={walletId}
          hidden={hidden}
          poster={poster}
          onPoster={() => setPosterOpen(true)}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

/** The takings suspended: why, without any address. */
function ReceiveSuspended() {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  return (
    <View style={[styles.content, !desktop && styles.contentMobile]}>
      <Callout tone="error" testID="wallet-receive-suspended">
        {t("account.errors.recoveryOverdue")}
      </Callout>
    </View>
  );
}

function ReceiveContent({
  address,
  walletId,
  hidden,
  poster,
  onPoster,
  onClose
}: {
  address: string;
  walletId: string;
  hidden: boolean;
  /** The poster's page shows, in place of the addresses. */
  poster: boolean;
  onPoster: () => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const { notify } = useNotifications();
  const { languageTag } = usePosProfile();
  const format = useWalletFormat();
  // Lightning at each opening (the sheet's content is mounted afresh).
  const [network, setNetwork] = useState<Network>("lightning");
  useReceivedWhileShown(walletId, ({ network: way, sats }) => {
    const amount = format.fiat(sats) ?? formatSats(sats, languageTag);
    notify({
      tone: "success",
      title: t(way === "onchain" ? "wallet.receive.receivedOnchain" : "wallet.receive.received"),
      ...(hidden
        ? {}
        : { body: <NotificationAmount>{amount}</NotificationAmount>, bodyLabel: amount }),
      key: "wallet-receive"
    });
    // Paid: recorded, never shown again, the next address taken.
    if (way === "onchain") void refreshReceiveOnchain(walletId, { again: true });
    if (poster) return false;
    onClose();
    return true;
  });
  const addresses = (
    <View style={[styles.scroll, styles.content, !desktop && styles.contentMobile]}>
      <SegmentedControl<Network>
        label={t("wallet.receive.network")}
        options={[
          { value: "lightning", label: t("wallet.receive.lightning"), icon: "bolt" },
          ...(isOnchainAvailable()
            ? [
                {
                  value: "onchain",
                  label: t("wallet.receive.onchain"),
                  icon: "bitcoin-sign"
                } as const
              ]
            : []),
          { value: "spark", label: t("wallet.receive.spark"), icon: sparkIcon }
        ]}
        value={network}
        onChange={setNetwork}
        stretch
        testID="wallet-receive-network"
      />
      <SheetPages page={network}>
        {/* Scrolls where the panel's greatest height does not hold it: a small phone, larger text. */}
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.content, !desktop && styles.contentMobile]}
          showsVerticalScrollIndicator={false}
        >
          {network === "lightning" ? (
            <LightningAddress address={address} desktop={desktop} />
          ) : network === "onchain" ? (
            <OnchainAddress walletId={walletId} desktop={desktop} />
          ) : (
            <SparkAddress walletId={walletId} desktop={desktop} />
          )}
        </ScrollView>
      </SheetPages>
      <Button
        variant="secondary"
        size="md"
        icon="print"
        onPress={onPoster}
        testID="wallet-receive-poster"
      >
        {t("wallet.poster.open")}
      </Button>
    </View>
  );
  return (
    <SheetPages page={poster ? "poster" : "addresses"}>
      {poster ? <PosterPage address={address} /> : addresses}
    </SheetPages>
  );
}

/** Spark's mark, as the selector's icon. */
function sparkIcon(props: { size: number; color: string }) {
  return <KindIcon kind="sparkAddress" {...props} />;
}

function LightningAddress({ address, desktop }: { address: string; desktop: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <>
      <View style={[styles.code, desktop && styles.codeDesktop]}>
        <CodePlate
          value={address}
          size={CODE_SIZES.lightning[desktop ? 1 : 0]}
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
      <ReceiveFees />
    </>
  );
}

/**
 * Calls `onReceived` at each payment received while the panel shows, until it returns true (the
 * panel closes): over Lightning or Spark, told by the wallet (a payment received succeeded);
 * on-chain, the first transactions paying the bitcoin address the panel holds, pushed or read by
 * the device's explorer (useOnchainWatch), once per address, whichever page or tab shows.
 */
function useReceivedWhileShown(
  walletId: string,
  onReceived: (received: Received) => boolean
): void {
  const latest = useRef(onReceived);
  const ended = useRef(false);
  const paidAddress = useRef<string | null>(null);
  useEffect(() => {
    latest.current = onReceived;
  });
  const tell = (received: Received) => {
    if (!ended.current) ended.current = latest.current(received);
  };
  useEffect(() => {
    let alive = true;
    let stop: (() => Promise<void>) | null = null;
    watchWalletChanges((succeeded) => {
      if (
        alive &&
        succeeded?.direction === "receive" &&
        succeeded.status === "completed" &&
        (succeeded.network === "lightning" || succeeded.network === "spark")
      ) {
        tell({ network: succeeded.network, sats: succeeded.amountSats });
      }
    }).then(
      (unsubscribe) => {
        if (alive) stop = unsubscribe;
        else void unsubscribe();
      },
      (error: unknown) => {
        logFailure("Listening to the wallet's payments received failed", error);
      }
    );
    return () => {
      alive = false;
      void stop?.();
    };
  }, []);
  const { address } = useReceiveOnchain(walletId);
  const { listed } = useOnchainWatch({
    address,
    expected: 1n,
    active: address !== null,
    explorer: "device"
  });
  const paying = listed && listed.length > 0 ? listed : null;
  useEffect(() => {
    if (!paying || paidAddress.current === address) return;
    paidAddress.current = address;
    tell({ network: "onchain", sats: paying.reduce((total, tx) => total + tx.sats, 0n) });
  }, [paying, address]);
}

/**
 * The bitcoin address, read again as it shows (an address paid since is never shown: the next
 * one comes); a spinner in the code's place meanwhile, "Copy" and "Share" disabled. None could be
 * taken (no address left yet, the explorer silent, offline): said, with "Try again".
 */
function OnchainAddress({ walletId, desktop }: { walletId: string; desktop: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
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
  return (
    <>
      <View style={[styles.code, desktop && styles.codeDesktop]}>
        <CodePlate
          value={address ? `bitcoin:${address}` : null}
          size={CODE_SIZES.onchain[desktop ? 1 : 0]}
          testID="wallet-receive-onchain-code"
        />
        {address ? (
          <AddressInHalves address={address} testID="wallet-receive-onchain-address" />
        ) : null}
        <Text style={[styles.note, desktop && styles.noteDesktop]}>
          {t("wallet.receive.onchainNote", {
            fee: formatSats(MAX_DEPOSIT_CLAIM_FEE_SATS, languageTag)
          })}
        </Text>
      </View>
      <Actions value={address} desktop={desktop} />
      <ReceiveFees />
    </>
  );
}

/**
 * The wallet's Spark address, read as it shows; a spinner in the code's place meanwhile, "Copy" and
 * "Share" disabled. Bitcoin alone is said before the code: the address takes tokens too, which the
 * app neither shows nor counts. Not read: said in place of all of it, with "Try again".
 */
function SparkAddress({ walletId, desktop }: { walletId: string; desktop: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { address, failed, retry } = useReceiveSpark(walletId);
  if (failed) {
    return (
      <>
        <Callout tone="error" testID="wallet-receive-spark-failed">
          {t("wallet.receive.sparkFailed")}
        </Callout>
        <Button variant="secondary" size="md" onPress={retry} testID="wallet-receive-spark-retry">
          {t("wallet.retry")}
        </Button>
      </>
    );
  }
  return (
    <>
      <Callout tone="warning" small testID="wallet-receive-spark-bitcoin-only">
        {t("wallet.receive.sparkBitcoinOnly")}
      </Callout>
      <View style={[styles.code, desktop && styles.codeDesktop]}>
        <CodePlate
          value={address}
          size={CODE_SIZES.spark[desktop ? 1 : 0]}
          testID="wallet-receive-spark-code"
        />
        {address ? (
          <AddressInHalves address={address} testID="wallet-receive-spark-address" />
        ) : null}
        <Text style={[styles.note, desktop && styles.noteDesktop]}>
          {t("wallet.receive.sparkNote")}
        </Text>
      </View>
      <Actions value={address} desktop={desktop} />
      <ReceiveFees />
    </>
  );
}

/**
 * A bitcoin or Spark address in two lines: easier to check by halves, and the SDK's taproot address
 * (62 characters) or a Spark one (about 68) fits the panel's width, a desktop's dialog's too.
 */
function AddressInHalves({ address, testID }: { address: string; testID: string }) {
  const styles = useStyles();
  const half = Math.ceil(address.length / 2);
  return (
    <Text selectable accessibilityLabel={address} style={styles.bitcoin} testID={testID}>
      {`${address.slice(0, half)}\n${address.slice(half)}`}
    </Text>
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
  scroll: { flexGrow: 0, flexShrink: 1 },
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
