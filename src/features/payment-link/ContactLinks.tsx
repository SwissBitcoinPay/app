import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { externalLinkProps } from "@/components/ui/external-link";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import type { SupportContact } from "@/lib/contact/support-contact";
import { control, makeStyles, sans, space, tracked, type, useTheme } from "@/theme";

/** How to reach the business, as a link (or a checkout record) says it, with the business's name. */
export type LinkContact = SupportContact & { businessName: string };

/**
 * The business's contact on a payer's page: its email address and its website's host, always
 * written in full, whatever a forged link may hold, and never as verified. Each opens outside the
 * page (externalLinkProps), which stays as it is: a payment may be under way.
 */
export function ContactLinks({ contact }: { contact: LinkContact }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { businessName, email, website } = contact;
  return (
    <View testID="business-contact">
      <Text style={styles.question}>
        {businessName.trim() === ""
          ? t("paymentLink.contact.questionAlone")
          : t("paymentLink.contact.question", { business: businessName })}
      </Text>
      <View style={styles.links}>
        {email !== null ? (
          <ContactLink
            icon="envelope"
            text={email}
            label={t("paymentLink.contact.email", { address: email })}
            url={`mailto:${email}`}
            testID="contact-email"
          />
        ) : null}
        {website !== null ? (
          <ContactLink
            icon="globe"
            text={website.host}
            label={t("paymentLink.contact.web", { host: website.host })}
            url={website.url}
            testID="contact-website"
          />
        ) : null}
      </View>
    </View>
  );
}

function ContactLink({
  icon,
  text,
  label,
  url,
  testID
}: {
  icon: IconName;
  text: string;
  /** For screen readers: what the link does. */
  label: string;
  url: string;
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      {...externalLinkProps(url)}
      accessibilityRole="link"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}
      testID={testID}
    >
      <Icon name={icon} size={13} color={colors.text.secondary} />
      <Text style={styles.linkText}>{text}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  question: {
    ...sans(500),
    fontSize: type.caption,
    color: colors.text.secondary,
    textAlign: "center"
  },
  links: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    columnGap: space[7]
  },
  link: {
    minHeight: control.min,
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 6
  },
  linkPressed: { opacity: 0.6 },
  // A long address goes on over several lines, never cut short: on the web, without `minWidth`, one
  // without a hyphen would keep its whole width, its end (a host's real domain) off the screen.
  linkText: {
    ...sans(600),
    flexShrink: 1,
    minWidth: 0,
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.accent
  }
}));
