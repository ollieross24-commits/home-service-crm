import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { mailDomains, organizations, outboundActivity, outboundMessages, outboundProspects } from "@/server/db/schema";
import { addProspect, fixEmails, listProspects, messageProspect, previewBulk, prospectDetail, setConsent } from "@/server/domain/outbound";
import { checkProspectDomains } from "@/server/domain/outbound/email-check";
import { retryProspectEmail } from "@/server/domain/email-problems";
import { sendEmail } from "@/server/integrations/email";
import { checkMailDomains } from "@/server/integrations/email/domains";
import { createAgency } from "../support/agency";
import { addMember } from "../support/factories";

type Answer = string[] | "ENOTFOUND" | "ENODATA" | "ESERVFAIL";
const net = vi.hoisted(() => ({ mx: {} as Record<string, unknown>, a: {} as Record<string, unknown>, asked: [] as string[] }));
vi.mock("node:dns/promises", () => {
  const say = (a: unknown) => (Array.isArray(a) ? Promise.resolve(a) : Promise.reject(Object.assign(new Error("dns"), { code: a ?? "ENOTFOUND" })));
  return {
    resolveMx: (d: string) => (net.asked.push(d), Array.isArray(net.mx[d]) ? Promise.resolve((net.mx[d] as string[]).map((exchange) => ({ exchange, priority: 10 }))) : say(net.mx[d])),
    resolve4: (d: string) => say(net.a[d] ?? "ENODATA"),
    resolve6: () => say("ENODATA"),
  };
});
const sent = vi.hoisted(() => [] as { to: string }[]);
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: { to: string }) => (sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; suppressions = { get: async () => ({ data: null, error: {} }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

const mx = (v: Record<string, Answer>) => void (net.mx = { "gmail.com": ["mx.google.com"], ...v });
const known = async () => Object.fromEntries((await systemDb().select().from(mailDomains)).map((d) => [d.domain, d.ok]));
async function setup() {
  const a = await createAgency("Checking");
  await systemDb().update(organizations).set({ addressLine1: "1 Main St", city: "Charlottetown", email: "me@agency.test" }).where(eq(organizations.id, a.organizationId));
  const add = async (email: string, company = "Harbour Roofing") => {
    const { id } = await addProspect.orThrow(a.actor, { company, contactName: "Hana Lee", email } as never);
    await setConsent.orThrow(a.actor, { id, basis: "express", note: "Said yes", at: "2026-12-01", dndEmail: false, dndSms: false });
    return id;
  };
  return { ...a, add };
}
const email = async (id: string) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0].email;

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  sent.length = 0;
  net.asked = [];
  net.a = {};
  mx({});
});

describe("looking up where email goes", () => {
  it("is only sure when the internet is", async () => {
    mx({ "good.ca": ["mail.good.ca"], "never.ca": [""], "website.ca": "ENODATA", "empty.ca": "ENODATA", "gone.ca": "ENOTFOUND", "broken.ca": "ESERVFAIL" });
    net.a = { "website.ca": ["1.2.3.4"] };
    await checkMailDomains(["a@good.ca", "B@GOOD.ca", "a@never.ca", "a@website.ca", "a@empty.ca", "a@gone.ca", "a@broken.ca", "a@x.test", null, "nonsense"]);
    expect(await known()).toEqual({ "good.ca": true, "never.ca": false, "website.ca": true, "empty.ca": false, "gone.ca": false });
    expect(net.asked.filter((d) => d === "good.ca")).toHaveLength(1);
    expect(net.asked).not.toContain("x.test");
  });

  it("doesn't blame an address when our own connection is broken", async () => {
    net.mx = { "gmail.com": "ENOTFOUND", "fine.ca": "ENOTFOUND" };
    await checkMailDomains(["a@fine.ca"]);
    expect(await known()).toEqual({});
  });

  it("remembers, and asks again about a bad one the next day", async () => {
    mx({ "good.ca": ["m"], "gone.ca": "ENOTFOUND" });
    await checkMailDomains(["a@good.ca", "a@gone.ca"]);
    net.asked = [];
    await checkMailDomains(["a@good.ca", "a@gone.ca"]);
    expect(net.asked).toEqual([]);
    // One email on its own looks again sooner than a long list does.
    await systemDb().update(mailDomains).set({ checkedAt: new Date(Date.now() - 3600_000) });
    await checkMailDomains(["a@good.ca", "a@gone.ca"]);
    expect(net.asked).toEqual([]);
    await checkMailDomains(["a@gone.ca"]);
    expect(net.asked).toEqual(["gone.ca", "gmail.com"]);
    net.asked = [];
    await systemDb().update(mailDomains).set({ checkedAt: new Date(Date.now() - 2 * 86_400_000) });
    mx({ "gone.ca": ["back"] });
    await checkMailDomains(["a@good.ca", "a@gone.ca"]);
    expect(net.asked).toEqual(["gone.ca"]);
    expect((await known())["gone.ca"]).toBe(true);
  });
});

describe("before a bulk send", () => {
  it("leaves out addresses that go nowhere, and offers to fix slips", async () => {
    const s = await setup();
    mx({ "harbour.ca": ["m"], "gmial.com": ["parked"], "nowhere-roofing.ca": "ENOTFOUND", "hotmial.com": "ENOTFOUND", "hotmail.com": ["m"] });
    const [good, slip, dead, both] = [await s.add("a@harbour.ca"), await s.add("hana@gmial.com", "Tidewater"), await s.add("b@nowhere-roofing.ca"), await s.add("tom@hotmial.com", "Red Soil")];
    const target = { ids: [good, slip, dead, both] } as never;
    const p = await previewBulk(s.actor, target, "email");
    expect(p).toMatchObject({ ok: 2, skipped: [{ reason: "Their address can't get email", n: 2 }] });
    expect(p.odd).toEqual([
      { id: slip, company: "Tidewater", email: "hana@gmial.com", meant: "hana@gmail.com" },
      { id: both, company: "Red Soil", email: "tom@hotmial.com", meant: "tom@hotmail.com" },
    ]);
    expect((await prospectDetail(s.actor, dead)).emailProblem).toMatchObject({ kind: "nowhere", reason: "Nothing at nowhere-roofing.ca takes email." });
    expect((await listProspects(s.actor, { rules: [{ field: "emailFails", op: "yes", value: "" }] } as never)).rows.map((r) => r.id).sort()).toEqual([dead, both].sort());

    // Only what looks wrong is changed, whatever ids come in.
    expect(await fixEmails.orThrow(s.actor, { ids: [good, slip, both] })).toEqual({ fixed: 2 });
    expect([await email(good), await email(slip), await email(both)]).toEqual(["a@harbour.ca", "hana@gmail.com", "tom@hotmail.com"]);
    expect((await systemDb().select().from(outboundActivity).where(eq(outboundActivity.prospectId, slip))).map((x) => [x.title, x.detail])).toContainEqual(["Email changed to hana@gmail.com", "It was hana@gmial.com"]);
    expect(await previewBulk(s.actor, target, "email")).toMatchObject({ ok: 3, odd: [] });
    expect((await previewBulk(s.actor, target, "sms")).odd).toEqual([]);
  });

  it("only lets people fix prospects of their own business", async () => {
    const [s, other] = [await setup(), await setup()];
    const slip = await s.add("hana@gmial.com");
    await fixEmails.orThrow(other.actor, { ids: [slip] }).catch(() => null);
    const { actor: tech } = await addMember(s.actor, "technician", "Tess");
    await expect(fixEmails.orThrow(tech, { ids: [slip] })).rejects.toThrow();
    expect(await email(slip)).toBe("hana@gmial.com");
  });
});

describe("one email", () => {
  it("doesn't go to an address that goes nowhere, until a new look finds it", async () => {
    const s = await setup();
    mx({ "soon.ca": "ENOTFOUND" });
    const id = await s.add("hana@soon.ca");
    // Nobody looked yet, so it's found out while sending.
    expect(await messageProspect(s.actor, { prospectId: id, channel: "email", subject: "Hi", body: "Hi" } as never)).toMatchObject({ status: "skipped", error: "Their address can't get email" });
    await expect(messageProspect(s.actor, { prospectId: id, channel: "email", subject: "Hi", body: "Hi" } as never)).rejects.toThrow(/can't get email, so this can't go out/);
    expect(await systemDb().select().from(outboundMessages).where(eq(outboundMessages.prospectId, id))).toHaveLength(1);
    expect(await sendEmail({ organizationId: s.organizationId, to: "hana@soon.ca", subject: "Invoice", category: "invoice", html: "x" })).toMatchObject({ status: "failed" });
    // Signing in never depends on it.
    expect((await sendEmail({ organizationId: null, to: "hana@soon.ca", subject: "Sign in", category: "auth.link", html: "x" })).status).toBe("sent");
    await expect(retryProspectEmail(s.actor, id)).rejects.toThrow(/soon.ca still can't get email/);
    mx({ "soon.ca": ["m"] });
    await retryProspectEmail(s.actor, id);
    expect((await messageProspect(s.actor, { prospectId: id, channel: "email", subject: "Hi", body: "Hi" } as never)).status).toBe("sent");
  });

  it("the timer looks at new prospects of a live agency only", async () => {
    const [s, closed] = [await setup(), await setup()];
    mx({ "one.ca": ["m"], "two.ca": ["m"] });
    await s.add("a@one.ca");
    await closed.add("a@two.ca");
    await systemDb().update(organizations).set({ billingStatus: "active" }).where(eq(organizations.id, closed.organizationId));
    expect(await checkProspectDomains()).toBe(2 - 1);
    expect(await known()).toEqual({ "one.ca": true });
    expect(await checkProspectDomains()).toBe(0);
  });
});
