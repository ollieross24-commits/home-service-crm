import "server-only";
import { z } from "zod";
import { and, asc, eq, sql } from "drizzle-orm";
import { outboundApps, outboundProspects, outboundWorkflows } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { sendToHook, type HookProspect } from "@/server/integrations/social-hook";
import { rateLimit } from "@/server/security/rate-limit";
import { decrypt, encrypt } from "@/server/security/crypto";
import { longId, readSignedId, signId } from "@/server/security/signed";
import { appUrl } from "@/lib/app-url";
import { firstNameOf } from "@/lib/outbound";
import { readPerson } from "@/lib/outbound-apps";
import { normalizePhone } from "@/lib/phone";
import { hookService } from "@/lib/social";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { agencyQuery, assertAgency, assertSeesAll, assertMember, liveAgency, maySetUpForAll, recordActivity, visitorCtx, type Prospect } from "./gate";
import { changeTags, cleanTag, fieldsIn } from "./contacts";
import { intakeProspect, plainName } from "./intake";

/**
 * Other apps, through Make or Zapier. "In" is a private address another app sends people to: Facebook lead ads, a form
 * on some other site, a spreadsheet. "Out" is a webhook a workflow hands one prospect to. Setting one up needs the
 * right to export, because either way people's details cross the line.
 */
const A = outboundApps;
type App = typeof A.$inferSelect;

const purpose = (v: number) => `app-in:${v}`;
const inUrl = (a: Pick<App, "id" | "keyVersion">) => `${appUrl()}/api/apps/in/${signId(purpose(a.keyVersion), a.id)}`;

async function appRow(tx: Tx, organizationId: string, id: string): Promise<App> {
  const [a] = await tx.select().from(A).where(and(eq(A.id, id), eq(A.organizationId, organizationId))).for("update");
  if (!a) throw notFound("App");
  return a;
}

export const saveApp = defineCommand({
  name: "outbound.saveApp",
  permission: "leads.export",
  input: z.object({
    id: z.uuid().optional(),
    direction: z.enum(["in", "out"]),
    name: z.string().transform((v) => plainName(v, 60)).pipe(z.string().min(2, "Name it, like Facebook ads")),
    /** Out only. Empty keeps the saved one. */
    url: z.string().trim().max(500).default(""),
    tag: z.string().default("").transform((v) => cleanTag(v) || null),
    asked: z.boolean().default(false),
  }),
  run: async ({ tx, actor }, { id, url, direction, ...v }) => {
    await assertAgency(tx, actor);
    // Workflows send everybody's prospects to that address.
    assertSeesAll(actor);
    const old = id ? await appRow(tx, actor.organizationId, id) : null;
    const out = (old?.direction ?? direction) === "out";
    const service = out && url ? hookService(url) : null;
    if (out && (url ? !service : !old)) throw invalid("Paste the webhook address from Make or Zapier.", { url: ["It starts with https://hook. or https://hooks.zapier.com/hooks/catch/"] });
    const values = out ? { name: v.name, ...(service ? { service, secret: encrypt(url), problem: null } : {}) } : v;
    if (old) {
      await tx.update(A).set(values).where(eq(A.id, old.id));
      return { id: old.id, url: out ? null : inUrl(old) };
    }
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(A).where(eq(A.organizationId, actor.organizationId));
    if (n >= 50) throw precondition("You have 50 apps connected. Remove one first.");
    const [a] = await tx.insert(A).values({ organizationId: actor.organizationId, direction, ...values, createdBy: actor.userId }).returning();
    return { id: a.id, url: out ? null : inUrl(a) };
  },
});

export const deleteApp = defineCommand({
  name: "outbound.deleteApp",
  permission: "leads.export",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    assertSeesAll(actor);
    await appRow(tx, actor.organizationId, id);
    const used = await tx.select({ name: outboundWorkflows.name }).from(outboundWorkflows).where(and(eq(outboundWorkflows.organizationId, actor.organizationId), sql`${outboundWorkflows.enabledAt} is not null`, sql`(${outboundWorkflows.steps}::text like ${`%${id}%`} or ${outboundWorkflows.trigger}->>'value' = ${id})`));
    if (used.length) throw precondition(`The workflow "${used[0].name}" uses it. Turn that off or change it first.`);
    await tx.delete(A).where(eq(A.id, id));
  },
});

/** A new address for people to come in on. The old one stops working. */
export const newAppAddress = defineCommand({
  name: "outbound.newAppAddress",
  permission: "leads.export",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    assertSeesAll(actor);
    const a = await appRow(tx, actor.organizationId, id);
    if (a.direction !== "in") throw precondition("That one has its address in Make or Zapier.");
    await tx.update(A).set({ keyVersion: a.keyVersion + 1 }).where(eq(A.id, id));
    return { url: inUrl({ id, keyVersion: a.keyVersion + 1 }) };
  },
});

export const listApps = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const rows = await tx.select().from(A).where(eq(A.organizationId, actor.organizationId)).orderBy(asc(A.name));
    // The address is all it takes to send people in, so only whoever may set it up sees it.
    return rows.map((a) => ({ id: a.id, name: a.name, direction: a.direction, service: a.service, tag: a.tag, asked: a.asked, used: a.used, lastAt: a.lastAt, problem: a.problem, url: a.direction === "in" && maySetUpForAll(actor) ? inUrl(a) : null }));
  });

// ---- Out ----

export type AppSend = { appId: string; name: string; body: HookProspect };

export async function outApp(tx: Tx, organizationId: string, id: string) {
  const [a] = await tx.select({ id: A.id, name: A.name }).from(A).where(and(eq(A.id, id), eq(A.organizationId, organizationId), eq(A.direction, "out")));
  if (!a) throw notFound("App");
  return a;
}

export const appPayload = (p: Prospect, workflow: string, now: Date, test = false): HookProspect => ({
  event: "prospect",
  test,
  workflow,
  sent_at: now.toISOString(),
  prospect: {
    id: p.id, company: p.company, name: p.contactName, first_name: p.contactName ? firstNameOf(p.contactName) : null, email: p.email, phone: p.phone, website: p.website, city: p.city, region: p.region,
    stage: p.stage, source: p.source, tags: p.tags, fields: p.custom, consent: p.consentBasis, do_not_email: p.dndEmail, do_not_text: p.dndSms, link: `${appUrl()}/outbound/prospects/${p.id}`,
  },
});

/** Hands one prospect over. Returns what went wrong, or null. */
export async function sendToApp(organizationId: string, s: Omit<AppSend, "name">): Promise<string | null> {
  const db = systemDb();
  const [a] = await db.select().from(A).where(and(eq(A.id, s.appId), eq(A.organizationId, organizationId), eq(A.direction, "out")));
  if (!a?.secret) return "It isn't connected any more.";
  const r = await sendToHook(decrypt(a.secret), s.body);
  const problem = r.state === "ok" ? null : r.why;
  await db.update(A).set({ lastAt: new Date(), problem, ...(problem ? {} : { used: sql`${A.used} + 1` }) }).where(eq(A.id, a.id));
  return problem;
}

const mayTest = defineCommand({
  name: "outbound.testApp",
  permission: "leads.export",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    return outApp(tx, actor.organizationId, id);
  },
});
/** One made-up prospect, so Make or Zapier can learn what it will get. */
export async function testApp(actor: Actor, id: string) {
  const a = await mayTest.orThrow(actor, { id });
  if (!(await rateLimit(`app-test:${a.id}`, 5, 300))) throw precondition("That's a lot of tests. Wait a few minutes.");
  const made = { id: "test", company: "Test Plumbing", contactName: "Pat Example", email: "pat@example.com", phone: "+19025550100", website: "https://example.com", city: "Charlottetown", region: "PE", stage: "new", source: "Test from Squall", tags: ["test"], custom: {}, consentBasis: null, dndEmail: false, dndSms: false } as unknown as Prospect;
  const problem = await sendToApp(actor.organizationId, { appId: a.id, body: appPayload(made, "Test", new Date(), true) });
  if (problem) throw precondition(problem);
  return { name: a.name };
}

// ---- In ----

export type AppIn = { ok: true } | { ok: false; status: 400 | 404 | 429; error: string };

/** Another app sends one person. Whoever they already are is found by email or phone, and only gaps are filled. */
export async function appIn(token: string, read: () => Promise<unknown>): Promise<AppIn> {
  const id = longId(String(token).split(".")[0] ?? "");
  const gone: AppIn = { ok: false, status: 404, error: "This address doesn't work any more. Copy the new one from Squall." };
  if (!id) return gone;
  const [a] = await systemDb().select().from(A).where(and(eq(A.id, id), eq(A.direction, "in")));
  if (!a || readSignedId(purpose(a.keyVersion), token) !== a.id || !(await liveAgency(systemDb() as unknown as Tx, a.organizationId))) return gone;
  if (!(await rateLimit(`app-in:${a.id}`, 120, 60)) || !(await rateLimit(`app-in:day:${a.id}`, 5000, 86400))) return { ok: false, status: 429, error: "Too many at once. Try again in a minute." };
  const { known: k, rest } = readPerson(await read().catch(() => null));
  const email = k.email && z.email().max(200).safeParse(k.email.toLowerCase()).success ? k.email.toLowerCase() : null;
  const phone = normalizePhone(k.phone);
  if (!email && !phone) {
    await systemDb().update(A).set({ lastAt: new Date(), problem: "The last person had no email or phone number, so they weren't added." }).where(eq(A.id, a.id));
    return { ok: false, status: 400, error: "Send at least an email or a phone number." };
  }
  await withSystemTenant({ organizationId: a.organizationId, userId: null }, async (tx) => {
    const ctx = visitorCtx(tx, a.organizationId);
    const fields = await fieldsIn(tx, a.organizationId);
    const custom: Record<string, unknown> = {};
    for (const x of rest) {
      const to = fields.find((f) => f.key === x.key);
      if (!to || Object.hasOwn(custom, to.key)) continue;
      // Often a stranger's answer to an ad, and your messages can use these words. What came in is kept whole in the history.
      if (to.type === "text") {
        const plain = plainName(x.value, 1000);
        if (plain) custom[to.key] = plain;
      } else if (to.type === "select" && to.options.includes(x.value)) custom[to.key] = x.value;
      else if (to.type === "number" && Number.isFinite(Number(x.value))) custom[to.key] = Number(x.value);
    }
    const { prospect: p, isNew } = await intakeProspect(ctx, {
      name: k.name, company: k.company, email, phone, city: k.city, region: k.region ? plainName(k.region, 40) : null,
      website: k.website && /^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/[^\s"'<>]*)?$/i.test(k.website) ? k.website.slice(0, 200) : null,
      source: `App: ${a.name}`, custom, consent: a.asked ? "inquiry" : null, consentNote: `Asked through ${a.name}`,
    });
    // Whoever connected it gets them, unless they've left since.
    const owner = isNew && a.createdBy ? await assertMember(tx, a, a.createdBy).then(() => a.createdBy, () => null) : null;
    if (owner) await tx.update(outboundProspects).set({ ownerId: owner }).where(eq(outboundProspects.id, p.id));
    if (a.tag) await changeTags(ctx, p, [a.tag]).catch(() => null);
    await recordActivity(tx, { organizationId: a.organizationId, userId: null }, p.id, { kind: "form", title: `Came in from ${a.name}`, detail: rest.map((x) => `${plainName(x.label, 60)}: ${x.value}`).join("\n") || null, link: "/outbound/apps" });
    await ctx.emit({ type: "outbound.app_in", entityType: "outbound_prospect", entityId: p.id, payload: { appId: a.id } });
    await tx.update(A).set({ lastAt: new Date(), problem: null, used: sql`${A.used} + 1` }).where(eq(A.id, a.id));
  });
  scheduleEventProcessing();
  return { ok: true };
}
