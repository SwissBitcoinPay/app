import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { openExternal } from "@/components/ui/external-link";
import { Sheet } from "@/components/ui/Sheet";
import { SheetPages } from "@/components/ui/sheet-pages";
import { Spinner } from "@/components/ui/Spinner";
import { StatusPill, type PillSign } from "@/components/ui/StatusPill";
import { Text } from "@/components/ui/Text";
import { MTPELERIN_POLL_MS } from "@/config/mtpelerin";
import { cardMtpAccess } from "@/features/sell/account-flow";
import { decimalText } from "@/features/sell/parts";
import { usePosProfile } from "@/features/terminal/pos";
import { formatSats } from "@/features/wallet/send/amount";
import { formatDate } from "@/lib/locale/date";
import { formatInteger } from "@/lib/locale/format";
import { withCurrency } from "@/lib/locale/currency";
import { logFailure } from "@/lib/log/log";
import { btcPriceOfSatsRate, type CardTopUp, type TopUpState } from "@/lib/mtpelerin/buy";
import {
  control,
  makeStyles,
  radius,
  sans,
  space,
  stroke,
  type,
  useTheme,
  type PaymentState
} from "@/theme";

import { Fact, SupportEmail, useBuyLink } from "./BankTopUpParts";
import { cardLightningAddress, type CardWalletLease } from "./card-wallet";
import { readCardTopUps, type CardTopUpsRead } from "./card-topups";
import { Group, Row, RowsCard } from "./CardRows";
import type { HeldCardWallet } from "./CardWalletPanel";

/*
 * A card's top-ups from the bank (Mt Pelerin's page, CardWalletFlow.tsx), read once for the card's
 * page and its "Top up" panel (useCardTopUps). Under its balance, each one in progress, its amount
 * and its state as Mt Pelerin tells it (card-topups.ts), read again every MTPELERIN_POLL_MS while
 * one is in progress and the page shows; its detail in a panel, Mt Pelerin named as who delivers,
 * its contact, and the card's finished top-ups. Under the means of "Top up", one line (TopUpsLine):
 * without the account's Mt Pelerin session, "Track my top-ups" (its login, never asked by itself);
 * being read; none in progress, or the finished ones; unread (offline, a session refused),
 * "Tracking unavailable" and "Try again", never "no top-up".
 */

/** How a state shows: its pill's colour and sign. */
const PILLS: Readonly<Record<TopUpState, { state: PaymentState; sign?: PillSign }>> = {
  awaited: { state: "open", sign: "pulse" },
  received: { state: "unconfirmed", sign: "spinner" },
  delayed: { state: "underpaid", sign: "clock" },
  review: { state: "underpaid", sign: "warning" },
  delivered: { state: "settled", sign: "check" },
  cancelled: { state: "canceled", sign: "ban" },
  refunding: { state: "expired" },
  refunded: { state: "expired" },
  inProgress: { state: "unconfirmed", sign: "spinner" }
};

type Shown = {
  /** `reading`: the first time, or asked by the user; read again otherwise, it stays as it was. */
  status: "reading" | "failed" | "signedOut" | "read";
  /** As last read: kept when a later read fails. */
  current: readonly CardTopUp[];
  ended: readonly CardTopUp[];
};

const UNREAD: Shown = { status: "reading", current: [], ended: [] };

export type CardTopUpsView = Shown & {
  /** Reads them again, what was read shown meanwhile. */
  refresh: () => void;
  /** Reads them again as the user asks, said meanwhile; `afterLogin`, once logged in. */
  read: (afterLogin: boolean) => void;
};

/**
 * The top-ups of the card `cardId`, read with the account's Mt Pelerin session once its `wallet` is
 * (its address). Null without a card (none chosen, or one being migrated) or without Mt Pelerin.
 */
export function useCardTopUps(
  cardId: string | null,
  wallet: HeldCardWallet | null
): CardTopUpsView | null {
  const access = useMemo(() => (cardId === null ? null : cardMtpAccess()), [cardId]);
  const [request, setRequest] = useState({ afterLogin: false });
  const [shown, setShown] = useState({ cardId, ...UNREAD });
  if (shown.cardId !== cardId) setShown({ cardId, ...UNREAD });
  const lease = wallet?.loaded.status === "ready" ? wallet.loaded.lease : null;
  useEffect(() => {
    if (access === null || lease === null) return;
    let current = true;
    const show = (next: Partial<Shown>) => {
      if (current) setShown((was) => ({ ...was, ...next }));
    };
    readCardTopUps(access, () => cardLightningAddress(lease)).then(
      (read: CardTopUpsRead) => {
        if (read.kind === "read") {
          show({ status: "read", current: read.current, ended: read.ended });
        } else if (request.afterLogin) {
          logFailure("A card's top-ups found no Mt Pelerin session after a login");
          show({ status: "failed" });
        } else {
          show({ status: "signedOut", current: [] });
        }
      },
      (error: unknown) => {
        logFailure("Reading a card's top-ups failed", error, false);
        show({ status: "failed" });
      }
    );
    return () => {
      current = false;
    };
  }, [access, lease, request]);
  // Read again while one is in progress and the page shows (its wallet let go with it).
  const inProgress = shown.current.length > 0;
  useEffect(() => {
    if (!inProgress) return;
    const timer = setTimeout(() => setRequest({ afterLogin: false }), MTPELERIN_POLL_MS);
    return () => clearTimeout(timer);
  }, [inProgress, request]);

  if (access === null) return null;
  // Without the card's wallet, its address is not known: nothing is being read.
  const walletFailed = wallet?.loaded.status === "failed";
  return {
    status: walletFailed ? "failed" : shown.status,
    current: shown.current,
    ended: shown.ended,
    refresh: () => setRequest({ afterLogin: false }),
    read: (afterLogin) => {
      if (walletFailed) wallet.retry();
      setShown((was) => ({ ...was, status: "reading" }));
      setRequest({ afterLogin });
    }
  };
}

/** The card's top-ups in progress under its balance; nothing without one. */
export function CardTopUps({
  topUps,
  lease,
  cardLabel
}: {
  topUps: CardTopUpsView;
  lease: CardWalletLease | null;
  cardLabel: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [opened, setOpened] = useState<CardTopUp | null>(null);
  const { current, ended } = topUps;
  return (
    <>
      {current.length > 0 ? (
        <View style={styles.section}>
          <Group label={t("cards.topUps.title")}>
            {current.map((topUp, index) => (
              <TopUpRow
                key={topUp.id}
                topUp={topUp}
                separated={index < current.length - 1}
                onPress={() => setOpened(topUp)}
              />
            ))}
          </Group>
          <Text style={styles.foot}>
            {t("cards.topUps.foot")} <SupportEmail />
          </Text>
        </View>
      ) : null}
      <TopUpSheet
        topUp={opened}
        ended={ended}
        lease={lease}
        cardLabel={cardLabel}
        onClose={() => setOpened(null)}
      />
    </>
  );
}

/**
 * The tracking of the card's top-ups under the means of "Top up", each state fading into the next:
 * the login (`onTrack`), the read under way, its failure, or the way to the finished ones
 * (`onEnded`), which says when none is in progress.
 */
export function TopUpsLine({
  topUps,
  onTrack,
  onEnded
}: {
  topUps: CardTopUpsView;
  onTrack: () => void;
  onEnded: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { status } = topUps;
  const none = topUps.current.length === 0;
  const content = () => {
    switch (status) {
      case "signedOut":
        return (
          <Button
            variant="text"
            size="sm"
            icon="clock-rotate-left"
            onPress={onTrack}
            testID="card-topups-track"
          >
            {t("cards.topUps.track")}
          </Button>
        );
      case "reading":
        return (
          <View
            style={styles.reading}
            accessibilityLiveRegion="polite"
            testID="card-topups-reading"
          >
            <Spinner size={16} />
            <Text style={styles.readingLabel}>{t("cards.topUps.reading")}</Text>
          </View>
        );
      case "failed":
        return (
          <View style={styles.unavailable} testID="card-topups-unavailable">
            <View style={styles.unavailableLine}>
              <Icon name="circle-exclamation" size={15} color={colors.warning.solid} />
              <Text style={styles.unavailableText}>{t("cards.topUps.unavailable")}</Text>
            </View>
            <Button
              variant="secondary"
              size="sm"
              icon="arrows-rotate"
              fullWidth={false}
              onPress={() => topUps.read(false)}
              testID="card-topups-retry"
            >
              {t("card.retry")}
            </Button>
          </View>
        );
      case "read":
        return (
          <Button
            variant="text"
            size="sm"
            icon="clock-rotate-left"
            accessory={(color) => <Icon name="chevron-right" size={12} color={color} />}
            onPress={onEnded}
            testID={none ? "card-topups-none" : "card-topups-ended"}
          >
            {t(none ? "cards.topUps.none" : "cards.topUps.ended")}
          </Button>
        );
    }
  };
  return <SheetPages page={status === "read" && none ? "none" : status}>{content()}</SheetPages>;
}

/** "Bank transfer · 100.00 CHF": its means and what was paid, when told. */
function useTopUpTexts() {
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const paidText = (topUp: CardTopUp) =>
    topUp.paid === null
      ? null
      : decimalText(topUp.paid.amount, topUp.paid.currency, languageTag, "down");
  const meansText = (topUp: CardTopUp) => t(`cards.topUps.means.${topUp.means ?? "unknown"}`);
  return {
    paidText,
    title: (topUp: CardTopUp) => {
      const amount = paidText(topUp);
      return amount === null
        ? meansText(topUp)
        : t("cards.topUps.row", { means: meansText(topUp), amount });
    },
    state: (topUp: CardTopUp) => t(`cards.topUps.state.${topUp.state}`)
  };
}

function TopUpRow({
  topUp,
  separated,
  onPress
}: {
  topUp: CardTopUp;
  separated: boolean;
  onPress: () => void;
}) {
  const texts = useTopUpTexts();
  const state = texts.state(topUp);
  return (
    <Row
      icon={topUp.means === "card" ? "credit-card" : "landmark"}
      title={texts.title(topUp)}
      caption={state}
      pill={<StatusPill size="sm" label={state} {...PILLS[topUp.state]} />}
      separated={separated}
      onPress={onPress}
      testID={`card-topup-${topUp.id}`}
    />
  );
}

function dateText(seconds: number, languageTag: string): string {
  return formatDate(new Date(seconds * 1000), languageTag, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

/**
 * A top-up's detail: its state, what was paid (the sats once delivered), when, what Mt Pelerin
 * does of it, its contact; "Open the Mt Pelerin page again" for a transfer awaited (its details are
 * there). "Finished top-ups": the card's last ones over, each opening its own detail.
 */
function TopUpSheet({
  topUp,
  ended,
  lease,
  cardLabel,
  onClose
}: {
  topUp: CardTopUp | null;
  ended: readonly CardTopUp[];
  lease: CardWalletLease | null;
  cardLabel: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  // The detail shown (a finished one chosen from the list), or the list.
  const [page, setPage] = useState<{ of: CardTopUp; shown: CardTopUp | "ended" } | null>(null);
  const shown = topUp === null ? null : page?.of === topUp ? page.shown : topUp;
  // Kept while the panel slides out.
  const [last, setLast] = useState<CardTopUp | "ended" | null>(null);
  if (shown !== null && shown !== last) setLast(shown);
  const content = shown ?? last;
  const title =
    content === null || content === "ended"
      ? t("cards.topUps.ended")
      : t(`cards.topUps.detailTitle.${content.means ?? "unknown"}`);
  return (
    <Sheet
      title={title}
      closeLabel={t("cards.sheet.close")}
      visible={shown !== null}
      onClose={onClose}
      page={content === "ended" ? "ended" : (content?.id ?? "none")}
      back={
        topUp !== null && shown !== topUp
          ? { label: t("cards.sheet.back"), onPress: () => setPage(null) }
          : undefined
      }
      dialogWidth={560}
      testID="card-topup-sheet"
    >
      {content === "ended" ? (
        <EndedTopUps
          ended={ended}
          onOpen={(chosen) => topUp && setPage({ of: topUp, shown: chosen })}
        />
      ) : content !== null ? (
        <TopUpDetail
          topUp={content}
          lease={lease}
          cardLabel={cardLabel}
          onEnded={() => topUp && setPage({ of: topUp, shown: "ended" })}
        />
      ) : null}
    </Sheet>
  );
}

export function TopUpDetail({
  topUp,
  lease,
  cardLabel,
  onEnded
}: {
  topUp: CardTopUp;
  lease: CardWalletLease | null;
  cardLabel: string;
  onEnded: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const texts = useTopUpTexts();
  const awaited = topUp.state === "awaited";
  const delivered = topUp.state === "delivered";
  // Its transfer's details are on Mt Pelerin's page: the card's link made again.
  const [attempt, setAttempt] = useState(0);
  const link = useBuyLink(awaited ? lease : null, "transfer", attempt);
  const paid = texts.paidText(topUp);
  const price = topUp.rate === null ? null : btcPriceOfSatsRate(topUp.rate);
  const rows: [string, string][] = [];
  if (delivered) {
    if (paid !== null) rows.push([t("cards.topUps.paid"), paid]);
    if (topUp.sats !== null)
      rows.push([t("cards.topUps.sats"), formatSats(topUp.sats, languageTag)]);
    if (price !== null && topUp.paid !== null) {
      rows.push([
        t("cards.topUps.rate"),
        t("cards.topUps.rateValue", {
          price: withCurrency(formatInteger(price, languageTag), topUp.paid.currency, languageTag)
        })
      ]);
    }
    rows.push([t("cards.topUps.card"), cardLabel]);
  }
  const figure =
    delivered && topUp.sats !== null ? `+${formatSats(topUp.sats, languageTag)}` : paid;
  const when =
    delivered && topUp.deliveredAt !== null
      ? t("cards.topUps.delivered", { date: dateText(topUp.deliveredAt, languageTag) })
      : t("cards.topUps.ordered", { date: dateText(topUp.createdAt, languageTag) });
  return (
    <View style={styles.detail} testID="card-topup-detail">
      <View style={styles.detailHead}>
        <StatusPill size="md" label={texts.state(topUp)} {...PILLS[topUp.state]} />
        {figure !== null ? (
          <Text style={styles.figure} testID="card-topup-figure">
            {figure}
          </Text>
        ) : null}
        <Text style={styles.note}>{when}</Text>
      </View>
      {rows.length > 0 ? (
        <View style={styles.rows}>
          {rows.map(([label, value], index) => (
            <View key={label} style={[styles.row, index < rows.length - 1 && styles.rowSeparated]}>
              <Text style={styles.rowLabel}>{label}</Text>
              <Text style={styles.rowValue}>{value}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <View style={styles.facts}>
        {delivered ? null : (
          <Fact icon="clock" desktop={false}>
            {t(`cards.topUps.note.${topUp.state}`)}
          </Fact>
        )}
        <Fact icon="envelope" desktop={false}>
          {`${t(delivered ? "cards.topUps.note.delivered" : "cards.topUps.delivers")} ${t("cards.topUps.contact")} `}
          <SupportEmail />
        </Fact>
      </View>
      {awaited ? (
        link !== null && link.url === null ? (
          <Button
            variant="secondary"
            size="md"
            icon="arrows-rotate"
            onPress={() => setAttempt((count) => count + 1)}
            testID="card-topup-reopen-retry"
          >
            {t("card.retry")}
          </Button>
        ) : (
          <Button
            icon="arrow-up-right-from-square"
            loading={link === null}
            onPress={() => {
              if (link?.url) openExternal(link.url);
            }}
            testID="card-topup-reopen"
          >
            {t("cards.topUps.reopen")}
          </Button>
        )
      ) : null}
      <Button
        variant="text"
        size="md"
        icon="clock-rotate-left"
        onPress={onEnded}
        testID="card-topup-ended"
      >
        {t("cards.topUps.ended")}
      </Button>
    </View>
  );
}

export function EndedTopUps({
  ended,
  onOpen
}: {
  ended: readonly CardTopUp[];
  onOpen: (topUp: CardTopUp) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (ended.length === 0) {
    return (
      <Text style={styles.note} testID="card-topups-ended-none">
        {t("cards.topUps.endedNone")}
      </Text>
    );
  }
  return (
    <RowsCard ringed>
      {ended.map((topUp, index) => (
        <TopUpRow
          key={topUp.id}
          topUp={topUp}
          separated={index < ended.length - 1}
          onPress={() => onOpen(topUp)}
        />
      ))}
    </RowsCard>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space[4] },
  foot: {
    ...sans(500),
    paddingHorizontal: 4,
    fontSize: type.caption,
    lineHeight: 18,
    color: colors.text.secondary
  },
  reading: {
    minHeight: control.min,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10
  },
  readingLabel: { ...sans(600), fontSize: 13.5, color: colors.text.secondary },
  unavailable: {
    alignItems: "flex-start",
    gap: space[5],
    paddingVertical: space[5],
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.background.app
  },
  unavailableLine: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  unavailableText: {
    ...sans(500),
    flex: 1,
    fontSize: type.prose,
    color: colors.text.primary
  },
  detail: { gap: space[6] },
  detailHead: { alignItems: "center", gap: space[4] },
  figure: { ...sans(700), fontSize: 34, color: colors.text.primary },
  note: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: 18,
    textAlign: "center",
    color: colors.text.secondary
  },
  rows: {
    borderRadius: radius.lg,
    backgroundColor: colors.background.app,
    paddingVertical: space[2],
    paddingHorizontal: space[6]
  },
  row: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12
  },
  rowSeparated: { borderBottomWidth: stroke.hairline, borderBottomColor: colors.border.subtle },
  rowLabel: { ...sans(500), fontSize: type.prose, color: colors.text.secondary },
  rowValue: {
    ...sans(600),
    flexShrink: 1,
    fontSize: type.prose,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  facts: {
    gap: 8,
    paddingVertical: space[5],
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.background.app
  }
}));
