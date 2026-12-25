import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations, outboundActivity, outboundMessages, outboundProspects, outboundSaved, outboundWorkflowRuns } from "@/server/db/schema";
import { addProspect, addToWorkflow, deleteSaved, listSaved, messageProspect, pageDetail, previewEmail, processDueMessages, processDueRuns, publicPage, savePage, saveSaved, saveScript, saveWorkflow, setConsent, setOwnProspectsOnly, setPageLive, startProposal, submitPage, switchWorkflow } from "@/server/domain/outbound";
import { loadActor } from "@/server/auth/context";
import { processEvents } from "@/server/events/processor";
import { DEFAULT_STYLE, newBlock, newField, overCountdowns, pageProblem, pointsFor, pointsRange, startForm, type Block, type PageForm } from "@/lib/landing-pages";
import { fillScript } from "@/lib/outbound";
import { newStep, triggerMatches, triggerProblem, type Step, type Trigger } from "@/lib/outbound-workflows";
import { fillSaved, savedIn } from "@/lib/saved-details";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; html: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));
beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  mail.sent.length = 0;
});
afterEach(() => void delete process.env.RESEND_API_KEY);

const rnd = () => Math.random().toString(36).slice(2, 8);
const hero = (heading: string) => ({ ...newBlock("hero", "hero1"), heading, side: "form" }) as Block;
const scored = (o: Partial<PageForm> = {}): PageForm =>
  startForm("Acme", {
    fields: [
      { ...newField("choice", "size1"), label: "How many vans?", options: ["One", "Two to five", "More"], points: [0, 10, 25], required: true },
      { ...newField("checks", "want1"), label: "What do you want?", options: ["Calls", "Website", "Just looking"], points: [5, 5, -20] },
      { ...newField("choice", "when1"), label: "When?", options: ["Now", "Later"], points: [100, 0], showIf: { id: "size1", is: ["More"] } },
      newField("email", "mail1"),
    ],
    ...o,
  });

async function setup() {
  const a = await createAgency(`Saved ${rnd()}`);
  await systemDb().update(organizations).set({ addressLine1: "1 Main St", city: "Charlottetown" }).where(eq(organizations.id, a.organizationId));
  const person = async () => {
    const { id } = await addProspect.orThrow(a.actor, { company: "Island HVAC", email: `p${rnd()}@x.test`, contactName: "Dana Smith" } as never);
    await setConsent.orThrow(a.actor, { id, basis: "express", note: "Said yes", at: "2026-12-01", dndEmail: false, dndSms: false });
    return id;
  };
  const page = async (o: { blocks?: Block[]; form?: PageForm } = {}, live = true) => {
    const p = await savePage.orThrow(a.actor, { kind: "page", name: "Offer page", blocks: [hero("Hello")], form: startForm("Acme"), style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "", listId: "", ownerId: "", ...o });
    if (live) await setPageLive.orThrow(a.actor, { id: p.id, live: true });
    return p;
  };
  const offer = await saveSaved.orThrow(a.actor, { name: "This month's offer", value: "No setup fee" });
  return { ...a, person, page, offer };
}
const score = async (email: string) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.email, email)))[0]?.score;

describe("saved details", () => {
  it("fills in only what's saved, and never twice over", () => {
    expect(fillSaved("{{saved.offer}} for {{first_name}}, {{ saved.Gone }}", { offer: "{{saved.offer}}" })).toBe("{{saved.offer}} for {{first_name}}, {{ saved.Gone }}");
    expect(fillSaved("{{saved.constructor}}", {})).toBe("{{saved.constructor}}");
    expect(savedIn("{{saved.a}} {{saved.A}} {{custom.b}}")).toEqual(["a"]);
    expect(fillScript("Hi {{first_name}}, {{saved.offer}} {{saved.no}}", { first_name: "Dana", "saved.offer": "half off" })).toBe("Hi Dana, half off {{saved.no}}");
  });

  it("goes out as it reads on the day it's sent, in the words and in the subject", async () => {
    const s = await setup();
    expect(s.offer.key).toBe("this_months_offer");
    const id = await s.person();
    const later = new Date(Date.now() + 3600_000).toISOString();
    await messageProspect(s.actor, { prospectId: id, channel: "email", subject: "{{saved.this_months_offer}}", body: "Hi {{first_name}}: {{saved.this_months_offer}}", sendAt: later });
    await saveSaved.orThrow(s.actor, { id: s.offer.id, name: "Offer", value: "Half off\nuntil May" });
    expect((await listSaved(s.actor))[0]).toMatchObject({ name: "Offer", key: "this_months_offer" });
    await processDueMessages(new Date(Date.now() + 2 * 3600_000));
    expect(mail.sent[0].subject).toBe("Half off until May");
    expect(mail.sent[0].html).toContain("Half off<br>until May");
    const seen = await previewEmail(s.actor, { subject: "{{saved.this_months_offer}}", body: "x", auto: false });
    expect(seen).toMatchObject({ subject: "Half off until May", missing: [] });
  });

  it("won't take one that isn't there, or a button to words that aren't an address", async () => {
    const s = await setup();
    const id = await s.person();
    const send = (body: string) => messageProspect(s.actor, { prospectId: id, channel: "email", subject: "Hi", body });
    await expect(send("{{saved.nope}}")).rejects.toThrow(/no saved detail called nope/);
    await expect(send("[See it]({{saved.this_months_offer}})")).rejects.toThrow(/full web address/);
    const site = await saveSaved.orThrow(s.actor, { name: "Price list", value: "https://acme.test/prices" });
    await expect(send("[See it]({{saved.price_list}})")).resolves.toMatchObject({ status: "sent" });
    expect(mail.sent[0].html).toMatch(/<a href="[^"]+"[^>]*>See it<\/a>/);
    await saveScript.orThrow(s.actor, { kind: "email", title: "Prices", body: "[See it]({{ saved.price_list }})" });
    await expect(saveSaved.orThrow(s.actor, { id: site.id, name: "Price list", value: "Ask us" })).rejects.toThrow(/It's in: Prices/);
    await expect(saveSaved.orThrow(s.actor, { name: "x", value: "{{first_name}}" })).rejects.toThrow();
  });

  it("stays while something still uses it, and says what", async () => {
    const s = await setup();
    const steps = [{ ...newStep("email"), subject: "Hi", body: "{{saved.this_months_offer}}" }] as Step[];
    const flow = { name: "Welcome", trigger: { type: "manual", value: "", rules: [] }, again: true, stopOnReply: false, stopOnBooked: false } as const;
    const w = await saveWorkflow.orThrow(s.actor, { ...flow, trigger: { ...flow.trigger, rules: [] }, steps });
    const p = await s.page({ blocks: [hero("Now: {{saved.this_months_offer}}")] });
    await expect(deleteSaved.orThrow(s.actor, { id: s.offer.id })).rejects.toThrow(/Welcome, Offer page/);
    await savePage.orThrow(s.actor, { id: p.id, kind: "page", name: "Offer page", blocks: [hero("Hello")], form: startForm("Acme"), style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "", listId: "", ownerId: "" });
    // Somebody halfway through the old version still needs it.
    await saveWorkflow.orThrow(s.actor, { ...flow, trigger: { ...flow.trigger, rules: [] }, id: w.id, steps: [{ ...newStep("wait"), minutes: 60 } as Step, ...steps] });
    await switchWorkflow.orThrow(s.actor, { id: w.id, on: true });
    await addToWorkflow.orThrow(s.actor, { workflowId: w.id, target: { ids: [await s.person()] } } as never);
    await saveWorkflow.orThrow(s.actor, { ...flow, trigger: { ...flow.trigger, rules: [] }, id: w.id, steps: [{ ...newStep("wait"), minutes: 60 } as Step] });
    await expect(deleteSaved.orThrow(s.actor, { id: s.offer.id })).rejects.toThrow(/Welcome/);
    await systemDb().update(outboundWorkflowRuns).set({ status: "done" }).where(eq(outboundWorkflowRuns.workflowId, w.id));
    await deleteSaved.orThrow(s.actor, { id: s.offer.id });
    expect(await listSaved(s.actor)).toEqual([]);
  });

  it("shows on a public page, a thank-you and a proposal, but never in what people agree to", async () => {
    const s = await setup();
    await saveSaved.orThrow(s.actor, { name: "Secret margin", value: "we pay half" });
    const p = await s.page({ blocks: [hero("Now: {{saved.this_months_offer}}")], form: startForm("Acme", { button: "Get {{saved.this_months_offer}}", thanksTitle: "{{saved.this_months_offer}} it is" }) });
    const seen = JSON.stringify(await publicPage(p.slug));
    expect(seen).toContain("Now: No setup fee");
    expect(seen).toContain("Get No setup fee");
    expect(seen).not.toMatch(/we pay half|saved\./);
    // A visitor can't get at one by typing its code.
    const email = `v${rnd()}@x.test`;
    const r = await submitPage(p.slug, { answers: { fname1: "{{saved.secret_margin}}", femail: email } });
    expect(r).toEqual({ thanks: { title: "No setup fee it is", body: expect.any(String) } });
    expect(JSON.stringify(r)).not.toContain("we pay half");
    await expect(s.page({ blocks: [hero("{{saved.nope}}")] })).rejects.toThrow(/no saved detail called nope/);
    await expect(s.page({ form: startForm("Acme", { consent: "Yes to {{saved.this_months_offer}}" }) })).rejects.toThrow(/permission line/);
    const made = await startProposal(s.actor, await s.person(), undefined);
    expect(made.title).toBe("Proposal for Island HVAC");
  });

  it("belongs to one business, and to people who see every prospect", async () => {
    const s = await setup();
    const other = await createAgency(`Other ${rnd()}`);
    await expect(saveSaved.orThrow(other.actor, { id: s.offer.id, name: "Mine", value: "now" })).rejects.toThrow(/not found/i);
    await expect(deleteSaved.orThrow(other.actor, { id: s.offer.id })).rejects.toThrow(/not found/i);
    expect(await listSaved(other.actor)).toEqual([]);
    const crm = await createOrgWithOwner();
    await expect(saveSaved.orThrow(crm.actor, { name: "x", value: "y" })).rejects.toThrow();
    await expect(listSaved(crm.actor)).rejects.toThrow();
    const rep = await addMember(s.actor, "sales", "Remy Rep");
    await setOwnProspectsOnly.orThrow(s.actor, { on: true });
    const limited = (await loadActor(rep.actor.userId!, s.organizationId))!;
    expect(await listSaved(limited)).toHaveLength(1);
    await expect(saveSaved.orThrow(limited, { name: "x", value: "y" })).rejects.toThrow(/sees all prospects/);
    await expect(deleteSaved.orThrow(limited, { id: s.offer.id })).rejects.toThrow(/sees all prospects/);
    expect(await systemDb().select().from(outboundSaved).where(eq(outboundSaved.organizationId, s.organizationId))).toHaveLength(1);
  });
});

describe("points", () => {
  it("add up what this person was asked", () => {
    const f = scored().fields;
    expect(pointsFor(f, { size1: "Two to five", want1: ["Calls", "Calls", "Website"], when1: "Now" })).toBe(20);
    expect(pointsFor(f, { size1: "More", when1: "Now", want1: ["Just looking"] })).toBe(105);
    expect(pointsFor(f, { size1: "Made up" })).toBe(0);
    expect(pointsFor(startForm("x").fields, {})).toBeNull();
    expect(pointsRange(f)).toEqual([-20, 135]);
    expect(pageProblem({ kind: "form", blocks: [], form: startForm("x", { after: "url", url: "https://a.test", minPoints: 5 }) })).toMatch(/Give some answers points/);
  });

  it("raise the prospect's score, once per form, and decide who goes on", async () => {
    const s = await setup();
    const p = await s.page({ form: scored({ after: "url", url: "https://acme.test/book", minPoints: 20, thanksTitle: "Thanks for telling us" }) });
    // Neither the points nor the bar are for visitors to see.
    const seen = JSON.stringify((await publicPage(p.slug))!.form);
    expect(seen).not.toMatch(/points|minPoints/i);
    const email = `s${rnd()}@x.test`;
    const send = (answers: Record<string, string | string[]>) => submitPage(p.slug, { answers: { mail1: email, ...answers } });
    expect(await send({ size1: "One", want1: ["Calls"] })).toMatchObject({ thanks: { title: "Thanks for telling us" } });
    expect(await score(email)).toBe(5);
    expect(await send({ size1: "More", when1: "Later" })).toEqual({ go: "https://acme.test/book" });
    expect(await score(email)).toBe(25);
    await send({ size1: "More", when1: "Later" });
    expect(await score(email)).toBe(25);
    expect((await pageDetail(s.actor, p.id)).people.map((x) => x.points)).toEqual([25, 25, 5]);
    const [row] = await systemDb().select({ id: outboundProspects.id }).from(outboundProspects).where(eq(outboundProspects.email, email));
    const notes = await systemDb().select({ detail: outboundActivity.detail }).from(outboundActivity).where(and(eq(outboundActivity.prospectId, row.id), eq(outboundActivity.kind, "form")));
    expect(notes.some((n) => n.detail?.endsWith("Points: 5"))).toBe(true);
  });

  it("can go up and down in a workflow", async () => {
    const s = await setup();
    const id = await s.person();
    const steps = [{ ...newStep("points"), n: 30 }, { ...newStep("points"), n: -10 }] as Step[];
    const w = await saveWorkflow.orThrow(s.actor, { name: "Warm", trigger: { type: "manual", value: "", rules: [] }, steps, again: false, stopOnReply: false, stopOnBooked: false });
    await switchWorkflow.orThrow(s.actor, { id: w.id, on: true });
    await addToWorkflow.orThrow(s.actor, { workflowId: w.id, target: { ids: [id] } } as never);
    await processDueRuns();
    const [run] = await systemDb().select().from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.workflowId, w.id));
    expect(run.log.map((l) => l.text)).toEqual(expect.arrayContaining(["Score up 30, now 30", "Score down 10, now 20"]));
    expect((await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0].score).toBe(20);
    expect(await systemDb().select().from(outboundMessages).where(eq(outboundMessages.prospectId, id))).toHaveLength(0);
  });
});

describe("a score that reaches a number", () => {
  const at = (value: string): Trigger => ({ type: "score", value, rules: [] });
  const went = (from: number, to: number) => triggerMatches(at("50"), "outbound.score_changed", { from, to });

  it("counts only on the way up, and only when it passes the number", () => {
    expect([went(49, 50), went(0, 90), went(-5, 50)]).toEqual([true, true, true]);
    expect([went(50, 60), went(60, 50), went(60, 40), went(0, 49)]).toEqual([false, false, false, false]);
    expect(triggerMatches(at(""), "outbound.score_changed", { from: 0, to: 9 })).toBe(false);
    expect(triggerMatches(at("50"), "outbound.tag_added", { from: 0, to: 90 })).toBe(false);
    expect([triggerProblem(at("")), triggerProblem(at("0")), triggerProblem(at("50"))]).toEqual(["Say which score starts it", "Say which score starts it", null]);
  });

  it("starts a workflow from a form or from another workflow's points", async () => {
    const s = await setup();
    const flow = async (trigger: Trigger, steps: Step[]) => {
      const w = await saveWorkflow.orThrow(s.actor, { name: `Flow ${rnd()}`, trigger, steps, again: true, stopOnReply: false, stopOnBooked: false });
      await switchWorkflow.orThrow(s.actor, { id: w.id, on: true });
      return w.id;
    };
    const hot = await flow(at("25"), [{ ...newStep("tag"), add: "hot" } as Step]);
    const warm = await flow({ type: "manual", value: "", rules: [] }, [{ ...newStep("points"), n: 30 } as Step]);
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        await processEvents();
        await processDueRuns();
      }
    };
    const runs = async (prospectId: string) => (await systemDb().select().from(outboundWorkflowRuns).where(and(eq(outboundWorkflowRuns.workflowId, hot), eq(outboundWorkflowRuns.prospectId, prospectId)))).length;

    const p = await s.page({ form: scored() });
    const email = `h${rnd()}@x.test`;
    const send = async (answers: Record<string, string | string[]>) => {
      await submitPage(p.slug, { answers: { mail1: email, ...answers } });
      await settle();
    };
    await send({ size1: "Two to five" });
    const [row] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.email, email));
    expect([row.score, await runs(row.id)]).toEqual([10, 0]);
    await send({ size1: "More", when1: "Later" });
    expect(await runs(row.id)).toBe(1);
    // Higher still, but it was already past the number.
    await send({ size1: "More", when1: "Now" });
    expect(await runs(row.id)).toBe(1);
    expect((await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, row.id)))[0]).toMatchObject({ score: 125, tags: expect.arrayContaining(["hot"]) });

    const other = await s.person();
    await addToWorkflow.orThrow(s.actor, { workflowId: warm, target: { ids: [other] } } as never);
    await settle();
    expect([await runs(other), await runs(row.id)]).toEqual([1, 1]);
  });

  it("won't go on without a number", async () => {
    const s = await setup();
    const w = await saveWorkflow.orThrow(s.actor, { name: "Hot", trigger: at(""), steps: [{ ...newStep("tag"), add: "hot" } as Step], again: true, stopOnReply: false, stopOnBooked: false });
    await expect(switchWorkflow.orThrow(s.actor, { id: w.id, on: true })).rejects.toThrow(/which score/);
  });
});

describe("a countdown", () => {
  const end = (until: string, done = "") => ({ ...newBlock("countdown", "count1"), heading: "Ends soon", until, done }) as Block;
  const hours = (n: number) => new Date(Date.now() + n * 3600_000).toISOString();

  it("needs a moment to count to", async () => {
    const s = await setup();
    const p = await s.page({ blocks: [hero("Hello"), end("")] }, false);
    await expect(setPageLive.orThrow(s.actor, { id: p.id, live: true })).rejects.toThrow(/choose when it ends/);
    await expect(s.page({ blocks: [hero("Hello"), end("next week")] })).rejects.toThrow();
  });

  it("is the same for every visitor, and leaves when it's over", async () => {
    const s = await setup();
    const until = hours(5);
    const p = await s.page({ blocks: [hero("Hello"), end(until, "Ask us about {{saved.this_months_offer}}")] });
    const seen = async (v: string) => (await publicPage(p.slug, v))!.blocks[1];
    expect(await seen("a")).toEqual(await seen("b"));
    expect(await seen("a")).toMatchObject({ type: "countdown", until, done: "Ask us about No setup fee" });
    const late = Date.now() + 6 * 3600_000;
    expect(overCountdowns([hero("Hello"), end(until, "It's over")], late)[1]).toMatchObject({ type: "text", body: "It's over" });
    expect(overCountdowns([hero("Hello"), end(until)], late)).toHaveLength(1);
    const old = await s.page({ blocks: [hero("Hello"), end(hours(-1), "Now: {{saved.this_months_offer}}"), { ...end(hours(-1)), id: "count2" } as Block] });
    expect((await publicPage(old.slug))!.blocks.slice(1)).toEqual([{ id: "count1", type: "text", heading: "", body: "Now: No setup fee" }]);
  });
});
