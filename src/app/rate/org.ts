import { formatPhone } from "@/lib/phone";
import type { getRatingShop } from "@/server/domain/reviews";

/** Only what the public page shows. Settings stay on the server. */
export function publicRatingOrg(o: NonNullable<Awaited<ReturnType<typeof getRatingShop>>>) {
  return { name: o.name, logo: o.hasLogo ? `/api/logo/${o.id}?v=${o.updatedAt.getTime()}` : null, googleUrl: o.settings.googleReviewUrl ?? null, phone: o.phone ? formatPhone(o.phone) : null, wall: !!o.settings.reviews?.wall?.on };
}
