import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, desc, eq, inArray } from "drizzle-orm";
import { createHmac } from "node:crypto";
import { systemDb } from "@/server/db/client";
import { customers, domainEvents, emailProblems, notifications, organizations, outboundActivity, outboundEmails, outboundMessages, outboundProspects } from "@/server/db/schema";
import { addProspect, bulkPeople, listBulk, listProspects, messageProspect, outboundReport, previewBulk, processDueMessages, prospectDetail, sendBulk, setConsent } from "@/server/domain/outbound";
import { retryCustomerEmail, retryProspectEmail } from "@/server/domain/email-problems";
import { getCustomerProfile } from "@/server/domain/customers";
import { sendEmail } from "@/server/integrations/email";
import { connectHook, dropHook, hookSettings } from "@/server/integrations/email/hook";
import { turnOffReplies, turnOnReplies } from "@/server/integrations/email/replies";
import { getPlatform } from "@/server/integrations/credentials";
import { POST } from "@/app/api/webhooks/email-replies/route";
import { createAgency } from "../support/agency";
import { addMember } from "../support/factories";

type Mail = { to: string; subject: string; tags?: { name: string; value: string }[] };
const SECRET = `whsec_${Buffer.from("a secret only for this test 1234").toString("base64")}`;
const re = vi.hoisted(() => ({ sent: [] as unknown[], hooks: [] as { id: string; endpoint: string; events: string[] }[], stopped: new Map<string, string>(), n: 0 }));
vi.mock("resend", async (orig) => {
  const real = await orig<typeof import("resend")>();
  return {
    Resend: class {
      emails = { send: async (m: unknown) => (re.sent.push(m), { data: { id: `re_${++re.n}_${Math.random()}` }, error: null }) };
      suppressions = {
        get: async (e: string) => (re.stopped.has(e) ? { data: { origin: re.stopped.get(e) }, error: null } : { data: null, error: { message: "not found" } }),
        remove: async (e: string) => (re.stopped.delete(e), { data: {}, error: null }),
      };
      webhooks = {
        verify: (v: never) => new real.Resend("re_x").webhooks.verify(v),
        list: async () => ({ data: { data: [...re.hooks] }, error: null }),
        remove: async (id: string) => void (re.hooks = re.hooks.filter((h) => h.id !== id)),
        create: async (v: { endpoint: string; events: string[] }) => {
          const id = `wh_${Math.random()}`;
          re.hooks.push({ id, ...v });
          return { data: { id, signing_secret: SECRET }, error: null };
        },
      };
    },
  };
});
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

const rnd = () => String(Math.floor(2000000 + Math.random() * 7999999));
const last = () => (re.sent as Mail[]).at(-1)!;
async function post(body: unknown, id = `msg_${rnd()}`, secret = SECRET) {
  const raw = JSON.stringify(body);
  const at = String(Math.floor(Date.now() / 1000));
  const sig = createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${id}.${at}.${raw}`).digest("base64");
  const r = await POST(new Request("http://x/api/webhooks/email-replies", { method: "POST", body: raw, headers: { "svix-id": id, "svix-timestamp": at, "svix-signature": `v1,${sig}` } }));
  return { status: r.status, ...((await r.json()) as { result?: string }) };
}
/** What Resend says about an email that went out. */
const says = (m: Mail, type: "email.bounced" | "email.complained" | "email.suppressed", o: { bounce?: object; id?: string; to?: string[]; tags?: Record<string, string> } = {}) =>
  post({ type, created_at: new Date().toISOString(), data: { email_id: "re_from_resend", to: o.to ?? [m.to], tags: o.tags ?? Object.fromEntries((m.tags ?? []).map((t) => [t.name, t.value])), ...(type === "email.bounced" ? { bounce: o.bounce ?? { type: "Permanent", subType: "General", message: "x" } } : {}) } }, o.id);

async function setup() {
  const a = await createAgency(`Bounces ${rnd()}`);
  await systemDb().update(organizations).set({ addressLine1: "1 Main St", city: "Charlottetown", email: "me@agency.test" }).where(eq(organizations.id, a.organizationId));
  const add = async (v: Record<string, unknown> = {}) => {
    const email = `hana${rnd()}@x.test`;
    const { id } = await addProspect.orThrow(a.actor, { company: "Harbour Roofing", contactName: "Hana Lee", email, ...v } as never);
    await setConsent.orThrow(a.actor, { id, basis: "express", note: "Said yes", at: "2026-12-01", dndEmail: false, dndSms: false });
    return { id, email: String(v.email ?? email) };
  };
  const write = (prospectId: string) => messageProspect(a.actor, { prospectId, channel: "email", subject: "Your website", body: "Hi" } as never);
  const problem = async () => systemDb().select().from(emailProblems).where(eq(emailProblems.organizationId, a.organizationId));
  return { ...a, add, write, problem };
}
const row = async (id: string) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0];
const count = async (id: string, type: string) => (await systemDb().select().from(domainEvents).where(and(eq(domainEvents.entityId, id), eq(domainEvents.type, type)))).length;

beforeEach(async () => {
  process.env.RESEND_API_KEY = "re_test";
  re.sent.length = 0;
  re.hooks = [];
  re.stopped.clear();
  await connectHook(false);
});
afterEach(async () => {
  await turnOffReplies();
  await dropHook();
  delete process.env.RESEND_API_KEY;
});

describe("one connection for replies and problems", () => {
  it("keeps watching for problems while replies go on and off", async () => {
    expect(re.hooks).toMatchObject([{ events: ["email.bounced", "email.complained", "email.suppressed"] }]);
    await turnOnReplies("abc123.resend.app");
    expect(re.hooks).toHaveLength(1);
    expect(re.hooks[0].events).toContain("email.received");
    await turnOffReplies();
    expect(re.hooks).toHaveLength(1);
    expect(re.hooks[0].events).not.toContain("email.received");
    expect(JSON.stringify((await getPlatform("email_hook"))!.value)).not.toContain(SECRET);
    await dropHook();
    expect(re.hooks).toHaveLength(0);
    expect(await hookSettings()).toBeNull();
    expect((await post({ type: "email.bounced", data: {} })).status).toBe(503);
  });

  it("only listens to Resend, and only about emails it sent", async () => {
    const s = await setup();
    const p = await s.add();
    await s.write(p.id);
    const wrong = `whsec_${Buffer.from("somebody else's secret 12345678").toString("base64")}`;
    expect((await post({ type: "email.bounced", data: {} }, undefined, wrong)).status).toBe(400);
    expect((await says({ to: p.email, subject: "" }, "email.bounced")).result).toBe("unknown_email");
    expect((await says(last(), "email.bounced", { tags: { squall_email: "' or 1=1" } })).result).toBe("unknown_email");
    expect((await says(last(), "email.bounced", { to: ["somebody.else@x.test"] })).result).toBe("other_address");
    expect(await s.problem()).toHaveLength(0);
    // Without our own mark on it, Resend's number finds it.
    const [mail] = await systemDb().select().from(outboundEmails).where(eq(outboundEmails.organizationId, s.organizationId));
    expect((await post({ type: "email.bounced", data: { email_id: mail.providerMessageId, to: [p.email], bounce: { type: "Permanent" } } })).result).toBe("bounced");
  });
});

describe("an address that doesn't work", () => {
  it("stops every way of emailing it, says so everywhere, and tells the sender", async () => {
    const s = await setup();
    const [p, twin, fine] = [await s.add(), await s.add(), await s.add()];
    await systemDb().update(outboundProspects).set({ email: p.email.toUpperCase() }).where(eq(outboundProspects.id, twin.id));
    expect((await s.write(p.id)).status).toBe("sent");
    const mail = last();
    expect((await says(mail, "email.bounced", { id: "msg_same_" + p.id })).result).toBe("bounced");
    expect((await says(mail, "email.bounced", { id: "msg_same_" + p.id })).result).toBe("duplicate");
    // The same news under another name.
    expect((await says(mail, "email.suppressed")).result).toBe("again");

    const d = await prospectDetail(s.actor, p.id);
    expect(d.emailProblem).toMatchObject({ kind: "bounced", address: p.email.toLowerCase(), canRetry: true });
    expect(d.messages.items.at(-1)).toMatchObject({ status: "sent", problem: { kind: "bounced" } });
    expect((await systemDb().select().from(outboundActivity).where(eq(outboundActivity.prospectId, p.id))).filter((x) => /came back/.test(x.title))).toHaveLength(1);
    expect(await count(p.id, "outbound.email_bounced")).toBe(1);
    const told = await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, s.organizationId), eq(notifications.type, "email.problem")));
    expect(told).toMatchObject([{ title: "Your email to Harbour Roofing came back", link: `/outbound/prospects/${p.id}` }]);

    const before = re.sent.length;
    await expect(s.write(p.id)).rejects.toThrow(/come back, so this can't go out/);
    await expect(s.write(twin.id)).rejects.toThrow(/come back/);
    expect(await sendEmail({ organizationId: s.organizationId, to: p.email, subject: "Invoice", category: "invoice", html: "x" })).toMatchObject({ status: "failed", error: expect.stringMatching(/come back/) });
    expect(re.sent).toHaveLength(before);
    // Another business may still reach them, and an email about their own account always goes.
    const other = await setup();
    expect((await sendEmail({ organizationId: other.organizationId, to: p.email, subject: "Invoice", category: "invoice", html: "x" })).status).toBe("sent");
    expect((await sendEmail({ organizationId: s.organizationId, to: p.email, subject: "Join us", category: "team.invitation", html: "x" })).status).toBe("sent");

    const target = { ids: [p.id, twin.id, fine.id] };
    expect(await previewBulk(s.actor, target as never, "email")).toEqual({ ok: 1, skipped: [{ reason: "Emails to this address come back", n: 2 }], odd: [] });
    const found = await listProspects(s.actor, { rules: [{ field: "emailFails", op: "yes", value: "" }] } as never);
    expect(found.rows.map((r) => r.id).sort()).toEqual([p.id, twin.id].sort());

    // Another address starts fresh.
    await systemDb().update(outboundProspects).set({ email: `new${rnd()}@x.test` }).where(eq(outboundProspects.id, p.id));
    expect((await prospectDetail(s.actor, p.id)).emailProblem).toBeNull();
    expect((await s.write(p.id)).status).toBe("sent");
  });

  it("skips what was already waiting, and counts it in results and reports", async () => {
    const s = await setup();
    const [a, b] = [await s.add(), await s.add()];
    const { id } = await sendBulk.orThrow(s.actor, { target: { ids: [a.id, b.id] }, name: "News", channel: "email", subject: "News", body: "Hi" } as never);
    await processDueMessages(new Date(Date.now() + 1000), 200);
    const mine = (re.sent as Mail[]).find((m) => m.to === a.email)!;
    await systemDb().insert(outboundMessages).values({ organizationId: s.organizationId, prospectId: a.id, channel: "email", source: "workflow", subject: "Later", body: "Hi", sendAt: new Date(), userId: s.owner.id });
    expect((await says(mine, "email.bounced")).result).toBe("bounced");
    await processDueMessages(new Date(Date.now() + 1000), 200);
    const [late] = await systemDb().select().from(outboundMessages).where(and(eq(outboundMessages.prospectId, a.id), eq(outboundMessages.subject, "Later")));
    expect(late).toMatchObject({ status: "skipped", error: "Emails to this address come back" });
    expect((await listBulk(s.actor)).find((c) => c.id === id)).toMatchObject({ sent: 2, problems: 1 });
    expect((await bulkPeople(s.actor, id))[0]).toMatchObject({ prospectId: a.id, problem: "bounced" });
    expect((await outboundReport(s.actor, 30, null)).messages.find((m) => m.source === "bulk")).toMatchObject({ sent: 2, problems: 1 });
    // Nobody gets an alert for each one in a bulk email.
    expect(await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, s.organizationId), eq(notifications.type, "email.problem")))).toHaveLength(0);
  });

  it("only marks the email when it came back this once", async () => {
    const s = await setup();
    const p = await s.add();
    await s.write(p.id);
    expect((await says(last(), "email.bounced", { bounce: { type: "Transient", subType: "MailboxFull" } })).result).toBe("later");
    const d = await prospectDetail(s.actor, p.id);
    expect(d.emailProblem).toBeNull();
    expect(d.messages.items.at(-1)!.problem).toEqual({ kind: "later", note: "Their mailbox is full." });
    expect(await count(p.id, "outbound.email_bounced")).toBe(0);
    expect((await s.write(p.id)).status).toBe("sent");
  });

  it("can be tried again, three times at most, and takes it off Resend's own list", async () => {
    const s = await setup();
    const p = await s.add();
    for (let i = 1; i <= 3; i++) {
      expect((await s.write(p.id)).status).toBe("sent");
      re.stopped.set(p.email.toLowerCase(), "bounce");
      await says(last(), i === 2 ? "email.suppressed" : "email.bounced");
      expect(await s.problem()).toMatchObject([{ times: i, clearedAt: null }]);
      if (i < 3) await retryProspectEmail(s.actor, p.id);
      // A late notice about the old email doesn't take that back.
      if (i < 3) await says(last(), "email.suppressed");
      if (i < 3) expect((await s.problem())[0].clearedAt).not.toBeNull();
      if (i < 3) expect(re.stopped.size).toBe(0);
    }
    expect((await prospectDetail(s.actor, p.id)).emailProblem!.canRetry).toBe(false);
    await expect(retryProspectEmail(s.actor, p.id)).rejects.toThrow(/came back 3 times/);
  });

  it("is for people who may change that prospect", async () => {
    const s = await setup();
    const p = await s.add();
    await s.write(p.id);
    await says(last(), "email.bounced");
    const other = await setup();
    await expect(retryProspectEmail(other.actor, p.id)).rejects.toThrow();
    const { actor: tech } = await addMember(s.actor, "technician", "Tess");
    await expect(retryProspectEmail(tech, p.id)).rejects.toThrow();
    expect((await s.problem())[0].clearedAt).toBeNull();
  });
});

describe("marked as spam", () => {
  it("stops their emails for good", async () => {
    const s = await setup();
    const p = await s.add();
    await s.write(p.id);
    const mail = last();
    expect((await says(mail, "email.complained")).result).toBe("spam");
    expect((await row(p.id)).dndEmail).toBe(true);
    expect((await systemDb().select().from(outboundActivity).where(eq(outboundActivity.prospectId, p.id)).orderBy(desc(outboundActivity.createdAt))).map((x) => x.title)).toContain("Stopped emails by marking one as spam");
    await expect(retryProspectEmail(s.actor, p.id)).rejects.toThrow(/marked an email from you as spam/);
    // Somebody unticking "They don't want emails" by hand doesn't bring them back either.
    await setConsent.orThrow(s.actor, { id: p.id, basis: "express", note: "Said yes", at: "2026-12-01", dndEmail: false, dndSms: false });
    await expect(s.write(p.id)).rejects.toThrow(/as spam, so this can't go out/);
    // A later bounce doesn't turn it into something that can be tried again.
    await says(mail, "email.bounced");
    expect(await s.problem()).toMatchObject([{ kind: "spam" }]);
  });

  it("on another business's email can't be undone by trying again", async () => {
    const s = await setup();
    const p = await s.add();
    await s.write(p.id);
    await says(last(), "email.suppressed");
    re.stopped.set(p.email.toLowerCase(), "complaint");
    await expect(retryProspectEmail(s.actor, p.id)).rejects.toThrow(/marked as spam/);
    expect(re.stopped.size).toBe(1);
  });

  it("an alert to staff changes nothing for customers", async () => {
    const s = await setup();
    await sendEmail({ organizationId: s.organizationId, to: "boss@x.test", subject: "Alert", category: "notification.lead", html: "x" });
    expect((await says(last(), "email.complained")).result).toBe("noted");
    expect(await s.problem()).toHaveLength(0);
  });
});

describe("customers", () => {
  it("show it on their page, and the people who handle invoices hear about it", async () => {
    const s = await setup();
    const email = `cust${rnd()}@x.test`;
    const [c] = await systemDb().insert(customers).values({ organizationId: s.organizationId, displayName: "Ada", email }).returning();
    await sendEmail({ organizationId: s.organizationId, to: email, subject: "Invoice 12", category: "invoice", entityType: "invoice", entityId: c.id, html: "x" });
    await says(last(), "email.bounced");
    const profile = await getCustomerProfile(s.actor, c.id);
    expect(profile.mergedIntoId === null && profile.emailProblem).toMatchObject({ kind: "bounced", address: email });
    const [told] = await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, s.organizationId), inArray(notifications.type, ["email.problem"])));
    expect(told).toMatchObject({ title: '"Invoice 12" came back', link: `/invoices/${c.id}` });
    await retryCustomerEmail(s.actor, c.id);
    expect((await sendEmail({ organizationId: s.organizationId, to: email, subject: "Again", category: "invoice", html: "x" })).status).toBe("sent");
  });
});
