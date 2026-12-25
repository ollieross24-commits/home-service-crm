import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { outboundDeals, outboundPipelines, outboundProspects, outboundStages, user } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { notFound, precondition } from "../_core/errors";
import { moneyInput, optText, uuidOrNull } from "../_core/schemas";
import { DEFAULT_STAGES, STAGES, type Stage } from "@/lib/outbound";
import { agencyQuery, assertAgency, assertMember, getProspect, recordActivity, type Emit } from "./gate";
import { answered } from "./waiting";

/** Pipelines, their stages and the deals in them. The prospect's own `stage` always follows its deals. */

const day = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"), z.literal(""), z.null()]).optional().transform((v) => (v === undefined ? undefined : v || null));
type Deal = typeof outboundDeals.$inferSelect;
type Ctx = { tx: Tx; actor: Pick<Actor, "organizationId" | "userId">; emit: Emit };

/** The first pipeline, made on the spot for a business that has none. */
export async function defaultPipeline(tx: Tx, organizationId: string): Promise<string> {
  const [p] = await tx.select({ id: outboundPipelines.id }).from(outboundPipelines).where(and(eq(outboundPipelines.organizationId, organizationId), eq(outboundPipelines.archived, false))).orderBy(asc(outboundPipelines.sortOrder), asc(outboundPipelines.createdAt)).limit(1);
  if (p) return p.id;
  return createPipelineRow(tx, organizationId, "Sales");
}

async function createPipelineRow(tx: Tx, organizationId: string, name: string) {
  const [p] = await tx.insert(outboundPipelines).values({ organizationId, name }).returning({ id: outboundPipelines.id });
  await tx.insert(outboundStages).values(DEFAULT_STAGES.map((s, i) => ({ organizationId, pipelineId: p.id, ...s, sortOrder: i })));
  return p.id;
}

const stagesOf = (tx: Tx, organizationId: string, pipelineId: string) =>
  tx.select().from(outboundStages).where(and(eq(outboundStages.organizationId, organizationId), eq(outboundStages.pipelineId, pipelineId))).orderBy(asc(outboundStages.sortOrder), asc(outboundStages.createdAt));

/** The deal a call or a workflow means when it says "their deal": the newest open one, else the newest closed one. */
export async function mainDeal(tx: Tx, organizationId: string, prospectId: string): Promise<Deal | null> {
  const [d] = await tx.select().from(outboundDeals).where(and(eq(outboundDeals.organizationId, organizationId), eq(outboundDeals.prospectId, prospectId))).orderBy(sql`(${outboundDeals.status} = 'open') desc`, desc(outboundDeals.createdAt)).limit(1);
  return d ?? null;
}

const RANK: Record<string, number> = { contacted: 1, meeting: 2, proposal: 3 };

/** Sets the prospect's stage from its deals. A client stays "won" even while a second deal is open. */
async function syncProspect(tx: Tx, organizationId: string, prospectId: string) {
  const rows = await tx.select({ status: outboundDeals.status, role: outboundStages.role, lostReason: outboundDeals.lostReason }).from(outboundDeals).innerJoin(outboundStages, eq(outboundStages.id, outboundDeals.stageId)).where(and(eq(outboundDeals.organizationId, organizationId), eq(outboundDeals.prospectId, prospectId))).orderBy(desc(outboundDeals.updatedAt));
  const open = rows.filter((r) => r.status === "open").sort((a, b) => (RANK[b.role] ?? 0) - (RANK[a.role] ?? 0));
  const stage: Stage = rows.some((r) => r.status === "won") ? "won" : open.length ? (open[0].role as Stage) : rows.length ? "lost" : "contacted";
  await tx
    .update(outboundProspects)
    .set({ stage, lostReason: stage === "lost" ? rows[0]?.lostReason ?? "Lost" : null, ...(stage === "contacted" ? {} : { nextCallAt: null }) })
    .where(and(eq(outboundProspects.id, prospectId), eq(outboundProspects.organizationId, organizationId)));
}

async function emitDeal(ctx: Ctx, type: "outbound.deal_created" | "outbound.deal_stage" | "outbound.deal_won" | "outbound.deal_lost", d: { id: string; prospectId: string; pipelineId: string; stageId: string }) {
  await ctx.emit({ type, entityType: "outbound_deal", entityId: d.id, payload: { prospectId: d.prospectId, pipelineId: d.pipelineId, stageId: d.stageId } });
}

type NewDeal = { prospectId: string; name?: string | null; pipelineId?: string | null; stageId?: string | null; role?: string; setupFeeCents?: number; monthlyCents?: number; expectedClose?: string | null; ownerId?: string | null };

export async function insertDeal(ctx: Ctx, v: NewDeal): Promise<Deal> {
  const { tx, actor } = ctx;
  const p = await getProspect(tx, actor, v.prospectId);
  const pipelineId = v.pipelineId ?? (await defaultPipeline(tx, actor.organizationId));
  const stages = await stagesOf(tx, actor.organizationId, pipelineId);
  if (!stages.length) throw notFound("Pipeline");
  const stage = v.stageId ? stages.find((s) => s.id === v.stageId) : stages.find((s) => s.role === v.role) ?? stages[0];
  if (!stage) throw notFound("Stage");
  const [d] = await tx
    .insert(outboundDeals)
    .values({ organizationId: actor.organizationId, prospectId: p.id, pipelineId, stageId: stage.id, name: v.name?.trim() || p.company, setupFeeCents: v.setupFeeCents ?? 0, monthlyCents: v.monthlyCents ?? 0, expectedClose: v.expectedClose ?? null, ownerId: v.ownerId ?? p.ownerId ?? actor.userId })
    .returning();
  await recordActivity(tx, actor, p.id, { kind: "deal", title: `Deal added: ${d.name}`, detail: stage.name });
  await syncProspect(tx, actor.organizationId, p.id);
  await emitDeal(ctx, "outbound.deal_created", d);
  return d;
}

/** Moves a deal to a stage, or closes it. */
export async function moveDealTx(ctx: Ctx, d: Deal, to: { stageId?: string; status?: "open" | "won" | "lost"; lostReason?: string | null }) {
  const { tx, actor } = ctx;
  const status = to.status ?? "open";
  const stages = await stagesOf(tx, actor.organizationId, d.pipelineId);
  const stage = to.stageId ? stages.find((s) => s.id === to.stageId) : stages.find((s) => s.id === d.stageId);
  if (!stage) throw notFound("Stage");
  if (stage.id === d.stageId && status === d.status && (status !== "lost" || (to.lostReason ?? d.lostReason) === d.lostReason)) return;
  const now = new Date();
  await tx
    .update(outboundDeals)
    .set({ stageId: stage.id, status, lostReason: status === "lost" ? to.lostReason || "Lost" : null, closedAt: status === "open" ? null : d.closedAt && d.status === status ? d.closedAt : now, stageChangedAt: now })
    .where(eq(outboundDeals.id, d.id));
  const label = status === "won" ? "Won" : status === "lost" ? "Lost" : stage.name;
  await recordActivity(tx, actor, d.prospectId, { kind: "stage", title: `${d.name}: moved to ${label}`, detail: status === "lost" ? to.lostReason ?? null : null });
  await syncProspect(tx, actor.organizationId, d.prospectId);
  if (status === "lost" && actor.userId) await answered(tx, actor.organizationId, { prospectId: d.prospectId });
  await emitDeal(ctx, status === "won" ? "outbound.deal_won" : status === "lost" ? "outbound.deal_lost" : "outbound.deal_stage", { ...d, stageId: stage.id });
}

/**
 * Puts a prospect at a stage by moving its main deal. Booking a meeting, sending a proposal or winning makes a deal
 * when there isn't one yet; a "no" before any deal just marks the prospect lost.
 */
export async function setLifecycle(ctx: Ctx, prospectId: string, stage: Stage, v: { setupFeeCents?: number; monthlyCents?: number; lostReason?: string | null } = {}) {
  const { tx, actor } = ctx;
  const values = { ...(v.setupFeeCents !== undefined ? { setupFeeCents: v.setupFeeCents } : {}), ...(v.monthlyCents !== undefined ? { monthlyCents: v.monthlyCents } : {}) };
  let deal = await mainDeal(tx, actor.organizationId, prospectId);
  // A new meeting or proposal with a client is a new deal; the won one stays won.
  if (deal?.status === "won" && (stage === "meeting" || stage === "proposal")) deal = null;
  if (!deal && (stage === "meeting" || stage === "proposal" || stage === "won")) deal = await insertDeal(ctx, { prospectId, role: stage === "won" ? "proposal" : stage, ...values });
  else if (deal && Object.keys(values).length) await tx.update(outboundDeals).set(values).where(eq(outboundDeals.id, deal.id));
  if (deal) {
    if (stage === "won" || stage === "lost") await moveDealTx(ctx, deal, { status: stage, lostReason: v.lostReason });
    else {
      const role = stage === "new" ? "contacted" : stage;
      const stages = await stagesOf(tx, actor.organizationId, deal.pipelineId);
      const at = stages.find((s) => s.id === deal!.stageId);
      await moveDealTx(ctx, deal, { status: "open", stageId: at?.role === role ? at.id : stages.find((s) => s.role === role)?.id });
    }
    if (stage !== "new") return;
  }
  await tx
    .update(outboundProspects)
    .set({ stage, lostReason: stage === "lost" ? v.lostReason || "Lost" : null, ...(stage === "lost" ? { nextCallAt: null } : {}) })
    .where(and(eq(outboundProspects.id, prospectId), eq(outboundProspects.organizationId, actor.organizationId)));
  // Somebody read what they wrote and gave up on them.
  if (stage === "lost" && actor.userId) await answered(tx, actor.organizationId, { prospectId });
}

export const setProspectStage = defineCommand({
  name: "outbound.setStage",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), stage: z.enum(STAGES), setupFee: moneyInput.optional(), monthly: moneyInput.optional(), lostReason: optText(200) }),
  run: async (ctx, v) => {
    await assertAgency(ctx.tx, ctx.actor);
    await getProspect(ctx.tx, ctx.actor, v.id);
    await setLifecycle(ctx, v.id, v.stage, { setupFeeCents: v.setupFee, monthlyCents: v.monthly, lostReason: v.lostReason });
  },
});

// ---- Deals ----

async function getDeal(tx: Tx, actor: Actor, id: string) {
  const [d] = await tx.select().from(outboundDeals).where(and(eq(outboundDeals.id, id), eq(outboundDeals.organizationId, actor.organizationId)));
  if (!d) throw notFound("Deal");
  return d;
}

export const createDeal = defineCommand({
  name: "outbound.createDeal",
  permission: "leads.edit",
  input: z.object({ prospectId: z.uuid(), name: optText(160), pipelineId: uuidOrNull, stageId: uuidOrNull, setupFee: moneyInput.optional(), monthly: moneyInput.optional(), expectedClose: day, ownerId: uuidOrNull }),
  run: async (ctx, v) => {
    await assertAgency(ctx.tx, ctx.actor);
    await assertMember(ctx.tx, ctx.actor, v.ownerId);
    const d = await insertDeal(ctx, { ...v, setupFeeCents: v.setupFee, monthlyCents: v.monthly });
    return { id: d.id };
  },
});

export const updateDeal = defineCommand({
  name: "outbound.updateDeal",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), name: z.string().trim().min(1, "Name the deal").max(160), setupFee: moneyInput, monthly: moneyInput, expectedClose: day, ownerId: uuidOrNull }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    await getDeal(tx, actor, v.id);
    await assertMember(tx, actor, v.ownerId);
    await tx.update(outboundDeals).set({ name: v.name, setupFeeCents: v.setupFee, monthlyCents: v.monthly, expectedClose: v.expectedClose ?? null, ownerId: v.ownerId }).where(eq(outboundDeals.id, v.id));
  },
});

export const moveDeal = defineCommand({
  name: "outbound.moveDeal",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), stageId: z.uuid().optional(), status: z.enum(["open", "won", "lost"]).default("open"), lostReason: optText(200) }),
  run: async (ctx, v) => {
    await assertAgency(ctx.tx, ctx.actor);
    await moveDealTx(ctx, await getDeal(ctx.tx, ctx.actor, v.id), v);
  },
});

export const deleteDeal = defineCommand({
  name: "outbound.deleteDeal",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const d = await getDeal(tx, actor, v.id);
    await tx.delete(outboundDeals).where(eq(outboundDeals.id, d.id));
    await recordActivity(tx, actor, d.prospectId, { kind: "deal", title: `Deal deleted: ${d.name}` });
    await syncProspect(tx, actor.organizationId, d.prospectId);
  },
});

// ---- Pipelines and stages ----

export const listPipelines = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const org = actor.organizationId;
    const pipes = await tx.select().from(outboundPipelines).where(and(eq(outboundPipelines.organizationId, org), eq(outboundPipelines.archived, false))).orderBy(asc(outboundPipelines.sortOrder), asc(outboundPipelines.createdAt));
    const stages = await tx.select().from(outboundStages).where(eq(outboundStages.organizationId, org)).orderBy(asc(outboundStages.sortOrder), asc(outboundStages.createdAt));
    return pipes.map((p) => ({ id: p.id, name: p.name, stages: stages.filter((s) => s.pipelineId === p.id).map((s) => ({ id: s.id, name: s.name, color: s.color, probability: s.probability, role: s.role })) }));
  });
export type PipelineInfo = Awaited<ReturnType<typeof listPipelines>>[number];

/** Saves a pipeline with its stages in the order given. A stage with deals in it can't be removed. */
export const savePipeline = defineCommand({
  name: "outbound.savePipeline",
  permission: "leads.edit",
  input: z.object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1, "Name the pipeline").max(60),
    stages: z
      .array(z.object({ id: z.uuid().optional(), name: z.string().trim().min(1, "Name every stage").max(40), color: z.string().regex(/^#[0-9a-f]{6}$/i), probability: z.coerce.number().int().min(0).max(100), role: z.enum(["contacted", "meeting", "proposal"]) }))
      .min(1, "Keep at least one stage")
      .max(12, "Use up to 12 stages"),
  }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    let id = v.id;
    if (id) {
      const res = await tx.update(outboundPipelines).set({ name: v.name }).where(and(eq(outboundPipelines.id, id), eq(outboundPipelines.organizationId, org))).returning({ id: outboundPipelines.id });
      if (!res.length) throw notFound("Pipeline");
    } else {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(outboundPipelines).where(eq(outboundPipelines.organizationId, org));
      [{ id }] = await tx.insert(outboundPipelines).values({ organizationId: org, name: v.name, sortOrder: n }).returning({ id: outboundPipelines.id });
    }
    const current = await stagesOf(tx, org, id!);
    const keep = new Set(v.stages.map((s) => s.id).filter(Boolean));
    for (const s of v.stages) if (s.id && !current.some((c) => c.id === s.id)) throw notFound("Stage");
    const gone = current.filter((c) => !keep.has(c.id));
    if (gone.length) {
      const [used] = await tx.select({ stageId: outboundDeals.stageId, n: sql<number>`count(*)::int` }).from(outboundDeals).where(and(eq(outboundDeals.organizationId, org), inArray(outboundDeals.stageId, gone.map((g) => g.id)))).groupBy(outboundDeals.stageId).limit(1);
      if (used) throw precondition(`"${gone.find((g) => g.id === used.stageId)?.name}" still has ${used.n} ${used.n === 1 ? "deal" : "deals"}, counting won and lost ones. Move them first.`);
      await tx.delete(outboundStages).where(and(eq(outboundStages.organizationId, org), inArray(outboundStages.id, gone.map((g) => g.id))));
    }
    for (const [i, s] of v.stages.entries()) {
      const row = { name: s.name, color: s.color, probability: s.probability, role: s.role, sortOrder: i };
      if (s.id) await tx.update(outboundStages).set(row).where(and(eq(outboundStages.id, s.id), eq(outboundStages.organizationId, org)));
      else await tx.insert(outboundStages).values({ organizationId: org, pipelineId: id!, ...row });
    }
    // Changing what a stage means changes where its prospects stand.
    const moved = v.stages.filter((s) => s.id && current.find((c) => c.id === s.id)?.role !== s.role).map((s) => s.id!);
    if (moved.length) {
      const rows = await tx.selectDistinct({ id: outboundDeals.prospectId }).from(outboundDeals).where(and(eq(outboundDeals.organizationId, org), eq(outboundDeals.status, "open"), inArray(outboundDeals.stageId, moved)));
      for (const r of rows) await syncProspect(tx, org, r.id);
    }
    return { id: id! };
  },
});

export const archivePipeline = defineCommand({
  name: "outbound.archivePipeline",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    const active = await tx.select({ id: outboundPipelines.id }).from(outboundPipelines).where(and(eq(outboundPipelines.organizationId, org), eq(outboundPipelines.archived, false)));
    if (!active.some((p) => p.id === id)) throw notFound("Pipeline");
    if (active.length === 1) throw precondition("Keep at least one pipeline.");
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(outboundDeals).where(and(eq(outboundDeals.organizationId, org), eq(outboundDeals.pipelineId, id), eq(outboundDeals.status, "open")));
    if (n) throw precondition(`This pipeline still has ${n} open ${n === 1 ? "deal" : "deals"}. Close or move them first.`);
    await tx.update(outboundPipelines).set({ archived: true }).where(and(eq(outboundPipelines.id, id), eq(outboundPipelines.organizationId, org)));
  },
});

/** Every open deal in a pipeline, plus what was won or lost in the last 30 days. */
export const pipelineBoard = (actor: Actor, pipelineId: string, opts: { ownerId?: string } = {}) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const since = new Date(Date.now() - 30 * 86_400_000);
    return tx
      .select({ id: outboundDeals.id, name: outboundDeals.name, prospectId: outboundDeals.prospectId, company: outboundProspects.company, contactName: outboundProspects.contactName, stageId: outboundDeals.stageId, status: outboundDeals.status, setupFeeCents: outboundDeals.setupFeeCents, monthlyCents: outboundDeals.monthlyCents, expectedClose: outboundDeals.expectedClose, lostReason: outboundDeals.lostReason, ownerId: outboundDeals.ownerId, ownerName: user.name, stageChangedAt: outboundDeals.stageChangedAt })
      .from(outboundDeals)
      .innerJoin(outboundProspects, eq(outboundProspects.id, outboundDeals.prospectId))
      .leftJoin(user, eq(user.id, outboundDeals.ownerId))
      .where(and(eq(outboundDeals.organizationId, actor.organizationId), eq(outboundDeals.pipelineId, pipelineId), or(eq(outboundDeals.status, "open"), gte(outboundDeals.closedAt, since)), opts.ownerId ? eq(outboundDeals.ownerId, opts.ownerId) : undefined))
      .orderBy(desc(outboundDeals.stageChangedAt))
      .limit(1000);
  });

export const prospectDeals = (tx: Tx, actor: Actor, prospectId: string) =>
  tx
    .select({ id: outboundDeals.id, name: outboundDeals.name, status: outboundDeals.status, pipelineId: outboundDeals.pipelineId, stageId: outboundDeals.stageId, setupFeeCents: outboundDeals.setupFeeCents, monthlyCents: outboundDeals.monthlyCents, expectedClose: outboundDeals.expectedClose, lostReason: outboundDeals.lostReason, ownerId: outboundDeals.ownerId })
    .from(outboundDeals)
    .where(and(eq(outboundDeals.organizationId, actor.organizationId), eq(outboundDeals.prospectId, prospectId)))
    .orderBy(sql`(${outboundDeals.status} = 'open') desc`, desc(outboundDeals.createdAt));
