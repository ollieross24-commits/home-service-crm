import "server-only";
import { z } from "zod";
import { and, asc, eq, isNull } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { leadSources, leads, organizations, services } from "@/server/db/schema";
import { systemActor } from "../_core/actor";
import { optEmail, optText } from "../_core/schemas";
import { createLead } from "../leads";
import { rateLimit } from "@/server/security/rate-limit";
import { socialOf, trackingLinkFor } from "../marketing/tracking";
import { isSelfReferral, REFERRAL_CODE_RE, referralsOn, resolveReferrer } from "../referrals";
import type { Result } from "../_core/errors";
import { appUrl } from "@/lib/app-url";

export function quoteFormUrl(slug: string, src?: "qr" | "website") {
  return `${appUrl()}/q/${slug}${src ? `?src=${src}` : ""}`;
}

export async function getQuoteForm(slug: string) {
  const db = systemDb();
  const [org] = await db.select().from(organizations).where(and(eq(organizations.slug, slug), isNull(organizations.deletedAt)));
  if (!org) return null;
  const svc = await db.select({ id: services.id, name: services.name }).from(services).where(and(eq(services.organizationId, org.id), eq(services.active, true))).orderBy(asc(services.sortOrder), asc(services.name));
  return { org: { id: org.id, name: org.name, phone: org.phone, email: org.email, logoUrl: org.logoUrl, website: org.website, slug: org.slug }, services: svc.map((s) => s.name) };
}

const input = z
  .object({
    name: z.string().trim().min(2, "Enter your name").max(120),
    phone: optText(40),
    email: optEmail,
    address: optText(200),
    city: optText(80),
    services: z.union([z.array(z.string()), z.string()]).optional().transform((v) => (Array.isArray(v) ? v : v ? [v] : []).slice(0, 20)),
    message: optText(2000),
    marketingConsent: z.union([z.boolean(), z.literal("on"), z.literal("")]).optional().transform((v) => v === true || v === "on"),
    /** Honeypot: hidden from people, filled in by bots. */
    website: z.string().optional(),
    src: z.enum(["qr", "website"]).optional().catch(undefined),
    /** Tracked QR code the visitor came through. */
    t: z.string().max(16).optional().catch(undefined),
    /** A customer's "refer a neighbour" code. Anything that isn't a well-formed code is dropped. */
    ref: z.string().regex(REFERRAL_CODE_RE).optional().catch(undefined),
  })
  .refine((v) => v.phone || v.email, { message: "Enter a phone number or email so we can reach you", path: ["phone"] });

/** Public "request a quote" submission → a new lead (source Website or QR code). Rate-limited per IP. */
export async function submitQuoteRequest(slug: string, raw: unknown, meta: { ip: string | null }): Promise<Result<{ ok: true }>> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fieldErrors[String(i.path[0] ?? "_")] ??= []).push(i.message);
    return { ok: false, error: { code: "VALIDATION", message: "Please check the highlighted fields.", fieldErrors } };
  }
  const v = parsed.data;
  if (v.website) return { ok: true, data: { ok: true } }; // bot: pretend success, store nothing
  if (!(await rateLimit(`quote:${meta.ip ?? "unknown"}`, 5, 600))) return { ok: false, error: { code: "PRECONDITION", message: "Too many requests. Please try again in a few minutes or call us." } };
  const db = systemDb();
  const [org] = await db.select().from(organizations).where(and(eq(organizations.slug, slug), isNull(organizations.deletedAt)));
  if (!org) return { ok: false, error: { code: "NOT_FOUND", message: "This form isn't available." } };
  const link = await trackingLinkFor(org.id, v.t);
  // A referral counts only inside this business, only while referrals are on, and never for the referrer themselves.
  const referrer = referralsOn(org.settings) ? await resolveReferrer(org.id, v.ref) : null;
  const credited = referrer && !isSelfReferral(referrer, v) ? referrer : null;
  // A link under a social post counts as that network, and anything else with a code is a printed QR code.
  const social = link ? socialOf(link.target) : null;
  const [source] = await db
    .select({ id: leadSources.id })
    .from(leadSources)
    .where(and(eq(leadSources.organizationId, org.id), eq(leadSources.key, credited ? "referral" : (social ?? (v.src === "qr" || link ? "qr" : "website")))));
  const [fallbackSource] = (credited || social) && !source ? await db.select({ id: leadSources.id }).from(leadSources).where(and(eq(leadSources.organizationId, org.id), eq(leadSources.key, "website"))) : [];
  const [first, ...rest] = v.name.split(/\s+/);
  const actor = systemActor(org);
  const r = await createLead(actor, {
    firstName: first,
    lastName: rest.join(" ") || null,
    phone: v.phone,
    email: v.email,
    addressLine1: v.address,
    city: v.city,
    province: v.address ? (org.province ?? null) : null,
    servicesInterested: v.services,
    message: [credited ? `Referred by ${credited.name}` : null, link ? (link.offer ? `Came from "${link.name}" (offer: ${link.offer})` : `Came from "${link.name}"`) : null, v.message].filter(Boolean).join("\n\n") || null,
    sourceId: source?.id ?? fallbackSource?.id ?? null,
    utmSource: social ?? v.src ?? "website",
    utmCampaign: link?.name ?? null,
    allowDuplicate: true,
  } as never);
  if (!r.ok) return r;
  if (link) await db.update(leads).set({ trackingLinkId: link.id }).where(eq(leads.id, r.data.id));
  if (credited) await db.update(leads).set({ referredByCustomerId: credited.id }).where(eq(leads.id, r.data.id));
  if (v.marketingConsent) await db.update(leads).set({ marketingConsentAt: new Date(), marketingConsentSource: `Quote form (${v.src ?? "website"})` }).where(eq(leads.id, r.data.id));
  return { ok: true, data: { ok: true } };
}
