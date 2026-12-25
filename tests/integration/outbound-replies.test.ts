import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { createHmac } from "node:crypto";
import { systemDb } from "@/server/db/client";
import { domainEvents, notifications, organizations, outboundMessages, outboundPeople, outboundProspects, outboundReplies, webhookEvents } from "@/server/db/schema";
import { addProspect, bulkPeople, listBulk, logReply, mergeProspects, messageProspect, outboundReport, processDueMessages, prospectDetail, savePerson, sendBulk, setConsent } from "@/server/domain/outbound";
import { codeIn, replySettings, testReplies, turnOffReplies, turnOnReplies } from "@/server/integrations/email/replies";
import { getPlatform } from "@/server/integrations/credentials";
import { POST } from "@/app/api/webhooks/email-replies/route";
import { createAgency } from "../support/agency";

type Mail = { to: string; subject: string; text?: string; headers?: Record<string, string>; replyTo?: string[] };
const SECRET = `whsec_${Buffer.from("a secret only for this test 1234").toString("base64")}`;
const re = vi.hoisted(() => ({ sent: [] as unknown[], box: new Map<string, Record<string, unknown>>(), hooks: [] as { id: string; endpoint: string }[], refuse: "" }));
vi.mock("resend", async (orig) => {
  const real = await orig<typeof import("resend")>();
  return {
    Resend: class {
      emails = {
        send: async (m: unknown) => (re.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }),
        receiving: { get: async (id: string) => (re.box.has(id) ? { data: re.box.get(id), error: null } : { data: null, error: { message: "not found" } }) },
      };
      webhooks = {
        verify: (v: never) => new real.Resend("re_x").webhooks.verify(v),
        list: async () => ({ data: { data: [...re.hooks] }, error: null }),
        remove: async (id: string) => void (re.hooks = re.hooks.filter((h) => h.id !== id)),
        create: async (v: { endpoint: string }) => {
          if (re.refuse) return { data: null, error: { message: re.refuse } };
          const id = `wh_${Math.random()}`;
          re.hooks.push({ id, endpoint: v.endpoint });
          return { data: { id, signing_secret: SECRET }, error: null };
        },
      };
    },
  };
});
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

const sent = () => re.sent as Mail[];
const last = () => sent().at(-1)!;
const rnd = () => String(Math.floor(2000000 + Math.random() * 7999999));

const post = (body: unknown, o: { secret?: string; id?: string; at?: number } = {}) => {
  const raw = JSON.stringify(body);
  const id = o.id ?? `msg_${rnd()}`;
  const at = String(o.at ?? Math.floor(Date.now() / 1000));
  const sig = createHmac("sha256", Buffer.from((o.secret ?? SECRET).slice(6), "base64")).update(`${id}.${at}.${raw}`).digest("base64");
  return POST(new Request("http://x/api/webhooks/email-replies", { method: "POST", body: raw, headers: { "svix-id": id, "svix-timestamp": at, "svix-signature": `v1,${sig}` } }));
};
/** Somebody answers: Resend keeps the email and tells us about it. */
async function arrives(to: string[], v: Record<string, unknown> = {}, o: { id?: string; emailId?: string } = {}) {
  const emailId = o.emailId ?? `in_${rnd()}`;
  re.box.set(emailId, { id: emailId, from: "Hana Lee <hana@x.test>", subject: "Re: Your website", text: "Sounds good\n\nOn Mon, Ollie wrote:\n> Hi", html: null, headers: {}, message_id: `<${emailId}@x.test>`, attachments: [], ...v });
  const r = await post({ type: "email.received", created_at: new Date().toISOString(), data: { email_id: emailId, to, cc: [], received_for: [], from: "x", subject: "x" } }, { id: o.id });
  return { status: r.status, ...((await r.json()) as { result?: string }) };
}
const code = (m: Mail) => m.replyTo!.find((a) => a.startsWith("reply-"))!;

async function switchOn() {
  await turnOnReplies("Anything@Abc123.resend.app ");
  await testReplies();
  expect((await arrives([last().to])).result).toBe("test");
}
async function setup() {
  const a = await createAgency(`Replies ${rnd()}`);
  await systemDb().update(organizations).set({ addressLine1: "1 Main St", city: "Charlottetown", email: "me@agency.test" }).where(eq(organizations.id, a.organizationId));
  const add = async (v: Record<string, unknown> = {}) => {
    const email = `hana${rnd()}@x.test`;
    const { id } = await addProspect.orThrow(a.actor, { company: "Harbour Roofing", contactName: "Hana Lee", email, ...v } as never);
    await setConsent.orThrow(a.actor, { id, basis: "express", note: "Said yes", at: "2026-12-01", dndEmail: false, dndSms: false });
    return { id, email };
  };
  const write = async (prospectId: string, subject = "Your website") => {
    expect((await messageProspect(a.actor, { prospectId, channel: "email", subject, body: "Hi" } as never)).status).toBe("sent");
    return last();
  };
  return { ...a, add, write };
}
const replies = (id: string) => systemDb().select().from(outboundReplies).where(eq(outboundReplies.prospectId, id)).orderBy(desc(outboundReplies.createdAt));
const row = async (id: string) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0];
const events = async (id: string) => (await systemDb().select().from(domainEvents).where(and(eq(domainEvents.entityId, id), eq(domainEvents.type, "outbound.replied")))).length;

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  re.sent.length = 0;
  re.hooks = [];
  re.refuse = "";
});
afterEach(async () => {
  await turnOffReplies();
  delete process.env.RESEND_API_KEY;
});

describe("switching email replies on", () => {
  it("only counts once a test email made it all the way round", async () => {
    const s = await setup();
    const p = await s.add();
    expect((await s.write(p.id)).replyTo).toEqual(["me@agency.test"]);
    await expect(turnOnReplies("nonsense")).rejects.toThrow(/resend\.app/);
    await turnOnReplies("anything@abc123.resend.app");
    expect(re.hooks).toMatchObject([{ endpoint: expect.stringMatching(/\/api\/webhooks\/email-replies$/) }]);
    expect((await s.write(p.id)).replyTo).toEqual(["me@agency.test"]);
    await testReplies();
    expect(last().to).toMatch(/^check-[a-z0-9]{16}@abc123\.resend\.app$/);
    expect((await arrives(["check-aaaaaaaaaaaaaaaa@abc123.resend.app"])).result).toBe("old_test");
    expect((await replySettings())!.checkedAt).toBeNull();
    expect((await arrives([last().to])).result).toBe("test");
    const m = await s.write(p.id);
    expect(m.replyTo).toEqual(["me@agency.test", expect.stringMatching(/^reply-[a-z0-9]{16}@abc123\.resend\.app$/)]);
  });

  it("keeps the secret encrypted, never leaves two connections behind, and cleans up", async () => {
    await switchOn();
    await turnOnReplies("other456.resend.app");
    expect(re.hooks).toHaveLength(1);
    expect((await replySettings())!).toMatchObject({ domain: "other456.resend.app", checkedAt: null });
    expect(JSON.stringify((await getPlatform("email_replies"))!.value)).not.toContain(SECRET);
    await turnOffReplies();
    // The one that's left only tells about emails that come back.
    expect(re.hooks).toHaveLength(1);
    expect(await (await post({ type: "email.received", data: {} })).json()).toEqual({ received: true });
    await switchOn();
    re.refuse = "This API key is restricted to only send emails";
    // The old connection is gone by then, so it may not keep saying "On".
    await expect(turnOnReplies("abc123.resend.app")).rejects.toThrow(/Full access/);
    expect(await replySettings()).toBeNull();
  });

  it("only listens to Resend", async () => {
    await switchOn();
    const body = { type: "email.received", data: { email_id: "in_1", to: [] } };
    expect((await post(body, { secret: `whsec_${Buffer.from("somebody else entirely 123456789").toString("base64")}` })).status).toBe(400);
    expect((await post(body, { at: Math.floor(Date.now() / 1000) - 3600 })).status).toBe(400);
    expect((await POST(new Request("http://x", { method: "POST", body: "{}" }))).status).toBe(400);
    expect((await POST(new Request("http://x", { method: "POST", body: "x".repeat(400_000) }))).status).toBe(413);
    expect(await (await post({ type: "email.sent", data: {} })).json()).toEqual({ received: true });
  });
});

describe("a reply from a prospect", () => {
  it("lands on their page, tells whoever wrote, and moves workflows on", async () => {
    await switchOn();
    const s = await setup();
    const p = await s.add();
    const m = await s.write(p.id);
    // Some mail apps change the case, and put names around it.
    const to = [`"You" <${code(m).toUpperCase()}>`, "me@agency.test"];
    expect((await arrives(to, { from: `Hana L <${p.email.toUpperCase()}>`, attachments: [{ filename: "roof.jpg", content_disposition: "attachment" }, { filename: "logo.png", content_disposition: "inline" }] })).result).toBe("received");
    const d = await prospectDetail(s.actor, p.id);
    expect(d.messages.items.at(-1)).toMatchObject({ channel: "email", out: false, subject: "Re: Your website", body: "Sounds good", who: `Hana Lee, ${p.email}`, files: ["roof.jpg"], automatic: false });
    expect(d.timeline.some((t) => t.title === "Hana Lee replied by email")).toBe(true);
    expect(await events(p.id)).toBe(1);
    const notes = await systemDb().select().from(notifications).where(eq(notifications.organizationId, s.organizationId));
    expect(notes).toMatchObject([{ userId: s.owner.id, type: "outbound.reply", title: "Hana Lee at Harbour Roofing answered your email", body: "Sounds good", link: `/outbound/prospects/${p.id}` }]);
  });

  it("is taken in once, and again after something went wrong", async () => {
    await switchOn();
    const s = await setup();
    const p = await s.add();
    const m = await s.write(p.id);
    const lost = await post({ type: "email.received", data: { email_id: "in_gone", to: [code(m)] } }, { id: `msg_retry_${p.id}` });
    expect(lost.status).toBe(500);
    expect(await replies(p.id)).toHaveLength(0);
    const emailId = `in_${p.id}`;
    expect((await arrives([code(m)], {}, { id: `msg_retry_${p.id}`, emailId })).result).toBe("received");
    expect((await arrives([code(m)], {}, { id: `msg_retry_${p.id}`, emailId })).result).toBe("duplicate");
    expect((await arrives([code(m)], {}, { emailId })).result).toBe("skipped");
    expect([(await replies(p.id)).length, await events(p.id)]).toEqual([1, 1]);
    expect(await systemDb().select().from(webhookEvents).where(eq(webhookEvents.eventId, `msg_retry_${p.id}`))).toMatchObject([{ payload: { emailId: "in_gone" }, organizationId: s.organizationId }]);
  });

  it("goes nowhere without a code Squall made, or once the business is closed", async () => {
    await switchOn();
    const s = await setup();
    const p = await s.add();
    const m = await s.write(p.id);
    expect((await arrives(["reply-aaaaaaaaaaaaaaaa@abc123.resend.app"])).result).toBe("unknown_code");
    expect((await arrives(["hello@abc123.resend.app"])).result).toBe("no_code");
    await systemDb().update(organizations).set({ billingStatus: "active" }).where(eq(organizations.id, s.organizationId));
    expect((await arrives([code(m)])).result).toBe("closed");
    expect(await replies(p.id)).toHaveLength(0);
    expect(codeIn(["a".repeat(1_000_000), `x <${code(m)}>`])).toEqual({ kind: "reply", code: code(m).slice(6, 22) });
  });

  it("shows an out of office note without calling it an answer", async () => {
    await switchOn();
    const s = await setup();
    const p = await s.add();
    const m = await s.write(p.id);
    expect((await arrives([code(m)], { subject: "Automatic reply: Your website", text: "Back in January. To unsubscribe, reply STOP" })).result).toBe("automatic");
    expect(await replies(p.id)).toMatchObject([{ automatic: true }]);
    expect([await events(p.id), (await systemDb().select().from(notifications).where(eq(notifications.organizationId, s.organizationId))).length]).toEqual([0, 0]);
  });

  it("takes a plain stop as a stop, for whoever got the email and whoever answered", async () => {
    await switchOn();
    const s = await setup();
    const p = await s.add();
    const moe = `moe${rnd()}@x.test`;
    await savePerson.orThrow(s.actor, { prospectId: p.id, name: "Moe Haddad", email: moe } as never);
    const m = await s.write(p.id);
    await messageProspect(s.actor, { prospectId: p.id, channel: "email", subject: "Later", body: "Hi", sendAt: new Date(Date.now() + 86400_000).toISOString() } as never);
    expect((await arrives([code(m)], { from: moe, text: "Please unsubscribe me from this list.\n\nMoe" })).result).toBe("stopped");
    expect((await row(p.id)).dndEmail).toBe(true);
    expect((await systemDb().select().from(outboundPeople).where(eq(outboundPeople.prospectId, p.id)))[0].dndEmail).toBe(true);
    expect((await systemDb().select().from(outboundMessages).where(and(eq(outboundMessages.prospectId, p.id), eq(outboundMessages.subject, "Later"))))[0].status).toBe("canceled");
    expect(await events(p.id)).toBe(0);
    await expect(messageProspect(s.actor, { prospectId: p.id, channel: "email", subject: "Hi", body: "Hi" } as never)).rejects.toThrow(/not to be emailed/);
  });

  it("keeps hostile content harmless", async () => {
    await switchOn();
    const s = await setup();
    const p = await s.add();
    const m = await s.write(p.id);
    expect(
      (await arrives([code(m)], {
        from: "evil@x.test", headers: { From: `"Evil\u0000\r\nBcc: x" <evil@x.test>`, from: `"Evil\u0000\r\nBcc: x" <evil@x.test>` }, subject: `Re: Your website\r\nBcc: all@x.test ${"x".repeat(5000)}`, text: null, message_id: "<a@b>\r\nBcc: all@x.test",
        html: `<p>Hi\u0000 {{phone}} <img src=x onerror=alert(1)>there</p><script>alert(1)</script>`, attachments: [{ filename: "a\u0000\r\nb.pdf", content_disposition: null }],
      })).result,
    ).toBe("received");
    const [r] = await replies(p.id);
    expect(r).toMatchObject({ fromEmail: "evil@x.test", fromName: "Evil Bcc: x", body: "Hi {{phone}} there", files: ["a b.pdf"], headerId: null });
    expect(r.subject).not.toMatch(/[\r\n]/);
    expect(r.subject!.length).toBeLessThanOrEqual(200);
    expect((await row(p.id)).consentNote).toBe("Said yes");
  });

  it("is answered in the same conversation, only with the person who wrote it", async () => {
    await switchOn();
    const s = await setup();
    const p = await s.add();
    const m = await s.write(p.id);
    await arrives([code(m)], { from: p.email, message_id: "<abc.1@x.test>" });
    expect((await s.write(p.id, "Re: Your website")).headers).toMatchObject({ "In-Reply-To": "<abc.1@x.test>", References: "<abc.1@x.test>", "List-Unsubscribe": expect.any(String) });
    expect((await s.write(p.id, "Something else")).headers).not.toHaveProperty("In-Reply-To");
    await arrives([code(m)], { from: "someone@else.test", message_id: "<abc.2@x.test>" });
    expect((await s.write(p.id, "Re: Your website")).headers).toMatchObject({ "In-Reply-To": "<abc.1@x.test>" });
  });

  it("shows our own answer from a mailbox as ours, and ignores somebody posing as us", async () => {
    await switchOn();
    const s = await setup();
    const p = await s.add();
    const m = await s.write(p.id);
    const pass = { authentication: { spf: "pass", dkim: "pass", dmarc: "pass" } };
    expect((await arrives([p.email, code(m)], { from: s.owner.email, text: "Stop", ...pass })).result).toBe("ours");
    expect((await arrives([code(m)], { from: "ME@agency.test", text: "See you then", ...pass })).result).toBe("ours");
    expect((await arrives([code(m)], { from: "hi@agency.test", authentication: { spf: "pass", dkim: "gray", dmarc: "gray" } })).result).toBe("not_ours");
    expect((await arrives([code(m)], { from: "me@agency.test" })).result).toBe("not_ours");
    expect((await prospectDetail(s.actor, p.id)).messages.items.slice(1)).toMatchObject([{ out: true, body: "Stop", who: expect.stringMatching(/from their own mailbox$/) }, { out: true, body: "See you then" }]);
    expect([await events(p.id), (await row(p.id)).dndEmail]).toEqual([0, false]);
    expect((await systemDb().select().from(notifications).where(eq(notifications.organizationId, s.organizationId))).length).toBe(0);
    // Trying it out on yourself works like with anybody else.
    const me = await s.add();
    await systemDb().update(outboundProspects).set({ email: s.owner.email }).where(eq(outboundProspects.id, me.id));
    expect((await arrives([code(await s.write(me.id))], { from: s.owner.email })).result).toBe("received");
  });

  it("doesn't trust a name, or an address its own mail service disowns", async () => {
    await switchOn();
    const s = await setup();
    const p = await s.add();
    await systemDb().update(outboundProspects).set({ consentBasis: null }).where(eq(outboundProspects.id, p.id));
    const [m] = await systemDb().insert(outboundMessages).values({ organizationId: s.organizationId, prospectId: p.id, channel: "email", body: "x", status: "sent", sentAt: new Date(), sentTo: p.email, replyCode: `t${p.id.replace(/[^a-z0-9]/g, "").slice(0, 15)}` }).returning();
    const to = [`reply-${m.replyCode}@abc123.resend.app`];
    // The display name holds Hana's address. The real one is behind it.
    await arrives(to, { from: `"${p.email}" <crook@evil.test>` });
    await arrives(to, { from: "crook@evil.test", headers: { from: `Hana Lee <crook@evil.test>` } });
    await arrives(to, { from: p.email, authentication: { spf: "fail", dkim: "gray", dmarc: "fail" }, message_id: "<forged@x.test>" });
    const who = (await prospectDetail(s.actor, p.id)).messages.items.map((x) => x.who);
    expect(who).toEqual([null, "crook@evil.test", "Hana Lee, crook@evil.test", `${p.email}, sender not confirmed`]);
    expect((await systemDb().select().from(notifications).where(eq(notifications.organizationId, s.organizationId))).map((n) => n.title)).toEqual(expect.arrayContaining([`Hana Lee (crook@evil.test) answered your email to Harbour Roofing`]));
    // None of them counts as Hana writing first, and nothing threads onto the forged one.
    expect((await row(p.id)).consentBasis).toBeNull();
    await systemDb().update(outboundProspects).set({ consentBasis: "express", consentAt: new Date() }).where(eq(outboundProspects.id, p.id));
    expect((await s.write(p.id, "Re: Your website")).headers).not.toHaveProperty("In-Reply-To");
  });

  it("follows the prospect through a merge, and stops at fifty", async () => {
    await switchOn();
    const s = await setup();
    const [a, b] = [await s.add(), await s.add()];
    const m = await s.write(b.id);
    await arrives([code(m)]);
    await mergeProspects.orThrow(s.actor, { keepId: a.id, dropId: b.id });
    expect((await arrives([code(m)])).result).toBe("received");
    expect(await replies(a.id)).toHaveLength(2);
    const [{ messageId }] = await replies(a.id);
    await systemDb().insert(outboundReplies).values(Array.from({ length: 48 }, () => ({ organizationId: s.organizationId, prospectId: a.id, messageId, body: "x" })));
    expect((await arrives([code(m)])).result).toBe("skipped");
  });

  it("counts in the results of a bulk email, and a typed in one shows too", async () => {
    await switchOn();
    const s = await setup();
    const [a, b] = [await s.add(), await s.add()];
    const r = await sendBulk.orThrow(s.actor, { target: { ids: [a.id, b.id] }, name: "Spring", channel: "email", subject: "Your website", body: "Hi" } as never);
    await processDueMessages();
    const mine = sent().find((m) => m.to === a.email)!;
    await arrives([code(mine)], { from: a.email });
    await arrives([code(mine)], { from: a.email });
    await arrives([code(sent().find((m) => m.to === b.email)!)], { subject: "Out of office" });
    expect((await listBulk(s.actor)).find((x) => x.id === r.id)).toMatchObject({ sent: 2, answered: 1 });
    expect((await bulkPeople(s.actor, r.id)).filter((x) => x.answered).map((x) => x.prospectId)).toEqual([a.id]);
    const report = await outboundReport(s.actor, 30, null);
    expect(report).toMatchObject({ replies: 2, messages: [{ source: "bulk", sent: 2, answered: 1 }] });
    expect(report.steps[2]).toBe(1);
    await logReply.orThrow(s.actor, { prospectId: b.id, body: "Called me back about it" });
    expect((await prospectDetail(s.actor, b.id)).messages.items.at(-1)).toMatchObject({ out: false, body: "Called me back about it", who: expect.stringMatching(/^typed in by /) });
  });

  it("belongs to one business only", async () => {
    await switchOn();
    const [s, other] = [await setup(), await setup()];
    const [p, q] = [await s.add(), await other.add({ contactName: "Same Person" })];
    const m = await s.write(p.id);
    // The same person at two businesses: their stop to one says nothing about the other.
    await systemDb().update(outboundProspects).set({ email: p.email }).where(eq(outboundProspects.id, q.id));
    await arrives([code(m)], { from: p.email, text: "Stop" });
    expect([(await row(p.id)).dndEmail, (await row(q.id)).dndEmail]).toEqual([true, false]);
    expect((await prospectDetail(other.actor, q.id)).messages.items).toHaveLength(0);
  });
});
