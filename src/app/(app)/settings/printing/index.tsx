import { MemberRubricScreen } from "@/features/settings/MemberSettings";
import { OwnerRubricScreen } from "@/features/settings/RubricScreen";
import { usePosProfile } from "@/features/terminal/pos";
import { isMemberProfile } from "@/lib/terminal/model";

/**
 * "Printing" of "Settings", on a phone: the merchant's, or an employee's on its own device
 * (src/features/receipt/PrintingSettings.tsx).
 */
export default function SettingsPrinting() {
  const { profile } = usePosProfile();
  return isMemberProfile(profile) ? (
    <MemberRubricScreen rubric="printing" />
  ) : (
    <OwnerRubricScreen rubric="printing" />
  );
}
