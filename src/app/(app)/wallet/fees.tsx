import { Redirect } from "expo-router";

import { FeesReceivedScreen } from "@/features/fees/FeesReceivedScreen";
import { usePosProfile } from "@/features/terminal/pos";
import { isMemberProfile } from "@/lib/terminal/model";

/** The fees received on sattle.me's own account, the owner's only. */
export default function FeesRoute() {
  const { profile } = usePosProfile();
  return isMemberProfile(profile) ? <Redirect href="/wallet" /> : <FeesReceivedScreen />;
}
