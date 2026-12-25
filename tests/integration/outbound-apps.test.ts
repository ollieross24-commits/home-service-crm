import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { memberships, notifications, organizations, outboundApps, outboundProspects, outboundWorkflowRuns } from "@/server/db/schema";
import { addProspect, appIn, deleteApp, listApps, newAppAddress, prospectDetail, saveApp, saveField, saveWorkflow, setTags, switchWorkflow, testApp } from "@/server/domain/outbound";
import { processEvents } from "@/server/events/processor";
import { setHookSenderForTests, type HookProspect, type HookResult } from "@/server/integrations/social-hook";
import { RECIPES, newStep, type Step, type Trigger } from "@/lib/outbound-workflows";
import { POST } from "@/app/api/apps/in/[token]/route";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const rnd = () => Math.random().toString(36).slice(2, 9);
const MAKE = "https://hook.eu2.make.com/abcdefghijklmnop";
let sent: { url: string; body: HookProspect }[] = [];
let answer: HookResult = { state: "ok" };
beforeEach(() => {
  sent = [];
  answer = { state: "ok" };
  setHookSenderForTests(async (url, body) => (sent.push({ url, body: body as HookProspect }), answer));
});
afterEach(() => setHookSenderForTests(null));

const source = (a: { actor: Parameters<typeof saveApp.orThrow>[0] }, v: Partial<Parameters<typeof saveApp.orThrow>[1]> = {}) => saveApp.orThrow(a.actor, { direction: "in", name: "Facebook ads", asked: true, ...v });
const tokenOf = (url: string | null) => url!.split("/").pop()!;
const give = (url: string | null, body: unknown) => appIn(tokenOf(url), async () => body);
const people = (org: string) => systemDb().select().from(outboundProspects).where(eq(outboundProspects.organizationId, org));
const flow = async (a: { actor: Parameters<typeof saveWorkflow.orThrow>[0] }, trigger: Partial<Trigger>, steps: Step[]) => {
  const { id } = await saveWorkflow.orThrow(a.actor, { name: "To the sheet", trigger: { type: "manual", value: "", rules: [], ...trigger }, steps, again: false, stopOnReply: true, stopOnBooked: true });
  await switchWorkflow.orThrow(a.actor, { id, on: true });
  return id;
};

describe("people coming in", () => {
  it("adds a person with their tag, own fields, consent and the rest as history", async () => {
    const a = await createAgency(`Apps ${rnd()}`);
    await saveField.orThrow(a.actor, { label: "Trucks", type: "number", options: [] });
    const { id, url } = await source(a, { tag: "Facebook" });
    const r = await give(url, { data: [{ "First Name": "Gail", "Last Name": "Guest", "Email Address": "Gail@X.test", "Phone Number": "(902) 555-0111", "Business Name": "Guest Roofing", Trucks: "4", "What's your budget?": "$500", website: "javascript:alert(1)" }] });
    expect(r).toEqual({ ok: true });
    const [p] = await people(a.organizationId);
    expect(p).toMatchObject({ contactName: "Gail Guest", company: "Guest Roofing", email: "gail@x.test", phone: "9025550111", website: null, tags: ["Facebook"], custom: { trucks: 4 }, source: "App: Facebook ads", consentBasis: "inquiry", ownerId: a.actor.userId });
    expect((await prospectDetail(a.actor, p.id)).timeline.some((t) => t.title === "Came in from Facebook ads" && t.body?.includes("What's your budget?: $500"))).toBe(true);
    expect((await listApps(a.actor)).find((x) => x.id === id)).toMatchObject({ used: 1, problem: null });
  });

  it("only fills gaps for someone already there, and records no consent when they never asked", async () => {
    const a = await createAgency(`Apps ${rnd()}`);
    const { id } = await addProspect.orThrow(a.actor, { company: "Island HVAC", contactName: "Dana Smith", email: "dana@x.test" } as never);
    const { url } = await source(a, { asked: false });
    await give(url, { email: "DANA@x.test", name: "Someone Else", company: "Other", phone: "902 555 0144" });
    const all = await people(a.organizationId);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id, contactName: "Dana Smith", company: "Island HVAC", phone: "9025550144", consentBasis: null });
  });

  it("refuses what it can't use, and says why on the page", async () => {
    const a = await createAgency(`Apps ${rnd()}`);
    const { url } = await source(a);
    for (const bad of [null, "text", [], {}, { name: "Only a name" }, { email: "not-an-email" }]) expect(await give(url, bad)).toMatchObject({ ok: false, status: 400 });
    expect((await listApps(a.actor))[0].problem).toMatch(/no email or phone/);
    expect(await people(a.organizationId)).toHaveLength(0);
  });

  it("leaves out web addresses a stranger typed, but keeps them in the history", async () => {
    const a = await createAgency(`Apps ${rnd()}`);
    await saveField.orThrow(a.actor, { label: "Wants", type: "text", options: [] });
    const { url } = await source(a);
    expect(await give(url, { email: "ad@x.test", company: "Win ht[tps://evil.test/x", wants: "A roof, see https://evil.test/y" })).toEqual({ ok: true });
    const [p] = await people(a.organizationId);
    expect(p).toMatchObject({ company: "Win", custom: { wants: "A roof, see" } });
    expect(JSON.stringify((await prospectDetail(a.actor, p.id)).timeline)).toContain("https://evil.test/y");
  });

  it("copes with odd characters and huge lists, and doesn't hand people to someone who left", async () => {
    const a = await createAgency(`Apps ${rnd()}`);
    await saveField.orThrow(a.actor, { label: "Constructor", type: "text", options: [] });
    const { url } = await source(a);
    await systemDb().update(memberships).set({ status: "deactivated" }).where(eq(memberships.organizationId, a.organizationId));
    const emoji = "x".repeat(999) + "\u{1F600}";
    expect(await give(url, { email: "odd@x.test", name: "Na\u0000me \ud800", constructor: emoji, __proto__: { polluted: true }, list: Array.from({ length: 5000 }, (_, i) => i), deep: { a: { b: { c: { d: { e: 1 } } } } }, ...Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${i}`, i])) })).toEqual({ ok: true });
    const [p] = await people(a.organizationId);
    expect(p).toMatchObject({ contactName: "Name", ownerId: null, custom: { constructor: "x".repeat(999) } });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("stops working with a new address, a changed address, a removed app or a closed account", async () => {
    const a = await createAgency(`Apps ${rnd()}`);
    const { id, url } = await source(a);
    const v = { email: "x@x.test" };
    const next = (await newAppAddress.orThrow(a.actor, { id })).url;
    expect(await give(url, v)).toMatchObject({ status: 404 });
    expect(await appIn("nonsense", async () => v)).toMatchObject({ status: 404 });
    expect(await give(`${next}x`, v)).toMatchObject({ status: 404 });
    expect(await give(next, v)).toEqual({ ok: true });
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, a.organizationId));
    expect(await give(next, v)).toMatchObject({ status: 404 });
    await systemDb().update(organizations).set({ suspendedAt: null }).where(eq(organizations.id, a.organizationId));
    await deleteApp.orThrow(a.actor, { id });
    expect(await give(next, v)).toMatchObject({ status: 404 });
  });

  it("takes JSON or a form post, and nothing huge or broken", async () => {
    const a = await createAgency(`Apps ${rnd()}`);
    const token = tokenOf((await source(a)).url);
    const post = (body: string, type: string) => POST(new Request("http://x.test/api", { method: "POST", body, headers: { "content-type": type } }), { params: Promise.resolve({ token }) });
    expect((await post(JSON.stringify({ email: "j@x.test" }), "application/json")).status).toBe(200);
    expect((await post("email=f%40x.test&name=Fay", "application/x-www-form-urlencoded")).status).toBe(200);
    expect((await post("{oops", "application/json")).status).toBe(400);
    expect([400, 413]).toContain((await post(JSON.stringify({ email: "big@x.test", x: "y".repeat(120_000) }), "application/json")).status);
    expect((await people(a.organizationId)).map((p) => p.email).sort()).toEqual(["f@x.test", "j@x.test"]);
  });

  it("starts a workflow for that app only", async () => {
    const a = await createAgency(`Apps ${rnd()}`);
    const [one, two] = [await source(a, { name: "Ads" }), await source(a, { name: "Sheet" })];
    const w = await flow(a, { type: "app", value: one.id }, [{ ...newStep("notify"), title: "Call them now" } as Step]);
    await give(two.url, { email: "two@x.test" });
    await processEvents();
    expect(await systemDb().select().from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.workflowId, w))).toHaveLength(0);
    await give(one.url, { email: "one@x.test" });
    await processEvents();
    expect(await systemDb().select().from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.workflowId, w))).toHaveLength(1);
    expect((await systemDb().select().from(notifications).where(eq(notifications.organizationId, a.organizationId))).some((n) => n.title === "Call them now")).toBe(true);
  });
});

describe("people going out", () => {
  it("only takes a Make or Zapier address, and never shows it again", async () => {
    const a = await createAgency(`Apps ${rnd()}`);
    for (const url of ["", "http://hook.eu2.make.com/abcdefghijk", "https://evil.test/hook", "https://hook.eu2.make.com.evil.test/abcdefgh", "http://169.254.169.254/latest/meta-data"]) await expect(saveApp.orThrow(a.actor, { direction: "out", name: "Sheet", url })).rejects.toThrow(/webhook address/);
    const { id, url } = await saveApp.orThrow(a.actor, { direction: "out", name: "Sheet", url: MAKE });
    expect(url).toBeNull();
    expect(JSON.stringify(await listApps(a.actor))).not.toContain("abcdefghijklmnop");
    expect((await systemDb().select().from(outboundApps).where(eq(outboundApps.id, id)))[0].secret).not.toContain("abcdefgh");
    await testApp(a.actor, id);
    expect(sent[0]).toMatchObject({ url: MAKE, body: { test: true, prospect: { company: "Test Plumbing" } } });
  });

  it("a workflow hands a prospect over once, with what they said about being contacted", async () => {
    const a = await createAgency(`Apps ${rnd()}`);
    const { id: appId } = await saveApp.orThrow(a.actor, { direction: "out", name: "Sheet", url: MAKE });
    const w = await flow(a, { type: "tag", value: "won" }, [{ ...newStep("app"), appId } as Step]);
    const { id } = await addProspect.orThrow(a.actor, { company: "Island HVAC", contactName: "Dana Smith", email: `d${rnd()}@x.test` } as never);
    await systemDb().update(outboundProspects).set({ dndSms: true }).where(eq(outboundProspects.id, id));
    await setTags.orThrow(a.actor, { id, add: ["won"] });
    await processEvents();
    await processEvents();
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({ event: "prospect", test: false, workflow: "To the sheet", prospect: { id, company: "Island HVAC", first_name: "Dana", tags: ["won"], do_not_text: true, do_not_email: false } });
    const [r] = await systemDb().select().from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.workflowId, w));
    expect(r.log.map((l) => l.text)).toContain("Handed to Sheet");
    await expect(deleteApp.orThrow(a.actor, { id: appId })).rejects.toThrow(/To the sheet/);
  });

  it("says so when the other side refuses", async () => {
    const a = await createAgency(`Apps ${rnd()}`);
    answer = { state: "no", why: "Make is over its limit for now." };
    const { id: appId } = await saveApp.orThrow(a.actor, { direction: "out", name: "Sheet", url: MAKE });
    const w = await flow(a, { type: "tag", value: "won" }, [{ ...newStep("app"), appId } as Step]);
    const { id } = await addProspect.orThrow(a.actor, { company: "Island HVAC" } as never);
    await setTags.orThrow(a.actor, { id, add: ["won"] });
    await processEvents();
    const [r] = await systemDb().select().from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.workflowId, w));
    expect(r.log.map((l) => l.text).join()).toMatch(/didn't work\. Make is over its limit/);
    expect((await listApps(a.actor))[0].problem).toMatch(/over its limit/);
    await expect(testApp(a.actor, appId)).rejects.toThrow(/over its limit/);
  });

  it("setting one up needs the right to export, and other businesses can't touch it", async () => {
    const a = await createAgency(`Apps ${rnd()}`);
    const { actor: rep } = await addMember(a.actor, "sales", "Sam Rep");
    const { id } = await source(a);
    const seen = await listApps(rep);
    expect(seen[0].url).toBeNull();
    await expect(source({ actor: rep })).rejects.toThrow();
    await expect(newAppAddress.orThrow(rep, { id })).rejects.toThrow();
    const b = await createAgency(`Other ${rnd()}`);
    for (const f of [() => newAppAddress.orThrow(b.actor, { id }), () => deleteApp.orThrow(b.actor, { id }), () => testApp(b.actor, id), () => saveApp.orThrow(b.actor, { id, direction: "in", name: "Mine" }), () => flow(b, {}, [{ ...newStep("app"), appId: id } as Step])]) await expect(f()).rejects.toThrow(/not found/i);
    const c = await createOrgWithOwner(`Plain ${rnd()}`);
    await expect(source(c)).rejects.toThrow();
  });
});

it("the ready-made workflow for ad leads can be turned on as it is", async () => {
  const a = await createAgency(`Apps ${rnd()}`);
  const r = RECIPES.find((x) => x.key === "ad_lead")!;
  const { id } = await saveWorkflow.orThrow(a.actor, { name: r.name, trigger: r.trigger, steps: r.steps(), again: false, stopOnReply: true, stopOnBooked: true });
  await switchWorkflow.orThrow(a.actor, { id, on: true });
});
