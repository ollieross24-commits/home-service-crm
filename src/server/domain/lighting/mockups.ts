import "server-only";
import { z } from "zod";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { systemDb, type Tx } from "@/server/db/client";
import { customers, estimates, files, leads, lightMockups } from "@/server/db/schema";
import { storage } from "@/server/integrations/storage";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound } from "../_core/errors";
import { uuidOrNull } from "../_core/schemas";
import { DEFAULT_DESIGN, PALETTE_KEYS, PATTERNS, STRAND_STYLES } from "@/lib/mockup";

const pt = z.tuple([z.number().min(-0.1).max(1.1), z.number().min(-0.1).max(1.1)]);
export const designInput = z.object({
  strands: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        points: z.array(pt).min(2).max(300),
        style: z.enum(STRAND_STYLES),
        palette: z.enum(PALETTE_KEYS as [string, ...string[]]),
        custom: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional(),
        pattern: z.enum(PATTERNS),
        size: z.number().min(0.5).max(2),
      }),
    )
    .max(100),
  night: z.number().min(0).max(1),
  brightness: z.number().min(0.5).max(1.5),
  glow: z.number().min(0).max(1),
});

async function mockupIn(tx: Tx, actor: Actor, id: string) {
  const [m] = await tx.select().from(lightMockups).where(and(eq(lightMockups.id, id), eq(lightMockups.organizationId, actor.organizationId), isNull(lightMockups.deletedAt)));
  if (!m) throw notFound("Mockup");
  return m;
}

/** A file uploaded for this mockup (through the upload route, tagged to it). */
async function assertMockupFile(tx: Tx, actor: Actor, mockupId: string, fileId: string) {
  const [f] = await tx
    .select({ id: files.id, contentType: files.contentType })
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.organizationId, actor.organizationId), eq(files.entityType, "light_mockup"), eq(files.entityId, mockupId), isNull(files.deletedAt)));
  if (!f) throw notFound("Photo");
  if (!f.contentType.startsWith("image/")) throw invalid("Choose a photo.");
}

export const createMockup = defineCommand({
  name: "lighting.createMockup",
  permission: "estimates.create",
  input: z.object({ customerId: uuidOrNull, leadId: uuidOrNull, label: z.string().trim().min(1).max(200) }),
  run: async ({ tx, actor }, input) => {
    if (input.customerId) {
      const [c] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, input.customerId), eq(customers.organizationId, actor.organizationId)));
      if (!c) throw notFound("Customer");
    }
    if (input.leadId) {
      const [l] = await tx.select({ id: leads.id }).from(leads).where(and(eq(leads.id, input.leadId), eq(leads.organizationId, actor.organizationId)));
      if (!l) throw notFound("Lead");
    }
    const [m] = await tx
      .insert(lightMockups)
      .values({ organizationId: actor.organizationId, customerId: input.customerId ?? null, leadId: input.leadId ?? null, label: input.label, design: DEFAULT_DESIGN, createdBy: actor.userId })
      .returning({ id: lightMockups.id });
    return { id: m.id };
  },
});

export const setMockupPhoto = defineCommand({
  name: "lighting.setMockupPhoto",
  permission: "estimates.create",
  input: z.object({ id: z.uuid(), fileId: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await mockupIn(tx, actor, input.id);
    await assertMockupFile(tx, actor, input.id, input.fileId);
    await tx.update(lightMockups).set({ photoFileId: input.fileId, imageFileId: null }).where(eq(lightMockups.id, input.id));
  },
});

export const saveMockup = defineCommand({
  name: "lighting.saveMockup",
  permission: "estimates.create",
  input: z.object({ id: z.uuid(), label: z.string().trim().min(1).max(200).optional(), design: designInput, imageFileId: z.uuid().nullable().optional() }),
  run: async ({ tx, actor }, input) => {
    const m = await mockupIn(tx, actor, input.id);
    if (input.imageFileId) await assertMockupFile(tx, actor, m.id, input.imageFileId);
    // The previous rendering is replaced; its file is retired so storage doesn't pile up old versions.
    if (input.imageFileId && m.imageFileId && m.imageFileId !== input.imageFileId) await tx.update(files).set({ deletedAt: new Date() }).where(eq(files.id, m.imageFileId));
    await tx
      .update(lightMockups)
      .set({ label: input.label ?? m.label, design: input.design as never, ...(input.imageFileId !== undefined ? { imageFileId: input.imageFileId } : {}) })
      .where(eq(lightMockups.id, m.id));
  },
});

/** Shows the mockup on a quote (or takes it off with null). The customer sees it on the online quote. */
export const attachMockup = defineCommand({
  name: "lighting.attachMockup",
  permission: "estimates.edit",
  input: z.object({ id: z.uuid(), estimateId: uuidOrNull }),
  run: async ({ tx, actor }, input) => {
    const m = await mockupIn(tx, actor, input.id);
    if (input.estimateId) {
      const [e] = await tx.select({ id: estimates.id }).from(estimates).where(and(eq(estimates.id, input.estimateId), eq(estimates.organizationId, actor.organizationId), isNull(estimates.deletedAt)));
      if (!e) throw notFound("Estimate");
      if (!m.imageFileId) throw invalid("Save the mockup first.");
    }
    await tx.update(lightMockups).set({ estimateId: input.estimateId ?? null }).where(eq(lightMockups.id, m.id));
  },
});

export const deleteMockup = defineCommand({
  name: "lighting.deleteMockup",
  permission: "estimates.create",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await mockupIn(tx, actor, id);
    await tx.update(lightMockups).set({ deletedAt: new Date() }).where(eq(lightMockups.id, id));
  },
});

export async function getMockup(actor: Actor, id: string) {
  return query(actor, "estimates.view", async (tx) => {
    const m = await mockupIn(tx, actor, id);
    const [c, l, e] = await Promise.all([
      m.customerId ? tx.select({ id: customers.id, name: customers.displayName }).from(customers).where(eq(customers.id, m.customerId)).then((r) => r[0] ?? null) : null,
      m.leadId ? tx.select({ id: leads.id, name: leads.displayName }).from(leads).where(eq(leads.id, m.leadId)).then((r) => r[0] ?? null) : null,
      m.estimateId ? tx.select({ id: estimates.id, number: estimates.number }).from(estimates).where(eq(estimates.id, m.estimateId)).then((r) => r[0] ?? null) : null,
    ]);
    // Quotes it could be shown on: this customer's or lead's, newest first.
    const quotes =
      m.customerId || m.leadId
        ? await tx
            .select({ id: estimates.id, number: estimates.number, title: estimates.title, status: estimates.status })
            .from(estimates)
            .where(and(eq(estimates.organizationId, actor.organizationId), isNull(estimates.deletedAt), m.customerId ? eq(estimates.customerId, m.customerId) : eq(estimates.leadId, m.leadId!)))
            .orderBy(desc(estimates.createdAt))
            .limit(20)
        : [];
    return { mockup: m, customer: c, lead: l, estimate: e, quotes };
  });
}

export async function listMockups(actor: Actor, opts: { estimateId?: string; customerId?: string } = {}) {
  return query(actor, "estimates.view", (tx) =>
    tx
      .select({ mockup: lightMockups, customerName: customers.displayName, leadName: leads.displayName })
      .from(lightMockups)
      .leftJoin(customers, eq(customers.id, lightMockups.customerId))
      .leftJoin(leads, eq(leads.id, lightMockups.leadId))
      .where(
        and(
          eq(lightMockups.organizationId, actor.organizationId),
          isNull(lightMockups.deletedAt),
          opts.estimateId ? eq(lightMockups.estimateId, opts.estimateId) : undefined,
          opts.customerId ? eq(lightMockups.customerId, opts.customerId) : undefined,
        ),
      )
      .orderBy(desc(lightMockups.createdAt))
      .limit(200),
  );
}

// ---------- on the customer's online quote ----------

/** Mockups shown on a quote, for its public page. */
export async function publicMockupsFor(estimateId: string) {
  return systemDb()
    .select({ id: lightMockups.id, label: lightMockups.label })
    .from(lightMockups)
    .where(and(eq(lightMockups.estimateId, estimateId), isNull(lightMockups.deletedAt), isNotNull(lightMockups.imageFileId)))
    .orderBy(desc(lightMockups.updatedAt));
}

/** The rendered picture of a mockup, only through the quote it's attached to. */
export async function publicMockupImage(estimateId: string, mockupId: string) {
  const [row] = await systemDb()
    .select({ key: files.storageKey, contentType: files.contentType })
    .from(lightMockups)
    .innerJoin(files, eq(files.id, lightMockups.imageFileId))
    .where(and(eq(lightMockups.id, mockupId), eq(lightMockups.estimateId, estimateId), isNull(lightMockups.deletedAt), isNull(files.deletedAt)));
  if (!row) return null;
  const body = await storage().get(row.key);
  return body ? { body, contentType: row.contentType } : null;
}
