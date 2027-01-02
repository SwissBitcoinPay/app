import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Platform, View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { AmountBlock } from "@/components/ui/AmountBlock";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { ArticlesPad } from "@/features/terminal/ArticlesPad";
import { NOTE_MAX_LENGTH, type NoteCaptionHandle } from "@/features/terminal/NoteCaption";
import { PosFrame, POS_COLUMN_WIDTH, posColumn } from "@/features/terminal/PosFrame";
import { usePos, type PosEntry } from "@/features/terminal/pos";
import { listenToKeypadKeys } from "@/features/terminal/keypad-keys";
import { KeypadPad, type KeypadShown } from "@/features/terminal/KeypadPad";
import { PosCurrencySheet } from "@/features/terminal/PosCurrencySheet";
import { PosModeSwitch } from "@/features/terminal/PosModeSwitch";
import { ScanPad } from "@/features/terminal/ScanPad";
import { TakingsSuspendedCallout, useTakingsSuspended } from "@/features/terminal/suspension";
import { useBasketSale } from "@/features/terminal/useBasketSale";
import { formatSignedFiat, satsToFiatMinor } from "@/features/wallet/model";
import { withCurrency } from "@/lib/locale/currency";
import { formatInteger } from "@/lib/locale/format";
import { secureRandomBytes } from "@/lib/random";
import { currentRelays } from "@/lib/relays/current";
import {
  fiatToSats,
  formatFiat,
  formatSatsGrouped,
  pressKey,
  type KeypadKey
} from "@/lib/terminal/amount";
import { BTC_UNIT, isBitcoinUnit, SATS_UNIT } from "@/lib/terminal/pos-unit";
import { makeStyles, sans, space, type } from "@/theme";

export { NOTE_MAX_LENGTH };

/** A unit as a sentence names it: a currency's code ("CHF"), "sats", "Bitcoin". */
function unitName(code: string, t: TFunction): string {
  if (code === SATS_UNIT) return t("pos.currency.sats");
  if (code === BTC_UNIT) return t("pos.currency.btc");
  return code;
}

/**
 * Amount entry. The keypad is the terminal's home: the total is composed live in tabular
 * figures, its sats follow at the current rate. The note is optional, written in place under the
 * amount (NoteCaption). "Charge" fixes the amount in sats and shows the invoice.
 *
 * One selector "Amount" / "Items" / "Scan" in the
 * header's centre, in place of the business's name, with the views offered (posViewsOf: on the
 * owner's device always, on an employee's with an article; "Scan" in the apps, which have a
 * camera). "Items" shows the catalogue's tiles (ArticlesPad), the basket's total and "View
 * basket"; "Scan" the camera and what it read (ScanPad), the same basket. On desktop the
 * selector is at the header's right. "Scan" has its camera under the selector, and "Items" has its
 * note in the basket.
 */
export default function AmountScreen() {
  const { t } = useTranslation();
  const styles = useStyles();
  const router = useRouter();
  const desktop = useIsDesktop();
  const pos = usePos();
  const { profile, digits, languageTag, rate, unit, unitRate, setUnit, recentUnits } = pos;
  const { minor, setMinor, note, setNote, setSale, setEntry } = pos;
  const { catalog, mode, views, basket } = pos;
  const basketSale = useBasketSale();
  const articles = mode === "articles";
  const scanning = mode === "scan";
  const [editingNote, setEditingNote] = useState(false);
  // "Currency of the till" (PosCurrencySheet): from the currency beside the amount.
  const [choosingCurrency, setChoosingCurrency] = useState(false);
  const noteCaption = useRef<NoteCaptionHandle>(null);
  // The keypad stays mounted under the invoice (stack): it acts only while it is the screen shown.
  const focused = useIsFocused();
  // The keypad as laid out, for the invoice's screen to start from it (PosEntry).
  const laidOut = useRef<Pick<PosEntry, "height" | "measured"> & { scrolled: boolean }>({
    height: undefined,
    measured: undefined,
    scrolled: false
  });
  // Drawn anew, at its top, in another view or layout.
  useEffect(() => {
    laidOut.current.scrolled = false;
  }, [mode, desktop]);
  // A ref: a double tap must not push a second invoice before the navigation re-renders.
  const charging = useRef(false);
  useEffect(() => {
    if (focused) charging.current = false;
  }, [focused]);

  // The keypad counts in the till's unit (pos.tsx): its sats at the unit's rate. In sats or BTC,
  // the sats typed, without any rate.
  const bitcoin = isBitcoinUnit(unit);
  const sats =
    minor <= 0
      ? null
      : bitcoin
        ? BigInt(minor)
        : unitRate.rate !== undefined
          ? fiatToSats(minor, unit.saleDigits, unitRate.rate)
          : null;
  // Past the deadline of the owner's check of the 12 words, no new sale (suspension.tsx); nor while
  // that is read.
  const suspended = useTakingsSuspended(profile);
  const canCharge = sats !== null && sats > 0n && suspended === false;
  // Nothing typed yet: "0", without decimals (they come with the first key: 0,02).
  const amount =
    minor === 0 ? formatInteger(0, languageTag) : formatFiat(minor, unit.digits, languageTag);
  // Every digit and both separators (12 345 678,90): the animated figure measures them ahead.
  const glyphs = formatFiat(1234567890, unit.digits, languageTag);

  const rateMessage =
    unitRate.rate === undefined && !bitcoin
      ? t(unitRate.loading ? "pos.rateLoading" : "pos.rateUnavailable")
      : null;
  // In sats or BTC, under the amount: about what it is worth in the reference currency, at its
  // rate; nothing without it (it fixes nothing).
  const worth = (value: bigint | null) =>
    bitcoin && value !== null && rate.rate !== undefined
      ? `≈ ${withCurrency(
          formatSignedFiat(satsToFiatMinor(value, digits, rate.rate), digits, languageTag, ""),
          profile.currency,
          languageTag
        )}`
      : null;
  const shown: KeypadShown = {
    amount,
    minor,
    glyphs,
    currency: unit.code,
    languageTag,
    sats:
      sats !== null && !bitcoin
        ? {
            value: formatSatsGrouped(sats),
            label: t("pos.satsLabel", { sats: formatInteger(sats, languageTag) })
          }
        : null,
    message: rateMessage,
    worth: worth(sats),
    note,
    due: canCharge ? withCurrency(amount, unit.code, languageTag) : undefined
  };

  const press = (key: KeypadKey) => setMinor(pressKey(minor, key, unit.digits, unit.max));
  const charge = () => {
    if (!canCharge || sats === null || !focused || charging.current) return;
    // Never fixed from another hour's point (requireFreshRate): the shown one may have ended since.
    // An amount in sats is fixed without one.
    if (!bitcoin && unitRate.current() === undefined) return;
    charging.current = true;
    // A note still being written goes with the sale, as written (a tablet's hardware keyboard:
    // "Charge" taken without "OK"), and its writing ends.
    const saleNote = noteCaption.current?.end() ?? note;
    const tappedAt = Date.now();
    setSale({
      minor,
      currency: unit.currency,
      digits: unit.saleDigits,
      unit: unit.code,
      sats,
      note: saleNote,
      tappedAt,
      key: secureRandomBytes(32),
      relays: currentRelays(),
      basket: null
    });
    // A phone: the keypad gives way on the invoice's screen (KeypadEntry.tsx), but one scrolled.
    const { height, measured, scrolled } = laidOut.current;
    if (!desktop && !scrolled) {
      setEntry({ tappedAt, shown: { ...shown, note: saleNote }, height, measured });
    }
    router.push("/pos/charge");
  };

  // Desktop and web keyboards: digits, delete, Enter, for the keypad only (not while "Currency of
  // the till" is open over it).
  useEffect(() => {
    if (!focused || editingNote || choosingCurrency || mode !== "amount") return;
    return listenToKeypadKeys({ onKey: press, onEnter: charge });
  });

  // The currency beside the amount opens "Currency of the till".
  const currencyButton = {
    label: t("pos.currency.change", { currency: unitName(unit.code, t) }),
    onPress: () => {
      noteCaption.current?.end();
      setChoosingCurrency(true);
    },
    testID: "pos-currency"
  };
  const currencySheet = (
    <PosCurrencySheet
      visible={choosingCurrency}
      reference={profile.currency}
      value={unit.code}
      recent={recentUnits}
      onSelect={setUnit}
      onClose={() => setChoosingCurrency(false)}
    />
  );

  // Why "Charge" is off: the takings suspended (suspension.tsx).
  const suspendedCallout = <TakingsSuspendedCallout profile={profile} suspended={suspended} />;

  const keypadPad = (
    <KeypadPad
      shown={shown}
      desktop={desktop}
      live={{
        currencyButton,
        onKey: press,
        onCharge: charge,
        noteRef: noteCaption,
        onNote: setNote,
        writing: editingNote,
        onWriting: setEditingNote,
        notice: suspendedCallout,
        onHeight: (height) => {
          // A screen under another one is `display: none` on the web: 0.
          if (height > 0) laidOut.current.height = height;
        },
        onScroll: (offset) => {
          laidOut.current.scrolled = offset > 0;
        },
        onMeasured: (measured) => {
          laidOut.current.measured = measured;
        }
      }}
    />
  );

  // "Items": the basket's total at the rates shown, "Charge" fixing it (useBasketSale).
  const { total } = basketSale;
  const basketMinor = total.status === "ok" ? total.minor : 0;
  const basketUnits = total.status === "ok" ? total.units : 0;
  const basketAmount =
    basketMinor === 0
      ? formatInteger(0, languageTag)
      : formatFiat(basketMinor, unit.digits, languageTag);
  const basketMessage =
    total.status === "noRate"
      ? t(unitRate.loading ? "pos.rateLoading" : "pos.rateUnavailable")
      : total.status === "tooLarge"
        ? t("pos.basket.tooLarge")
        : rateMessage;
  const chargeBasket = () => {
    noteCaption.current?.end();
    if (basketSale.charge()) router.push("/pos/charge");
  };
  const openBasket = () => router.push("/pos/basket");

  const articlesAmount = (
    <View style={styles.amount}>
      <AmountBlock
        amount={basketAmount}
        minor={basketMinor}
        glyphs={glyphs}
        currency={unit.code}
        languageTag={languageTag}
        currencyButton={currencyButton}
        sats={basketSale.sats !== null && !bitcoin ? formatSatsGrouped(basketSale.sats) : undefined}
        satsLabel={
          basketSale.sats !== null && !bitcoin
            ? t("pos.satsLabel", { sats: formatInteger(basketSale.sats, languageTag) })
            : undefined
        }
        size="display"
        bold
      />
      {basketMessage ? (
        <Text style={styles.rateMessage} accessibilityLiveRegion="polite">
          {basketMessage}
        </Text>
      ) : worth(basketSale.sats) !== null ? (
        <Text style={styles.worth} testID="pos-worth">
          {worth(basketSale.sats)}
        </Text>
      ) : basketSale.sats === null || bitcoin ? (
        <View style={styles.satsPlaceholder} />
      ) : null}
    </View>
  );

  // Under the total, as tall as the note: the way to the basket, or what a tap on a tile does.
  const basketRow = (
    <View style={styles.basketRow}>
      {basket.length > 0 ? (
        <Button variant="text" size="md" onPress={openBasket} testID="open-basket">
          {t("pos.basket.open")}
        </Button>
      ) : catalog.articles.length > 0 ? (
        <Text style={styles.basketHint}>{t("pos.articles.hint")}</Text>
      ) : null}
    </View>
  );

  const articlesChargeButton = (
    <Button
      onPress={chargeBasket}
      disabled={!basketSale.canCharge}
      amount={basketSale.canCharge ? withCurrency(basketAmount, unit.code, languageTag) : undefined}
      testID="charge"
    >
      {basketUnits > 0 ? t("pos.basket.charge", { count: basketUnits }) : t("pos.charge")}
    </Button>
  );

  const modeSwitch =
    views.length > 1 ? <PosModeSwitch onChoose={() => noteCaption.current?.end()} /> : null;

  // Apps: a tap elsewhere than the note being written keeps it, as on the web, where the field
  // loses the focus by itself. Keys and buttons take their own taps (their responder is deeper);
  // the keypad faded out of reach lets them through. A plain responder, not a Pressable: a disabled
  // Pressable would mark the whole screen disabled for screen readers (aria-disabled on the web).
  // Always there: the screen is not mounted again when the writing starts.
  const outside = (frame: ReactNode) => (
    <View
      style={styles.outside}
      onStartShouldSetResponder={() => editingNote && Platform.OS !== "web"}
      onResponderRelease={() => noteCaption.current?.end()}
      testID="note-outside"
    >
      {frame}
      {currencySheet}
    </View>
  );

  if (desktop) {
    const aside = modeSwitch ?? undefined;
    if (scanning) {
      return outside(
        <PosFrame subtitle={t("pos.subtitle")} desktopAside={aside}>
          <ScanPad wide />
        </PosFrame>
      );
    }
    if (articles) {
      return outside(
        <PosFrame subtitle={t("pos.subtitle")} desktopAside={aside}>
          <View style={styles.desktopColumn}>
            {articlesAmount}
            {basketRow}
            <View style={styles.desktopPad}>
              <ArticlesPad priceOf={basketSale.priceOf} columns={4} />
            </View>
            {suspendedCallout}
            {articlesChargeButton}
          </View>
        </PosFrame>
      );
    }
    return outside(
      <PosFrame subtitle={t("pos.subtitle")} desktopAside={aside}>
        {keypadPad}
      </PosFrame>
    );
  }

  const title = modeSwitch ?? profile.businessName;
  if (scanning) {
    return outside(
      <PosFrame title={title} contentStyle={posColumn}>
        <ScanPad wide={false} />
      </PosFrame>
    );
  }
  if (articles) {
    return outside(
      <PosFrame title={title} contentStyle={[posColumn, styles.articlesContent]}>
        <View style={styles.mobileAmount}>{articlesAmount}</View>
        {basketRow}
        <ArticlesPad priceOf={basketSale.priceOf} columns={3} />
        {suspendedCallout}
        {articlesChargeButton}
      </PosFrame>
    );
  }
  return outside(
    <PosFrame title={title} contentStyle={posColumn}>
      {keypadPad}
    </PosFrame>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  outside: { flex: 1 },
  amount: { alignItems: "center", width: "100%" },
  rateMessage: {
    ...sans(500),
    fontSize: type.caption,
    color: colors.text.secondary,
    marginTop: 11,
    textAlign: "center"
  },
  // The sats line of AmountBlock: 11 px gap + an 18 px row.
  satsPlaceholder: { height: 29 },
  // In its place, as tall.
  worth: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: 18,
    color: colors.text.secondary,
    marginTop: 11,
    textAlign: "center"
  },
  mobileAmount: { paddingTop: 22, paddingBottom: 6 },
  articlesContent: { gap: space[5], paddingBottom: 12 },
  basketRow: { height: 56, alignItems: "center", justifyContent: "center" },
  basketHint: {
    ...sans(500),
    fontSize: type.caption,
    color: colors.text.secondary,
    textAlign: "center"
  },
  desktopColumn: { width: POS_COLUMN_WIDTH, maxWidth: "100%", gap: 18 },
  desktopPad: { height: 360 }
}));
