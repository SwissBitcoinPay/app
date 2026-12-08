import type { ImageView } from "@/lib/media/image";

/**
 * What a payer's page shows at its top: the business's full logo and its light version, as the
 * link (or the checkout record) names them, read on the link's relays (`relays`). Absent from the
 * link: none (null).
 */
export type LinkLogo = {
  /** The business's name: the logo's, for screen readers. */
  name: string;
  logo: ImageView;
  logoOnDark: ImageView | null;
  relays: readonly string[];
};
