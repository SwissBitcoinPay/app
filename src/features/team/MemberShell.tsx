import { usePathname, useRouter } from "expo-router";
import { useEffect } from "react";

import { useDeviceDomainSync } from "@/features/domain-proof/device-domain";
import { MemberAppShell } from "@/features/navigation/AppShell";
import {
  DESTINATION_HREFS,
  MEMBER_DESTINATIONS,
  destinationOf
} from "@/features/navigation/destinations";
import { useInvoiceWait, usePosProfile } from "@/features/terminal/pos";
import { profileAccount } from "@/lib/terminal/model";

import { useMembershipSync, useMembershipWatch } from "./useTeamSync";

/**
 * The app of an employee's device: the point of sale, "My activity" (its own sales and links)
 * and "Settings" (the employee's photo, the business's relays, "Leave the business"), in a
 * minimal navigation (MemberAppShell). No padlock: the device
 * holds no passkey of the account, the other destinations are the owner's. A link to one of them
 * leads to the point of sale; a screen out of the app's destinations (a payment link's page, open
 * to anyone, pushed over it) stays. While an invoice shows, a removal reaches the device at once
 * (useMembershipWatch).
 */
export function MemberShell() {
  useMembershipSync();
  // The proof of the business's domain, which the point of sale shows by its QR code.
  useDeviceDomainSync(profileAccount(usePosProfile().profile));
  const pathname = usePathname();
  // While an invoice shows, or waits on another screen: a removal stops it at once.
  const invoiceWait = useInvoiceWait();
  useMembershipWatch(pathname.startsWith("/pos/charge") || invoiceWait !== null);
  const destination = destinationOf(pathname);
  const away = destination !== null && !MEMBER_DESTINATIONS.includes(destination);
  // The router of this tree, not the global one: Expo Router 58's is unavailable until the first
  // render has finished, which a link opened at launch is part of.
  const router = useRouter();
  useEffect(() => {
    if (away) router.replace(DESTINATION_HREFS.pos);
  }, [away, router]);
  return <MemberAppShell />;
}
