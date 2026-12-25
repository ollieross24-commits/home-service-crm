import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { files, formSubmissions, leadSources, leads, organizations, services, webForms, type FormField, type FormSettings } from "@/server/db/schema";
import { sniffType, storage } from "@/server/integrations/storage";
import { generateToken } from "@/server/auth/tokens";
import { rateLimit } from "@/server/security/rate-limit";
import { q } from "@/server/db/qualified";
import { defineCommand, query } from "../_core/command";
import { systemActor, type Actor } from "../_core/actor";
import { notFound, type Result } from "../_core/errors";
import { createLead } from "../leads";
import { appUrl } from "@/lib/app-url";
import { webUrl } from "../_core/schemas";
import { AI_FIELDS, EMPTY_OFFER, heardField, heardSource, offerInput, readOpenAnswers } from "@/lib/ad-pages";

export const FIELD_TYPES = ["text", "textarea", "email", "phone", "number", "date", "select", "checkboxes", "address", "photos"] as const;

/** Photos a visitor can attach to one submission. Browsers shrink them first, so a full set stays well under 4 MB. */
export const MAX_FORM_PHOTOS = 6;
const MAX_FORM_PHOTO_BYTES = 8 * 1024 * 1024;
const PHOTO_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" };
export type FormPhoto = { fieldId: string; name: string; bytes: Uint8Array };
export const FIELD_MAPS = ["fullName", "firstName", "lastName", "company", "email", "phone", "address", "city", "postalCode", "services", "message", "heardAbout", "none"] as const;

export function formUrls(publicId: string) {
  const base = appUrl();
  return { page: `${base}/f/${publicId}`, submit: `${base}/api/forms/${publicId}`, script: `${base}/embed.js` };
}

const fieldSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]{1,40}$/, "Field ids are lowercase letters, numbers and _"),
  label: z.string().trim().min(1, "Every question needs a label").max(200),
  type: z.enum(FIELD_TYPES),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  placeholder: z.string().max(120).optional(),
  mapTo: z.enum(FIELD_MAPS).default("none"),
});

const formInput = z
  .object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1, "Name the form").max(100),
    fields: z.array(fieldSchema).min(1, "Add at least one question").max(40),
    settings: z.object({
      kind: z.enum(["landing", "ai"]).optional(),
      offer: offerInput.optional(),
      brief: z.string().trim().max(3000).optional(),
      title: z.string().max(120).optional(),
      intro: z.string().max(1000).optional(),
      submitLabel: z.string().max(40).optional(),
      successMessage: z.string().max(500).optional(),
      redirectUrl: z.union([webUrl(), z.literal("")]).optional(),
      sourceKey: z.string().max(40).optional(),
      askConsent: z.boolean().optional(),
      accentColor: z.union([z.string().regex(/^#[0-9a-f]{6}$/i), z.literal("")]).optional(),
      theme: z.enum(["light", "dark"]).optional(),
      corners: z.enum(["square", "soft", "round"]).optional(),
      font: z.enum(["site", "system", "serif"]).optional(),
      fieldStyle: z.enum(["outline", "filled", "underline"]).optional(),
      background: z.union([z.string().regex(/^#[0-9a-f]{6}$/i), z.literal("transparent"), z.literal("")]).optional(),
      textColor: z.union([z.string().regex(/^#[0-9a-f]{6}$/i), z.literal("")]).optional(),
      card: z.enum(["plain", "outlined", "shadow"]).optional(),
      button: z.enum(["solid", "outline", "pill"]).optional(),
      density: z.enum(["compact", "comfortable", "roomy"]).optional(),
      textSize: z.enum(["small", "medium", "large"]).optional(),
    }),
    active: z.boolean().default(true),
  })
  .refine((v) => new Set(v.fields.map((f) => f.id)).size === v.fields.length, { message: "Two questions have the same id", path: ["fields"] })
  .refine((v) => v.fields.some((f) => ["email", "phone"].includes(f.mapTo)), { message: "Add a phone or email question so you can reach people", path: ["fields"] })
  .refine((v) => v.fields.every((f) => !["select", "checkboxes"].includes(f.type) || (f.options?.length ?? 0) > 0), { message: "Choice questions need options", path: ["fields"] });

export const saveForm = defineCommand({
  name: "forms.save",
  permission: "settings.manage",
  input: formInput,
  run: async ({ tx, actor, emit }, input) => {
    const values = { name: input.name, fields: input.fields as FormField[], settings: input.settings as FormSettings, active: input.active };
    if (input.id) {
      const [f] = await tx.update(webForms).set(values).where(and(eq(webForms.id, input.id), eq(webForms.organizationId, actor.organizationId))).returning({ id: webForms.id, publicId: webForms.publicId });
      if (!f) throw notFound("Form");
      return f;
    }
    const [f] = await tx.insert(webForms).values({ organizationId: actor.organizationId, ...values, publicId: generateToken().slice(0, 16) }).returning({ id: webForms.id, publicId: webForms.publicId });
    await emit({ type: "form.created", entityType: "web_form", entityId: f.id });
    return f;
  },
});

/** The same page again for another offer or ad. It has its own address, so its leads are counted apart. */
export const copyForm = defineCommand({
  name: "forms.copy",
  permission: "settings.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor, emit }, input) => {
    const [f] = await tx.select().from(webForms).where(and(eq(webForms.id, input.id), eq(webForms.organizationId, actor.organizationId)));
    if (!f) throw notFound("Form");
    const [r] = await tx.insert(webForms).values({ organizationId: actor.organizationId, name: `${f.name.slice(0, 93)} (copy)`, fields: f.fields, settings: f.settings, active: f.active, publicId: generateToken().slice(0, 16) }).returning({ id: webForms.id });
    await emit({ type: "form.created", entityType: "web_form", entityId: r.id });
    return r;
  },
});

export const deleteForm = defineCommand({
  name: "forms.delete",
  permission: "settings.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.delete(webForms).where(and(eq(webForms.id, input.id), eq(webForms.organizationId, actor.organizationId)));
  },
});

/** A starting point: contact details, address, the price book's services and a notes box. */
export async function defaultFormFields(actor: Actor): Promise<FormField[]> {
  const svc = await query(actor, null, (tx) => tx.select({ name: services.name }).from(services).where(and(eq(services.organizationId, actor.organizationId), eq(services.active, true))).orderBy(asc(services.sortOrder)));
  return [
    { id: "name", label: "Your name", type: "text", required: true, mapTo: "fullName" },
    { id: "phone", label: "Phone", type: "phone", required: false, mapTo: "phone" },
    { id: "email", label: "Email", type: "email", required: false, mapTo: "email" },
    { id: "address", label: "Address", type: "address", required: false, mapTo: "address" },
    ...(svc.length ? [{ id: "services", label: "What do you need?", type: "checkboxes" as const, required: false, options: svc.map((s) => s.name), mapTo: "services" as const }] : []),
    { id: "message", label: "Anything else we should know?", type: "textarea", required: false, mapTo: "message" },
    { id: "photos", label: "Photos of the job (optional)", type: "photos", required: false, mapTo: "none" },
  ];
}

/** A landing page to start from. Ads get fewer questions: every extra one loses people. */
export async function landingStart(actor: Actor): Promise<{ name: string; fields: FormField[]; settings: FormSettings }> {
  const all = await defaultFormFields(actor);
  const keep = all.filter((f) => ["name", "phone", "email", "address", "services"].includes(f.id)).map((f) => (f.id === "phone" ? { ...f, required: true } : f));
  return {
    name: "Ad landing page",
    fields: [...keep, heardField()],
    settings: { kind: "landing", offer: EMPTY_OFFER, title: "Get your free quote", submitLabel: "Get my quote", sourceKey: "website", askConsent: true, card: "shadow", density: "comfortable" },
  };
}

/** A page somebody's own AI designs. The fields are the ones Squall fills in by itself; any other question is welcome. */
export const aiStart = (): { name: string; fields: FormField[]; settings: FormSettings } => ({ name: "Page made by my AI", fields: AI_FIELDS, settings: { kind: "ai", sourceKey: "website", askConsent: true } });

export async function listForms(actor: Actor) {
  return query(actor, "settings.view", (tx) =>
    tx
      .select({
        f: webForms,
        submissions: sql<number>`(select count(*)::int from form_submissions s where s.form_id = ${q(webForms.id)})`,
        last: sql<Date | null>`(select max(created_at) from form_submissions s where s.form_id = ${q(webForms.id)})`,
      })
      .from(webForms)
      .where(eq(webForms.organizationId, actor.organizationId))
      .orderBy(asc(webForms.createdAt)),
  );
}

export async function getForm(actor: Actor, id: string) {
  return query(actor, "settings.view", async (tx) => {
    const [f] = await tx.select().from(webForms).where(and(eq(webForms.id, id), eq(webForms.organizationId, actor.organizationId)));
    if (!f) throw notFound("Form");
    const subs = await tx.select({ s: formSubmissions, lead: leads.displayName }).from(formSubmissions).leftJoin(leads, eq(leads.id, formSubmissions.leadId)).where(eq(formSubmissions.formId, id)).orderBy(desc(formSubmissions.createdAt)).limit(50);
    const [o] = await tx.select({ phone: organizations.phone }).from(organizations).where(eq(organizations.id, actor.organizationId));
    return { form: f, submissions: subs, orgPhone: o?.phone ?? null };
  });
}

/** The public view of a form (no login). */
export async function getPublicForm(publicId: string) {
  const [row] = await systemDb().select({ f: webForms, orgName: organizations.name, orgPhone: organizations.phone, orgSettings: organizations.settings }).from(webForms).innerJoin(organizations, eq(organizations.id, webForms.organizationId)).where(eq(webForms.publicId, publicId));
  if (!row || !row.f.active) return null;
  return { publicId, name: row.f.name, fields: row.f.fields, settings: row.f.settings, orgName: row.orgName, orgPhone: row.orgPhone, metaPixelId: row.orgSettings.metaPixelId ?? null };
}

/**
 * People who arrive from an ad are credited to that platform, whatever the form's default source is:
 * a utm_source of facebook/fb/instagram/ig/meta, or Meta's fbclid click id on the page link.
 */
export function adSource(utmSource: string, pageUrl?: string | null): "facebook" | "instagram" | "google" | null {
  const s = utmSource.toLowerCase();
  if (["instagram", "ig"].includes(s)) return "instagram";
  if (["facebook", "fb", "meta", "facebook_ads", "meta_ads"].includes(s)) return "facebook";
  if (["google", "google_ads", "adwords"].includes(s)) return "google";
  if (!pageUrl) return null;
  try {
    const q = new URL(pageUrl).searchParams;
    if (q.get("fbclid")) return "facebook";
    if (q.get("gclid")) return "google";
  } catch {}
  return null;
}

/** The most a lead's own fields hold. */
const FITS: Partial<Record<FormField["mapTo"], number>> = { firstName: 80, lastName: 80, company: 120, phone: 40, city: 80 };

const str = (v: unknown) => (Array.isArray(v) ? v.map(String).join(", ") : v == null ? "" : String(v)).trim();
const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : v == null || v === "" ? [] : String(v).split(/\s*,\s*/)).map((x) => x.trim()).filter(Boolean);

export type SubmitMeta = { ip: string | null; pageUrl?: string | null; referrer?: string | null };

/**
 * Turns one website submission into a lead. Works for the hosted/embedded form and for plain HTML forms on any
 * site that post here. Field values are matched by the question's id (or its label). Spam: honeypot + per-IP limit.
 */
export async function submitForm(publicId: string, sent: Record<string, unknown>, meta: SubmitMeta, photos: FormPhoto[] = []): Promise<Result<{ leadId: string | null; successMessage: string; redirectUrl: string | null }>> {
  const form = await getPublicForm(publicId);
  if (!form) return { ok: false, error: { code: "NOT_FOUND", message: "This form isn't accepting responses." } };
  const ok = (leadId: string | null) => ({ ok: true as const, data: { leadId, successMessage: form.settings.successMessage || "Thanks! We got your request and will be in touch shortly.", redirectUrl: form.settings.redirectUrl || null } });
  const open = form.settings.kind === "ai";
  const { data, extra } = open ? readOpenAnswers(sent) : { data: sent, extra: [] };
  if (str(data._gotcha) || str(data.website_url)) return ok(null); // bots fill hidden fields
  const value = (f: FormField) => data[f.id] ?? data[f.label];
  const errors: Record<string, string[]> = {};
  // Photos: only for photo questions, real image bytes, a few at most.
  const photoFields = new Set(form.fields.filter((f) => f.type === "photos").map((f) => f.id));
  const kept: (FormPhoto & { type: string })[] = [];
  for (const p of photos) {
    if (!photoFields.has(p.fieldId) || p.bytes.byteLength === 0) continue;
    const type = sniffType(p.bytes);
    if (!type || !PHOTO_EXT[type]) errors[p.fieldId] = ["Photos need to be JPG, PNG, WebP or HEIC."];
    else if (p.bytes.byteLength > MAX_FORM_PHOTO_BYTES) errors[p.fieldId] = ["One of the photos is too big. Try a smaller one."];
    else kept.push({ ...p, type });
  }
  if (kept.length > MAX_FORM_PHOTOS) for (const id of photoFields) errors[id] = [`Up to ${MAX_FORM_PHOTOS} photos, please.`];
  for (const f of form.fields) {
    if (f.type === "photos") {
      if (f.required && !errors[f.id] && !kept.some((p) => p.fieldId === f.id)) errors[f.id] = ["Add at least one photo"];
      continue;
    }
    const v = f.type === "checkboxes" ? arr(value(f)) : str(value(f));
    if (f.required && (Array.isArray(v) ? !v.length : !v)) errors[f.id] = ["Required"];
    else if (!Array.isArray(v) && v && f.type === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) errors[f.id] = ["Enter a valid email"];
    else if (!Array.isArray(v) && v && f.type === "phone" && v.replace(/\D/g, "").length < 10) errors[f.id] = ["Enter a 10-digit phone number"];
    else if (!Array.isArray(v) && v.length > 5000) errors[f.id] = ["Too long"];
  }
  if (Object.keys(errors).length) return { ok: false, error: { code: "VALIDATION", message: "Please check the highlighted fields.", fieldErrors: errors } };
  const contact = form.fields.filter((f) => f.mapTo === "email" || f.mapTo === "phone").some((f) => str(value(f)));
  if (!contact) return { ok: false, error: { code: "VALIDATION", message: "Leave a phone number or email so we can reach you.", fieldErrors: Object.fromEntries(form.fields.filter((f) => f.mapTo === "phone" || f.mapTo === "email").map((f) => [f.id, ["Phone or email needed"]])) } };
  if (!(await rateLimit(`form:${publicId}:${meta.ip ?? "unknown"}`, 5, 600))) return { ok: false, error: { code: "PRECONDITION", message: "Too many submissions. Please try again in a few minutes." } };

  const db = systemDb();
  const [row] = await db.select({ f: webForms, org: organizations }).from(webForms).innerJoin(organizations, eq(organizations.id, webForms.organizationId)).where(eq(webForms.publicId, publicId));
  let heard: string | null = null;
  const lead: Record<string, unknown> = { servicesInterested: [] as string[] };
  const notes: string[] = [];
  const answers: Record<string, string | string[]> = {};
  for (const f of form.fields) {
    if (f.type === "photos") {
      const n = kept.filter((p) => p.fieldId === f.id).length;
      if (n) answers[f.id] = n === 1 ? "1 photo" : `${n} photos`;
      continue;
    }
    const raw = value(f);
    const v = f.type === "checkboxes" || (open && f.mapTo === "services") ? arr(raw) : str(raw);
    if (Array.isArray(v) ? !v.length : !v) continue;
    answers[f.id] = v;
    const text = Array.isArray(v) ? v.join(", ") : v;
    switch (f.mapTo) {
      case "fullName": {
        const [first, ...rest] = text.split(/\s+/);
        lead.firstName = first.slice(0, 80);
        lead.lastName = rest.join(" ").slice(0, 80) || null;
        break;
      }
      case "services":
        (lead.servicesInterested as string[]).push(...(Array.isArray(v) ? v : [v]));
        break;
      case "address":
        lead.addressLine1 = text;
        break;
      case "message":
        notes.unshift(text);
        break;
      case "heardAbout":
        heard = text.replace(/\s+/g, " ").slice(0, 200);
        break;
      case "none":
        notes.push(`${f.label}: ${text}`);
        break;
      default:
        // Something that doesn't fit its place, like a whole sentence under Town, is kept in the notes. It never costs the lead.
        if (text.length > (FITS[f.mapTo] ?? 200)) {
          notes.push(`${f.label}: ${text}`);
          break;
        }
        lead[{ firstName: "firstName", lastName: "lastName", company: "companyName", email: "email", phone: "phone", city: "city", postalCode: "postalCode" }[f.mapTo]] = text;
    }
  }
  for (const x of extra) {
    answers[x.label] = x.answer;
    notes.push(`${x.label}: ${x.answer}`);
  }
  const utm = (k: string) => str(data[`utm_${k}`]) || (meta.pageUrl ? (() => { try { return new URL(meta.pageUrl!).searchParams.get(`utm_${k}`) ?? ""; } catch { return ""; } })() : "");
  const sources = await db.select({ id: leadSources.id, key: leadSources.key, name: leadSources.name }).from(leadSources).where(eq(leadSources.organizationId, row.org.id));
  // What brought them is known for sure when they tapped an ad, or when the owner said where this form is used.
  // Otherwise their own answer is better than "website".
  const usual = form.settings.sourceKey || "website";
  const ad = adSource(utm("source"), meta.pageUrl);
  const src = (ad && sources.find((s) => s.key === ad)) || (!ad && usual === "website" && heard ? heardSource(heard, sources) : null) || sources.find((s) => s.key === usual);
  const consent = form.settings.askConsent && ["on", "true", "yes", "1"].includes(str(data._consent || data.marketingConsent).toLowerCase());
  const r = await createLead(systemActor(row.org), {
    ...lead,
    province: lead.addressLine1 ? row.org.province : null,
    message: [`Form: ${form.name}`, ...notes].join("\n").slice(0, 5000),
    sourceId: src?.id ?? null,
    utmSource: utm("source") || "website-form",
    utmMedium: utm("medium") || null,
    utmCampaign: utm("campaign") || null,
    allowDuplicate: true,
  } as never);
  if (!r.ok) return { ok: false, error: { ...r.error, message: r.error.code === "VALIDATION" ? "Please check your details." : r.error.message } };
  if (heard) await db.update(leads).set({ heardAbout: heard }).where(eq(leads.id, r.data.id));
  if (consent) await db.update(leads).set({ marketingConsentAt: new Date(), marketingConsentSource: `Website form: ${form.name}` }).where(eq(leads.id, r.data.id));
  await db.insert(formSubmissions).values({ organizationId: row.org.id, formId: row.f.id, leadId: r.data.id, data: answers, pageUrl: meta.pageUrl?.slice(0, 500) ?? null, referrer: meta.referrer?.slice(0, 500) ?? null });
  // The lead is saved first so a storage hiccup never loses the request; photos that fail are logged and skipped.
  for (const p of kept) {
    const id = crypto.randomUUID();
    const key = `${row.org.id}/${new Date().toISOString().slice(0, 7)}/${id}.${PHOTO_EXT[p.type]}`;
    try {
      await storage().put(key, p.bytes, p.type);
      await db.insert(files).values({
        id,
        organizationId: row.org.id,
        storageKey: key,
        filename: p.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || `photo.${PHOTO_EXT[p.type]}`,
        contentType: p.type,
        sizeBytes: p.bytes.byteLength,
        entityType: "lead",
        entityId: r.data.id,
        kind: "photo",
        caption: form.fields.find((f) => f.id === p.fieldId)?.label ?? null,
      });
    } catch (e) {
      console.error("form photo upload failed", e);
    }
  }
  return ok(r.data.id);
}

