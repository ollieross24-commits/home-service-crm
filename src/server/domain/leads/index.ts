import "server-only";
import { noteExport } from "../history/exports";
import { q } from "@/server/db/qualified";
import { z } from "zod";
import { and, asc, desc, eq, gte, ilike, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { customers, leadSources, leadStages, leads, user } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { normalizePhone } from "@/lib/phone";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { conflict, invalid, notFound, precondition } from "../_core/errors";
import { boolish, displayNameOf, optEmail, optMoneyInput, optText, postalCode, province, uuidOrNull } from "../_core/schemas";
import { validateCustomFields } from "../custom-fields";
import { createCustomerInTx, findDuplicatesTx } from "../customers";
import { slugify } from "@/lib/utils";

const leadFields = {
  firstName: optText(80),
  lastName: optText(80),
  companyName: optText(120),
  email: optEmail,
  phone: optText(40),
  addressLine1: optText(200),
  city: optText(80),
  province: province,
  postalCode: postalCode,
  lat: z.coerce.number().optional().nullable(),
  lng: z.coerce.number().optional().nullable(),
  sourceId: uuidOrNull,
  ownerId: uuidOrNull,
  estimatedValue: optMoneyInput,
  servicesInterested: z.union([z.array(z.string()), z.string()]).optional().transform((v) => (Array.isArray(v) ? v : v ? [v] : []).map((s) => s.trim()).filter(Boolean).slice(0, 20)),
  message: optText(5000),
  utmSource: optText(120),
  utmMedium: optText(120),
  utmCampaign: optText(120),
  customFields: z.record(z.string(), z.unknown()).optional(),
};

const hasIdentity = (v: { firstName: string | null; lastName: string | null; companyName: string | null; email: string | null; phone: string | null }) =>
  Boolean(v.firstName || v.lastName || v.companyName || v.email || v.phone);

export const createLeadInput = z
  .object({ ...leadFields, stageId: uuidOrNull, allowDuplicate: boolish.default(false) })
  .refine(hasIdentity, { message: "Enter a name, phone or email", path: ["firstName"] });

// ---------- Stages & sources ----------

export async function listStages(actor: Actor) {
  return query(actor, null, (tx) => tx.select().from(leadStages).where(eq(leadStages.organizationId, actor.organizationId)).orderBy(asc(leadStages.sortOrder)));
}

export async function listLeadSources(actor: Actor, includeInactive = false) {
  return query(actor, null, (tx) =>
    tx
      .select()
      .from(leadSources)
      .where(and(eq(leadSources.organizationId, actor.organizationId), includeInactive ? undefined : eq(leadSources.active, true)))
      .orderBy(asc(leadSources.sortOrder), asc(leadSources.name)),
  );
}

export const upsertLeadSource = defineCommand({
  name: "leads.upsertSource",
  permission: "settings.manage",
  input: z.object({ id: z.uuid().optional(), name: z.string().trim().min(1).max(60), active: boolish.default(true) }),
  run: async ({ tx, actor }, input) => {
    if (input.id) {
      await tx.update(leadSources).set({ name: input.name, active: input.active }).where(and(eq(leadSources.id, input.id), eq(leadSources.organizationId, actor.organizationId)));
      return { id: input.id };
    }
    const key = `custom_${slugify(input.name).replaceAll("-", "_")}_${Math.random().toString(36).slice(2, 6)}`;
    const [row] = await tx.insert(leadSources).values({ organizationId: actor.organizationId, name: input.name, key, sortOrder: 100 }).returning({ id: leadSources.id });
    return row;
  },
});

export const upsertStage = defineCommand({
  name: "leads.upsertStage",
  permission: "settings.manage",
  input: z.object({ id: z.uuid().optional(), name: z.string().trim().min(1).max(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/), kind: z.enum(["open", "won", "lost"]).default("open") }),
  run: async ({ tx, actor }, input) => {
    if (input.id) {
      await tx.update(leadStages).set({ name: input.name, color: input.color, kind: input.kind }).where(and(eq(leadStages.id, input.id), eq(leadStages.organizationId, actor.organizationId)));
      return { id: input.id };
    }
    const [{ max }] = await tx.select({ max: sql<number>`coalesce(max(sort_order), 0)::int` }).from(leadStages).where(eq(leadStages.organizationId, actor.organizationId));
    const [row] = await tx.insert(leadStages).values({ organizationId: actor.organizationId, name: input.name, color: input.color, kind: input.kind, sortOrder: max + 1 }).returning({ id: leadStages.id });
    return row;
  },
});

async function firstOpenStage(tx: Tx, orgId: string) {
  const [s] = await tx.select({ id: leadStages.id }).from(leadStages).where(and(eq(leadStages.organizationId, orgId), eq(leadStages.kind, "open"))).orderBy(asc(leadStages.sortOrder)).limit(1);
  if (!s) throw precondition("Add at least one open lead stage in Settings.");
  return s.id;
}

// ---------- Commands ----------

export const createLead = defineCommand({
  name: "leads.create",
  permission: "leads.create",
  input: createLeadInput,
  run: async ({ tx, actor, emit }, input) => {
    if (!input.allowDuplicate) {
      const dups = await findDuplicatesTx(tx, actor.organizationId, { email: input.email, phone: input.phone, includeLeads: true });
      if (dups.length) throw conflict(`Possible duplicate of ${dups[0].kind} ${dups[0].name} (${dups[0].reason.toLowerCase()}).`);
    }
    const stageId = input.stageId ?? (await firstOpenStage(tx, actor.organizationId));
    const custom = await validateCustomFields(tx, actor.organizationId, "lead", input.customFields);
    const [row] = await tx
      .insert(leads)
      .values({
        organizationId: actor.organizationId,
        firstName: input.firstName,
        lastName: input.lastName,
        companyName: input.companyName,
        displayName: displayNameOf(input) === "Unnamed" ? (input.phone ?? input.email ?? "Unnamed") : displayNameOf(input),
        email: input.email,
        phone: input.phone,
        phoneNormalized: normalizePhone(input.phone),
        addressLine1: input.addressLine1,
        city: input.city,
        province: input.province,
        postalCode: input.postalCode,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        stageId,
        sourceId: input.sourceId,
        ownerId: input.ownerId ?? actor.userId,
        estimatedValueCents: input.estimatedValue,
        servicesInterested: input.servicesInterested,
        message: input.message,
        utmSource: input.utmSource,
        utmMedium: input.utmMedium,
        utmCampaign: input.utmCampaign,
        customFields: custom,
        createdBy: actor.userId,
      })
      .returning({ id: leads.id, displayName: leads.displayName });
    await emit({ type: "lead.created", entityType: "lead", entityId: row.id, payload: { name: row.displayName, sourceId: input.sourceId } });
    return row;
  },
});

export const updateLead = defineCommand({
  name: "leads.update",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), ...leadFields, lostReason: optText(500) }).refine(hasIdentity, { message: "Enter a name, phone or email", path: ["firstName"] }),
  run: async ({ tx, actor, emit }, input) => {
    const [cur] = await tx.select().from(leads).where(and(eq(leads.id, input.id), eq(leads.organizationId, actor.organizationId), isNull(leads.deletedAt)));
    if (!cur) throw notFound("Lead");
    const custom = await validateCustomFields(tx, actor.organizationId, "lead", input.customFields ?? (cur.customFields as Record<string, unknown>));
    const { id, estimatedValue, customFields: _cf, ...rest } = input;
    void _cf;
    const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
    const addressChanged =
      norm(cur.addressLine1) !== norm(rest.addressLine1) || norm(cur.city) !== norm(rest.city) || norm(cur.province) !== norm(rest.province) || norm(cur.postalCode) !== norm(rest.postalCode);
    const pointChanged = (rest.lat ?? null) !== cur.lat || (rest.lng ?? null) !== cur.lng;
    // An edited address with no new map point gets looked up again; the old point would put the pin in the wrong place.
    if (addressChanged && rest.lat == null) Object.assign(rest, { lat: null, lng: null });
    // Saving the form without a point (older screens) keeps the one on file when the address didn't change.
    if (!addressChanged && rest.lat == null) Object.assign(rest, { lat: cur.lat, lng: cur.lng });
    await tx
      .update(leads)
      .set({
        ...rest,
        displayName: displayNameOf(input) === "Unnamed" ? (input.phone ?? input.email ?? "Unnamed") : displayNameOf(input),
        phoneNormalized: normalizePhone(input.phone),
        estimatedValueCents: estimatedValue,
        customFields: custom,
      })
      .where(eq(leads.id, id));
    await emit({ type: "lead.updated", entityType: "lead", entityId: id, payload: { addressChanged: addressChanged || (pointChanged && rest.lat != null) } });
  },
});

export const moveLeadStage = defineCommand({
  name: "leads.moveStage",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), stageId: z.uuid(), lostReason: optText(500) }),
  run: async ({ tx, actor, emit }, input) => {
    const [cur] = await tx.select().from(leads).where(and(eq(leads.id, input.id), eq(leads.organizationId, actor.organizationId), isNull(leads.deletedAt)));
    if (!cur) throw notFound("Lead");
    const [stage] = await tx.select().from(leadStages).where(and(eq(leadStages.id, input.stageId), eq(leadStages.organizationId, actor.organizationId)));
    if (!stage) throw notFound("Stage");
    if (cur.stageId === stage.id) return;
    await tx
      .update(leads)
      .set({ stageId: stage.id, stageChangedAt: new Date(), lostReason: stage.kind === "lost" ? (input.lostReason ?? cur.lostReason) : null })
      .where(eq(leads.id, cur.id));
    await emit({ type: "lead.stage_changed", entityType: "lead", entityId: cur.id, payload: { fromStageId: cur.stageId, toStageId: stage.id, toKind: stage.kind } });
  },
});

export const markLeadContacted = defineCommand({
  name: "leads.markContacted",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.update(leads).set({ lastContactedAt: new Date() }).where(and(eq(leads.id, input.id), eq(leads.organizationId, actor.organizationId)));
  },
});

export const deleteLead = defineCommand({
  name: "leads.delete",
  permission: "leads.delete",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor, emit }, input) => {
    const res = await tx.update(leads).set({ deletedAt: new Date() }).where(and(eq(leads.id, input.id), eq(leads.organizationId, actor.organizationId), isNull(leads.deletedAt))).returning({ id: leads.id });
    if (!res.length) throw notFound("Lead");
    await emit({ type: "lead.deleted", entityType: "lead", entityId: input.id });
  },
});

/**
 * Convert a lead into a customer (or link it to an existing customer), carrying over contact info,
 * address and source. The lead moves to the first "won" stage.
 */
export const convertLead = defineCommand({
  name: "leads.convert",
  permission: "customers.create",
  input: z.object({ id: z.uuid(), existingCustomerId: uuidOrNull }),
  run: async (ctx, input) => {
    const { tx, actor, emit } = ctx;
    const [lead] = await tx.select().from(leads).where(and(eq(leads.id, input.id), eq(leads.organizationId, actor.organizationId), isNull(leads.deletedAt)));
    if (!lead) throw notFound("Lead");
    if (lead.customerId) return { customerId: lead.customerId, created: false };
    let customerId = input.existingCustomerId;
    let addressId: string | null = null;
    if (!customerId) {
      const created = await createCustomerInTx(ctx, {
        firstName: lead.firstName,
        lastName: lead.lastName,
        companyName: lead.companyName,
        type: lead.companyName && !lead.firstName ? "commercial" : "residential",
        email: lead.email,
        phone: lead.phone,
        leadSourceId: lead.sourceId,
        referredByCustomerId: lead.referredByCustomerId,
        address: lead.addressLine1 ? { line1: lead.addressLine1, city: lead.city, province: lead.province, postalCode: lead.postalCode, lat: lead.lat, lng: lead.lng } : null,
      });
      customerId = created.id;
      addressId = created.addressId;
    }
    // An existing customer who came through someone's link is credited to that person, but never over a referrer already on file.
    if (input.existingCustomerId && lead.referredByCustomerId && lead.referredByCustomerId !== customerId)
      await tx.update(customers).set({ referredByCustomerId: lead.referredByCustomerId }).where(and(eq(customers.id, customerId!), eq(customers.organizationId, actor.organizationId), isNull(customers.referredByCustomerId)));
    // Their first answer stays: somebody who comes back years later didn't find the business a second time.
    if (lead.heardAbout) await tx.update(customers).set({ heardAbout: lead.heardAbout }).where(and(eq(customers.id, customerId!), eq(customers.organizationId, actor.organizationId), isNull(customers.heardAbout)));
    if (lead.marketingConsentAt)
      await tx.update(customers).set({ marketingConsentAt: lead.marketingConsentAt, marketingConsentSource: lead.marketingConsentSource }).where(and(eq(customers.id, customerId!), isNull(customers.marketingConsentAt)));
    const [won] = await tx.select({ id: leadStages.id }).from(leadStages).where(and(eq(leadStages.organizationId, actor.organizationId), eq(leadStages.kind, "won"))).orderBy(asc(leadStages.sortOrder)).limit(1);
    await tx
      .update(leads)
      .set({ customerId, convertedAt: new Date(), ...(won ? { stageId: won.id, stageChangedAt: new Date() } : {}) })
      .where(eq(leads.id, lead.id));
    await emit({ type: "lead.converted", entityType: "lead", entityId: lead.id, payload: { customerId } });
    return { customerId: customerId!, addressId, created: !input.existingCustomerId };
  },
});

// ---------- Queries ----------

export type LeadFilters = { q?: string; sourceId?: string; ownerId?: string; stageId?: string; from?: Date; to?: Date; includeClosed?: boolean };

function leadWhere(actor: Actor, f: LeadFilters): SQL {
  const conds: (SQL | undefined)[] = [eq(leads.organizationId, actor.organizationId), isNull(leads.deletedAt)];
  if (f.sourceId) conds.push(eq(leads.sourceId, f.sourceId));
  if (f.ownerId) conds.push(eq(leads.ownerId, f.ownerId));
  if (f.stageId) conds.push(eq(leads.stageId, f.stageId));
  if (f.from) conds.push(gte(leads.createdAt, f.from));
  if (f.to) conds.push(lt(leads.createdAt, f.to));
  if (f.q?.trim()) {
    const q = f.q.trim();
    const digits = q.replace(/\D/g, "");
    conds.push(or(ilike(leads.displayName, `%${q}%`), ilike(leads.email, `%${q}%`), ilike(leads.addressLine1, `%${q}%`), digits.length >= 3 ? ilike(leads.phoneNormalized, `%${digits}%`) : undefined));
  }
  return and(...conds)!;
}

export async function listLeads(actor: Actor, f: LeadFilters = {}, limit = 500) {
  return query(actor, "leads.view", (tx) =>
    tx
      .select({
        id: leads.id,
        displayName: leads.displayName,
        email: leads.email,
        phone: leads.phone,
        addressLine1: leads.addressLine1,
        city: leads.city,
        stageId: leads.stageId,
        stageName: leadStages.name,
        stageKind: leadStages.kind,
        stageColor: leadStages.color,
        sourceId: leads.sourceId,
        sourceName: leadSources.name,
        ownerId: leads.ownerId,
        ownerName: user.name,
        estimatedValueCents: leads.estimatedValueCents,
        servicesInterested: leads.servicesInterested,
        customerId: leads.customerId,
        createdAt: leads.createdAt,
        stageChangedAt: leads.stageChangedAt,
        lastContactedAt: leads.lastContactedAt,
        openTasks: sql<number>`(select count(*)::int from tasks t where t.entity_type = 'lead' and t.entity_id = ${q(leads.id)} and t.completed_at is null and t.deleted_at is null)`,
      })
      .from(leads)
      .innerJoin(leadStages, eq(leadStages.id, leads.stageId))
      .leftJoin(leadSources, eq(leadSources.id, leads.sourceId))
      .leftJoin(user, eq(user.id, leads.ownerId))
      .where(leadWhere(actor, f))
      .orderBy(desc(leads.createdAt))
      .limit(limit),
  );
}

export type LeadRow = Awaited<ReturnType<typeof listLeads>>[number];

export async function getLead(actor: Actor, id: string) {
  return query(actor, "leads.view", async (tx) => {
    const [row] = await tx
      .select({ lead: leads, stageName: leadStages.name, stageKind: leadStages.kind, sourceName: leadSources.name, ownerName: user.name })
      .from(leads)
      .innerJoin(leadStages, eq(leadStages.id, leads.stageId))
      .leftJoin(leadSources, eq(leadSources.id, leads.sourceId))
      .leftJoin(user, eq(user.id, leads.ownerId))
      .where(and(eq(leads.id, id), eq(leads.organizationId, actor.organizationId), isNull(leads.deletedAt)));
    if (!row) throw notFound("Lead");
    const duplicates = await findDuplicatesTx(tx, actor.organizationId, { email: row.lead.email, phone: row.lead.phone, excludeLeadId: id, includeLeads: true });
    return { ...row, duplicates };
  });
}

/** Funnel: how many leads created in the period reached each stage (by sort order) and conversion rates by source. */
export async function leadFunnel(actor: Actor, f: LeadFilters = {}) {
  return query(actor, "leads.view", async (tx) => {
    const stages = await tx.select().from(leadStages).where(eq(leadStages.organizationId, actor.organizationId)).orderBy(asc(leadStages.sortOrder));
    const counts = await tx
      .select({ stageId: leads.stageId, n: sql<number>`count(*)::int`, value: sql<number>`coalesce(sum(estimated_value_cents),0)::bigint` })
      .from(leads)
      .where(leadWhere(actor, f))
      .groupBy(leads.stageId);
    const byStage = new Map(counts.map((c) => [c.stageId, c]));
    const total = counts.reduce((s, c) => s + c.n, 0);
    // "reached" = currently in this stage or any later open/won stage (lost excluded from progression)
    const openWon = stages.filter((s) => s.kind !== "lost");
    const funnel = openWon.map((s, i) => {
      const reached = openWon.slice(i).reduce((acc, st) => acc + (byStage.get(st.id)?.n ?? 0), 0);
      return { stageId: s.id, name: s.name, color: s.color, kind: s.kind, current: byStage.get(s.id)?.n ?? 0, reached, valueCents: Number(byStage.get(s.id)?.value ?? 0) };
    });
    const lost = stages.filter((s) => s.kind === "lost").reduce((acc, s) => acc + (byStage.get(s.id)?.n ?? 0), 0);
    const bySource = await tx
      .select({
        sourceId: leads.sourceId,
        name: sql<string>`coalesce(${leadSources.name}, 'Unknown')`,
        total: sql<number>`count(*)::int`,
        converted: sql<number>`count(${leads.customerId})::int`,
      })
      .from(leads)
      .leftJoin(leadSources, eq(leadSources.id, leads.sourceId))
      .where(leadWhere(actor, f))
      .groupBy(leads.sourceId, leadSources.name)
      .orderBy(desc(sql`count(*)`));
    return { total, lost, funnel, bySource };
  });
}

// ---------- CSV import / export ----------

const CSV_HEADERS = ["First name", "Last name", "Company", "Email", "Phone", "Address", "City", "Province", "Postal code", "Source", "Stage", "Estimated value", "Services", "Notes", "Created"];

export async function exportLeadsCsv(actor: Actor, f: LeadFilters = {}) {
  const rows = await query(actor, "leads.export", (tx) =>
    tx
      .select({ l: leads, stage: leadStages.name, source: leadSources.name })
      .from(leads)
      .innerJoin(leadStages, eq(leadStages.id, leads.stageId))
      .leftJoin(leadSources, eq(leadSources.id, leads.sourceId))
      .where(leadWhere(actor, f))
      .orderBy(desc(leads.createdAt)),
  );
  await noteExport(actor, "leads", rows.length);
  const { toCsv } = await import("@/lib/csv");
  return toCsv([
    CSV_HEADERS,
    ...rows.map(({ l, stage, source }) => [
      l.firstName,
      l.lastName,
      l.companyName,
      l.email,
      l.phone,
      l.addressLine1,
      l.city,
      l.province,
      l.postalCode,
      source,
      stage,
      l.estimatedValueCents != null ? (l.estimatedValueCents / 100).toFixed(2) : "",
      l.servicesInterested.join("; "),
      l.message,
      l.createdAt.toISOString(),
    ]),
  ]);
}

const HEADER_ALIASES: Record<string, string> = {
  "first name": "firstName",
  first: "firstName",
  firstname: "firstName",
  "last name": "lastName",
  last: "lastName",
  lastname: "lastName",
  name: "fullName",
  "full name": "fullName",
  company: "companyName",
  "company name": "companyName",
  email: "email",
  "email address": "email",
  phone: "phone",
  "phone number": "phone",
  mobile: "phone",
  address: "addressLine1",
  street: "addressLine1",
  "address line 1": "addressLine1",
  city: "city",
  province: "province",
  state: "province",
  "postal code": "postalCode",
  postal: "postalCode",
  zip: "postalCode",
  notes: "message",
  message: "message",
  "estimated value": "estimatedValue",
  value: "estimatedValue",
  source: "source",
};

export type ImportResult = { created: number; skippedDuplicates: number; errors: { row: number; message: string }[] };

/**
 * Import leads from CSV text. Rows matching an existing customer/lead by phone or email are skipped
 * unless `allowDuplicates`. Each row is validated independently; valid rows are imported in one transaction.
 */
export const importLeadsCsv = defineCommand({
  name: "leads.importCsv",
  permission: "leads.import",
  input: z.object({ csv: z.string().min(1, "The file is empty").max(5_000_000), allowDuplicates: boolish.default(false), defaultSourceId: uuidOrNull }),
  run: async ({ tx, actor, emit }, input) => {
    const { parseCsv } = await import("@/lib/csv");
    const table = parseCsv(input.csv);
    if (table.length < 2) throw invalid("The file needs a header row and at least one lead.");
    const header = table[0].map((h) => HEADER_ALIASES[h.trim().toLowerCase()] ?? null);
    if (!header.some((h) => h && ["firstName", "fullName", "email", "phone", "companyName"].includes(h))) {
      throw invalid("Couldn't find name, email or phone columns. Use headers like First name, Last name, Email, Phone.");
    }
    if (table.length - 1 > 5000) throw invalid("Import up to 5,000 leads at a time.");
    const sources = await tx.select().from(leadSources).where(eq(leadSources.organizationId, actor.organizationId));
    const importSource = sources.find((s) => s.key === "import");
    const stageId = await firstOpenStage(tx, actor.organizationId);
    const result: ImportResult = { created: 0, skippedDuplicates: 0, errors: [] };
    const seenPhones = new Set<string>();
    const seenEmails = new Set<string>();
    for (let r = 1; r < table.length; r++) {
      const cells = table[r];
      if (cells.every((c) => !c.trim())) continue;
      const rec: Record<string, string> = {};
      header.forEach((h, i) => {
        if (h && cells[i]?.trim()) rec[h] = cells[i].trim();
      });
      if (rec.fullName && !rec.firstName) {
        const parts = rec.fullName.split(/\s+/);
        rec.firstName = parts.shift() ?? "";
        rec.lastName = parts.join(" ");
      }
      const sourceName = rec.source?.toLowerCase();
      const sourceId = (sourceName && sources.find((s) => s.name.toLowerCase() === sourceName)?.id) || input.defaultSourceId || importSource?.id || null;
      const parsed = createLeadInput.safeParse({ ...rec, sourceId, stageId, allowDuplicate: true });
      if (!parsed.success) {
        result.errors.push({ row: r + 1, message: parsed.error.issues[0]?.message ?? "Invalid row" });
        continue;
      }
      const d = parsed.data;
      const phoneN = normalizePhone(d.phone);
      if (!input.allowDuplicates) {
        if ((phoneN && seenPhones.has(phoneN)) || (d.email && seenEmails.has(d.email))) {
          result.skippedDuplicates++;
          continue;
        }
        const dups = await findDuplicatesTx(tx, actor.organizationId, { email: d.email, phone: d.phone, includeLeads: true });
        if (dups.length) {
          result.skippedDuplicates++;
          continue;
        }
      }
      if (phoneN) seenPhones.add(phoneN);
      if (d.email) seenEmails.add(d.email);
      const [made] = await tx.insert(leads).values({
        organizationId: actor.organizationId,
        firstName: d.firstName,
        lastName: d.lastName,
        companyName: d.companyName,
        displayName: displayNameOf(d) === "Unnamed" ? (d.phone ?? d.email ?? "Unnamed") : displayNameOf(d),
        email: d.email,
        phone: d.phone,
        phoneNormalized: phoneN,
        addressLine1: d.addressLine1,
        city: d.city,
        province: d.province,
        postalCode: d.postalCode,
        stageId,
        sourceId,
        ownerId: actor.userId,
        estimatedValueCents: d.estimatedValue,
        message: d.message,
        createdBy: actor.userId,
      }).returning({ id: leads.id });
      result.created++;
      // Each imported lead with an address goes on the map (not "lead.created": that would auto-reply to everyone).
      if (d.addressLine1) await emit({ type: "lead.imported", entityType: "lead", entityId: made.id });
    }
    await emit({ type: "leads.imported", payload: { created: result.created, skipped: result.skippedDuplicates, errors: result.errors.length } });
    return result;
  },
});
