import { useEffect, useEffectEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { openExternal } from "@/components/ui/external-link";
import { Sheet } from "@/components/ui/Sheet";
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
  makeStyles,
  radius,
  sans,
  space,
  stroke,
  type,
  useTheme,
  type PaymentState
} from "@/theme";

import { cardLightningAddress, type CardWalletLease } from "./card-wallet";
import { readCardTopUps, type CardTopUpsRead } from "./card-topups";
import { Group, Row, RowsCard } from "./CardRows";
import { Fact, SupportEmail, useBuyLink } from "./CardWalletFlow";

/*
 * A card's top-ups from the bank (Mt Pelerin's page, CardWalletFlow.tsx), under its balance: each
 * one in progress, its amount and its state as Mt Pelerin tells it (card-topups.ts), read again
 * every MTPELERIN_POLL_MS while one is in progress and the page shows; its detail in a panel, Mt
 * Pelerin named as who delivers, its contact, and the card's finished top-ups. Without the
 * account's Mt Pelerin session, "Track my top-ups" (its login, never asked by itself); unread
 * (offline, a session refused), "Tracking unavailable" and "Try again", never "no top-up".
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

type Shown =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "signedOut" }
  | { status: "read"; current: CardTopUp[]; ended: CardTopUp[] };

/**
 * The card's top-ups under its balance, read with the account's Mt Pelerin session once its wallet
 * `lease` is (its address), and again at each `round` (a login, a top-up's panel closed). Nothing
 * for an account without Mt Pelerin, while read the first time, nor without a top-up in progress.
 * `onPending`: whether one is in progress or awaited, as read (false while unread). `onTrack`: the
 * login.
 */
export function CardTopUps({
  lease,
  cardLabel,
  round,
  onPending,
  onTrack
}: {
  lease: CardWalletLease | null;
  cardLabel: string;
  round: number;
  onPending: (pending: boolean) => void;
  onTrack: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [access] = useState(cardMtpAccess);
  const [attempt, setAttempt] = useState(0);
  const [polls, setPolls] = useState(0);
  const [shown, setShown] = useState<Shown>({ status: "loading" });
  const [opened, setOpened] = useState<CardTopUp | null>(null);
  useEffect(() => {
    if (access === null || lease === null) return;
    let current = true;
    readCardTopUps(access, () => cardLightningAddress(lease)).then(
      (read: CardTopUpsRead) => {
        if (current)
          setShown(
            read.kind === "signedOut" ? { status: "signedOut" } : { ...read, status: "read" }
          );
      },
      (error: unknown) => {
        logFailure("Reading a card's top-ups failed", error, false);
        if (current) setShown({ status: "failed" });
      }
    );
    return () => {
      current = false;
    };
  }, [access, lease, round, attempt, polls]);
  // Read again while one is in progress and the page shows (unmounted with it).
  const inProgress = shown.status === "read" && shown.current.length > 0;
  const tellPending = useEffectEvent((pending: boolean) => onPending(pending));
  useEffect(() => {
    tellPending(inProgress);
    return () => tellPending(false);
  }, [inProgress]);
  useEffect(() => {
    if (!inProgress) return;
    const timer = setTimeout(() => setPolls((count) => count + 1), MTPELERIN_POLL_MS);
    return () => clearTimeout(timer);
  }, [inProgress, polls]);

  const foot = (
    <Text style={styles.foot}>
      {t("cards.topUps.foot")} <SupportEmail />
    </Text>
  );
  let section = null;
  if (shown.status === "signedOut") {
    section = (
      <RowsCard>
        <Row
          icon="clock-rotate-left"
          title={t("cards.topUps.track")}
          caption={t("cards.topUps.trackCaption")}
          onPress={onTrack}
          testID="card-topups-track"
        />
      </RowsCard>
    );
  } else if (shown.status === "failed") {
    section = (
      <View style={styles.section}>
        <Group label={t("cards.topUps.title")}>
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
              onPress={() => setAttempt((count) => count + 1)}
              testID="card-topups-retry"
            >
              {t("card.retry")}
            </Button>
          </View>
        </Group>
        {foot}
      </View>
    );
  } else if (inProgress) {
    section = (
      <View style={styles.section}>
        <Group label={t("cards.topUps.title")}>
          {shown.current.map((topUp, index) => (
            <TopUpRow
              key={topUp.id}
              topUp={topUp}
              separated={index < shown.current.length - 1}
              onPress={() => setOpened(topUp)}
            />
          ))}
        </Group>
        {foot}
      </View>
    );
  }
  return (
    <>
      {section}
      <TopUpSheet
        topUp={opened}
        ended={shown.status === "read" ? shown.ended : []}
        lease={lease}
        cardLabel={cardLabel}
        onClose={() => setOpened(null)}
      />
    </>
  );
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

function TopUpDetail({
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

function EndedTopUps({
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
  unavailable: { gap: space[5], padding: space[6] },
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
