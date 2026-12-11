import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { mcpLinks, memberships, notes } from "@/server/db/schema";
import { hashToken } from "@/server/auth/tokens";
import { createCustomer } from "@/server/domain/customers";
import { createJob } from "@/server/domain/jobs";
import { createMcpLink, listMcpLinks, resolveMcpLink, revokeMcpLink } from "@/server/domain/mcp/links";
import { handleMcp, type McpContext } from "@/server/domain/mcp/protocol";
import { addMember, businessSlot, createOrgWithOwner } from "../support/factories";

type Actor = Awaited<ReturnType<typeof createOrgWithOwner>>["actor"];
const tokenOf = (url: string) => url.split("/api/mcp/")[1];
let n = 0;
const rpc = (method: string, params?: Record<string, unknown>) => ({ jsonrpc: "2.0", id: ++n, method, params });
const call = async (ctx: McpContext, name: string, args: Record<string, unknown> = {}) => {
  const r = await handleMcp(ctx, rpc("tools/call", { name, arguments: args }));
  return (r.body as { result?: { isError?: boolean; content: { text: string }[] }; error?: { code: number } });
};
const textOf = (b: Awaited<ReturnType<typeof call>>) => b.result!.content[0].text;

async function job(actor: Actor, name: string, at: Date, assigneeIds: string[] = []) {
  const c = await createCustomer(actor, { firstName: name, lastName: "Mcp", phone: `9025559${Math.floor(100 + Math.random() * 899)}`, address: { line1: `${name} St`, city: "Charlottetown", province: "PE" } });
  if (!c.ok) throw new Error(c.error.message);
  const j = await createJob(actor, { customerId: c.data.id, title: "House wash", items: [{ name: "House wash", quantity: 1, unitPriceCents: 987654, taxRateBps: 0, durationMinutes: 60 }], startsAt: at.toISOString(), assigneeIds });
  if (!j.ok) throw new Error(j.error.message);
  return { jobId: j.data.id, customerId: c.data.id };
}

describe("Claude and ChatGPT connection", () => {
  it("links: only managers make them, the secret is stored hashed, revoked and deactivated links stop working", async () => {
    const o = await createOrgWithOwner("Mcp Washes");
    const tara = await addMember(o.actor, "technician", "Tara Mcp");
    expect((await createMcpLink(tara.actor, { name: "X", allowChanges: false })).ok).toBe(false);
    expect((await createMcpLink(o.actor, { name: "", allowChanges: false })).ok).toBe(false);

    const made = await createMcpLink.orThrow(o.actor, { name: "Claude", allowChanges: false });
    const token = tokenOf(made.url);
    expect(token).toMatch(/^sq_/);
    const [row] = await systemDb().select().from(mcpLinks).where(eq(mcpLinks.id, made.id));
    expect(row.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect((await listMcpLinks(o.actor)).map((l) => l.name)).toEqual(["Claude"]);

    expect(await resolveMcpLink(token)).not.toBeNull();
    expect(await resolveMcpLink("sq_" + "x".repeat(40))).toBeNull();
    expect(await resolveMcpLink("not-a-token")).toBeNull();
    await revokeMcpLink.orThrow(o.actor, { id: made.id });
    expect(await resolveMcpLink(token)).toBeNull();
    expect(await listMcpLinks(o.actor)).toHaveLength(0);

    const again = await createMcpLink.orThrow(o.actor, { name: "ChatGPT", allowChanges: false });
    expect(await resolveMcpLink(tokenOf(again.url))).not.toBeNull();
    await systemDb().update(memberships).set({ status: "deactivated" }).where(eq(memberships.userId, o.actor.userId!));
    expect(await resolveMcpLink(tokenOf(again.url))).toBeNull();
  });

  it("speaks the protocol: initialize, discover, ping, notifications, list, unknown methods and tools", async () => {
    const o = await createOrgWithOwner("Proto Washes");
    const ro: McpContext = { actor: o.actor, allowChanges: false };
    const rw: McpContext = { actor: o.actor, allowChanges: true };
    const init = (await handleMcp(ro, rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }))).body as { result: { protocolVersion: string; serverInfo: { name: string }; capabilities: { tools: object } } };
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect(init.result.serverInfo.name).toBe("Squall");
    expect(init.result.capabilities.tools).toBeDefined();
    const newer = (await handleMcp(ro, rpc("initialize", { protocolVersion: "2099-01-01" }))).body as { result: { protocolVersion: string } };
    expect(newer.result.protocolVersion).toBe("2025-11-25");
    expect(((await handleMcp(ro, rpc("server/discover"))).body as { result: { supportedVersions: string[] } }).result.supportedVersions).toContain("2025-11-25");
    expect((await handleMcp(ro, rpc("ping"))).body).toMatchObject({ result: {} });
    expect(await handleMcp(ro, { jsonrpc: "2.0", method: "notifications/initialized" })).toEqual({ status: 202 });
    expect(((await handleMcp(ro, rpc("nope"))).body as { error: { code: number } }).error.code).toBe(-32601);
    expect(((await handleMcp(ro, { hello: 1 })).body as { error: { code: number } }).error.code).toBe(-32600);

    const names = (c: McpContext) => (async () => ((await handleMcp(c, rpc("tools/list"))).body as { result: { tools: { name: string; inputSchema: { type: string }; annotations: { readOnlyHint: boolean } }[] } }).result.tools)();
    const roTools = await names(ro);
    expect(roTools.map((t) => t.name)).not.toContain("add_note");
    expect(roTools.every((t) => t.inputSchema.type === "object" && t.annotations.readOnlyHint)).toBe(true);
    expect((await names(rw)).map((t) => t.name)).toContain("add_note");
    expect((await call(ro, "add_note", { entityType: "customer", entityId: o.actor.userId, body: "hi" })).error?.code).toBe(-32602);
    expect((await call(ro, "no_such_tool")).error?.code).toBe(-32602);
    const bad = await call(ro, "list_jobs", { from: "tomorrow", to: "2026-01-01" });
    expect(bad.result?.isError).toBe(true);

    const batch = await handleMcp(ro, [rpc("ping"), { jsonrpc: "2.0", method: "notifications/initialized" }]);
    expect(batch.status).toBe(200);
    expect(batch.body).toHaveLength(1);
  });

  it("reads the business as the link's person; a technician sees only their own jobs and no prices; nothing is sent", async () => {
    const o = await createOrgWithOwner("Reads Washes");
    const tara = await addMember(o.actor, "technician", "Tara Reads");
    const at = businessSlot(3, 10);
    const mine = await job(o.actor, "Mine", at, [tara.user.id]);
    const other = await job(o.actor, "Other", new Date(at.getTime() + 3 * 3600_000));
    const day = at.toISOString().slice(0, 10);
    const outbound = async () => Number((await systemDb().execute<{ n: number }>(sql`select count(*)::int as n from outbound_emails where organization_id = ${o.actor.organizationId} and category not like 'notification.%'`))[0].n);
    const before = await outbound();

    const owner: McpContext = { actor: o.actor, allowChanges: false };
    const ownerJobs = JSON.parse(textOf(await call(owner, "list_jobs", { from: day, to: day })));
    expect(ownerJobs.jobs.map((j: { id: string }) => j.id).sort()).toEqual([mine.jobId, other.jobId].sort());
    expect(ownerJobs.jobs[0].totalCents).toBe(987654);
    expect(JSON.parse(textOf(await call(owner, "search_customers", { query: "Other" }))).customers[0].name).toContain("Other");
    expect(JSON.parse(textOf(await call(owner, "get_customer", { id: other.customerId }))).jobs).toHaveLength(1);
    expect(JSON.parse(textOf(await call(owner, "get_job", { id: other.jobId }))).items[0].unitPriceCents).toBe(987654);
    for (const t of ["list_estimates", "list_invoices", "list_leads", "list_booking_requests"]) expect((await call(owner, t)).result?.isError).toBeFalsy();

    const tech: McpContext = { actor: tara.actor, allowChanges: false };
    const techJobs = textOf(await call(tech, "list_jobs", { from: day, to: day }));
    expect(JSON.parse(techJobs).jobs.map((j: { id: string }) => j.id)).toEqual([mine.jobId]);
    const techJob = textOf(await call(tech, "get_job", { id: mine.jobId }));
    const techCustomer = textOf(await call(tech, "get_customer", { id: mine.customerId }));
    for (const t of [techJobs, techJob, techCustomer]) expect(t).not.toMatch(/987654|totalCents|unitPriceCents|lifetimeRevenue|paymentStatus/);
    expect((await call(tech, "get_job", { id: other.jobId })).result?.isError).toBe(true);
    expect((await call(tech, "list_invoices")).result?.isError).toBe(true);
    expect(await outbound()).toBe(before);
  });

  it("a link with changes allowed can add a note, saved as the person; nothing is sent", async () => {
    const o = await createOrgWithOwner("Notes Washes");
    const { customerId } = await job(o.actor, "Noted", businessSlot(3, 10));
    const rw: McpContext = { actor: o.actor, allowChanges: true };
    const r = await call(rw, "add_note", { entityType: "customer", entityId: customerId, body: "Prefers mornings" });
    expect(JSON.parse(textOf(r)).saved).toBe(true);
    const [saved] = await systemDb().select().from(notes).where(eq(notes.entityId, customerId));
    expect(saved).toMatchObject({ body: "Prefers mornings", authorId: o.actor.userId });
    expect(JSON.parse(textOf(await call(rw, "get_customer", { id: customerId }))).notes[0].body).toBe("Prefers mornings");
    const [{ n: sent }] = await systemDb().execute<{ n: number }>(sql`select count(*)::int as n from outbound_emails where organization_id = ${o.actor.organizationId} and category not like 'notification.%'`);
    expect(Number(sent)).toBe(0);
  });
});
