import type { Metadata } from "next";
import QRCode from "qrcode";
import { requirePagePermission } from "@/server/auth/context";
import { aiReady } from "@/server/domain/ai";
import { appUrl } from "@/lib/app-url";
import { can } from "@/server/domain/_core/actor";
import { reviewOverview, shareUrl } from "@/server/domain/reviews";
import { ReviewsView } from "./reviews-view";

export const metadata: Metadata = { title: "Reviews" };

const SHOW = ["all", "low", "waiting", "words"] as const;

export default async function ReviewsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const actor = await requirePagePermission("marketing.view");
  const { show: raw } = await searchParams;
  const show = SHOW.find((s) => s === raw) ?? "all";
  const o = await reviewOverview(actor, { show });
  const link = shareUrl(o.org.slug);
  return (
    <ReviewsView
      show={show}
      tz={actor.timezone}
      link={link}
      qr={await QRCode.toDataURL(link, { width: 800, margin: 2 })}
      settings={{ googleReviewUrl: o.org.settings.googleReviewUrl ?? "", starsFirst: o.org.settings.reviews?.starsFirst ?? true }}
      wall={{ on: !!o.org.settings.reviews?.wall?.on, dark: !!o.org.settings.reviews?.wall?.dark }}
      wallCode={`<script src="${appUrl()}/reviews.js" data-reviews="${o.org.slug}" async></script>`}
      wallLink={`${appUrl()}/praise/${o.org.slug}`}
      summary={o.summary}
      sent={o.sent}
      rows={o.rows.map(({ r, customer, jobNumber, handledByName }) => ({
        id: r.id, who: customer ?? r.name ?? r.quoteName ?? "Someone", customerId: r.customerId, jobId: r.jobId, jobNumber, rating: r.rating, comment: r.comment, wantsContact: r.wantsContact, contact: r.contact, wentToGoogle: !!r.googleAt,
        at: (r.answeredAt ?? r.createdAt).toISOString(), handledAt: r.handledAt?.toISOString() ?? null, handledBy: handledByName,
        words: r.quote && r.quoteAt ? { quote: r.quote, name: r.quoteName ?? "", at: r.quoteAt.toISOString(), shown: !!r.shownAt } : null,
      }))}
      ai={can(actor, "marketing.manage") && (await aiReady(actor.organizationId))}
      canText={can(actor, "inbox.send")}
      canSend={can(actor, "marketing.send")}
      canManage={can(actor, "marketing.manage")}
      canSet={can(actor, "settings.manage")}
    />
  );
}
