import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { GET } from "@/app/api/page-image/[id]/route";
import { systemDb } from "@/server/db/client";
import { organizations, outboundMessages, outboundProspects } from "@/server/db/schema";
import { addEmailCopy, addPageImage, addProspect, deletePictures, listPictures, messageProspect, previewEmail, processDueMessages, saveScript, sendBulk, sendTestEmail, setConsent } from "@/server/domain/outbound";
import { emailPictureText } from "@/lib/email-pictures";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; html: string; text?: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  mail.sent.length = 0;
});
afterEach(() => {
  delete process.env.RESEND_API_KEY;
});

const rnd = () => Math.random().toString(36).slice(2, 10);
const png = () => `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAA${Buffer.from(rnd() + rnd()).toString("base64")}`;
const jpeg = () => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from("JFIF"), Buffer.from(rnd())]).toString("base64")}`;

async function setup() {
  const a = await createAgency(`Agency ${rnd()}`);
  await systemDb().update(organizations).set({ addressLine1: "1 Main St", city: "Charlottetown" }).where(eq(organizations.id, a.organizationId));
  const prospect = async (v: Record<string, unknown> = {}) => {
    const { id } = await addProspect.orThrow(a.actor, { company: "Island HVAC", email: `p${rnd()}@x.test`, contactName: "Dana Smith", ...v } as never);
    await setConsent.orThrow(a.actor, { id, basis: "express", note: "Said yes on a call", at: "2026-12-01", dndEmail: false, dndSms: false });
    return id;
  };
  const picture = async (ready = true) => {
    const { id } = await addPageImage.orThrow(a.actor, { dataUrl: png() });
    if (ready) await addEmailCopy.orThrow(a.actor, { id, dataUrl: jpeg(), width: 1200, height: 800 });
    return id;
  };
  return { ...a, prospect, picture };
}
const email = (body: string, sendAt: string | null = null) => ({ channel: "email" as const, subject: "Hello", body, sendAt });
const later = () => new Date(Date.now() + 86400_000).toISOString();

describe("pictures in emails to prospects", () => {
  it("go out as a JPEG on a full address, with a counted link, and stay words on record", async () => {
    const s = await setup();
    const pic = await s.picture();
    const r = await messageProspect(s.actor, { prospectId: await s.prospect(), ...email(`Hi {{first_name}}\n\n${emailPictureText(pic, "Your new site", "https://a.test/offer")}\n\nThanks`) });
    expect(r.status).toBe("sent");
    const { html, text } = mail.sent[0];
    const src = /<img src="(https?:\/\/[^"]+\/api\/page-image\/[^"]+\?mail=1)" alt="Your new site" width="600"/.exec(html)![1];
    expect(html).toMatch(/<a href="[^"]+\/go\/m\/[^"]+\/0"><img /);
    expect(text).toContain("[Picture: Your new site] https://a.test/offer");
    const res = await GET(new Request(src), { params: Promise.resolve({ id: pic }) });
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    const [m] = await systemDb().select().from(outboundMessages).where(eq(outboundMessages.id, r.id));
    expect(m.pictures).toEqual([pic]);
    expect(m.body).not.toContain("picture:");
  });

  it("the copy is only ever made once, from a real JPEG, by its own business", async () => {
    const [s, o] = [await setup(), await setup()];
    const pic = await s.picture(false);
    const at = () => GET(new Request("https://s.test/x?mail=1"), { params: Promise.resolve({ id: pic }) });
    expect((await at()).status).toBe(404);
    await expect(addEmailCopy.orThrow(s.actor, { id: pic, dataUrl: png(), width: 10, height: 10 })).rejects.toThrow(/ready for email/);
    await expect(addEmailCopy.orThrow(o.actor, { id: pic, dataUrl: jpeg(), width: 10, height: 10 })).rejects.toThrow(/Picture/);
    const plain = await createOrgWithOwner();
    await expect(addEmailCopy.orThrow(plain.actor, { id: pic, dataUrl: jpeg(), width: 10, height: 10 })).rejects.toThrow();
    await addEmailCopy.orThrow(s.actor, { id: pic, dataUrl: jpeg(), width: 10, height: 10 });
    const first = await (await at()).text();
    await addEmailCopy.orThrow(s.actor, { id: pic, dataUrl: jpeg(), width: 20, height: 20 });
    expect(await (await at()).text()).toBe(first);
  });

  it("refuses one that isn't ready, belongs to somebody else, or is in a text", async () => {
    const [s, o] = [await setup(), await setup()];
    const p = await s.prospect({ phone: "9025550147" });
    const send = (body: string) => messageProspect(s.actor, { prospectId: p, ...email(body, later()) });
    await expect(send(emailPictureText(await s.picture(false), "Van", null))).rejects.toThrow(/Add a picture/);
    await expect(send(emailPictureText(await o.picture(), "Van", null))).rejects.toThrow(/Picture/);
    await expect(send(emailPictureText(await s.picture(), "Van", "nowhere"))).rejects.toThrow(/picture “Van” needs a full web address/);
    await expect(messageProspect(s.actor, { prospectId: p, channel: "sms", body: emailPictureText(await s.picture(), "Van", null), sendAt: later() })).rejects.toThrow(/only go in an email/);
    const many = await Promise.all(Array.from({ length: 11 }, () => s.picture()));
    await expect(send(many.map((id) => emailPictureText(id, "x", null)).join("\n"))).rejects.toThrow(/10 pictures/);
  });

  it("a prospect can't put one in through their own details", async () => {
    const s = await setup();
    const pic = await s.picture();
    const p = await s.prospect();
    await systemDb().update(outboundProspects).set({ company: `![x](picture:${pic})` }).where(eq(outboundProspects.id, p));
    expect((await messageProspect(s.actor, { prospectId: p, ...email("Hi {{company}}") })).status).toBe("sent");
    expect(mail.sent[0].html).not.toContain("page-image");
  });

  it("can't be deleted while an email needs it, and says when sent ones show it", async () => {
    const s = await setup();
    const [saved, waiting, sent, free] = [await s.picture(), await s.picture(), await s.picture(), await s.picture()];
    const p = await s.prospect();
    await saveScript.orThrow(s.actor, { kind: "email", title: "Intro", body: emailPictureText(saved, "", null) });
    await sendBulk.orThrow(s.actor, { target: { ids: [p] }, name: "News", ...email(emailPictureText(waiting, "", null), later()) });
    await messageProspect(s.actor, { prospectId: p, ...email(emailPictureText(sent, "", null)) });
    const at = new Map((await listPictures(s.actor)).map((x) => [x.id, x]));
    expect([saved, waiting, sent, free].map((id) => [at.get(id)!.uses.map((u) => u.name), at.get(id)!.sent])).toEqual([[["Intro"], 0], [["Emails waiting to go out"], 0], [[], 1], [[], 0]]);
    await expect(deletePictures.orThrow(s.actor, { ids: [saved] })).rejects.toThrow(/Still used on: Intro/);
    // Somebody who only sees their own prospects doesn't see that email, and still can't break it.
    const rep = await addMember(s.actor, "sales", "Rae Rep");
    await expect(deletePictures.orThrow({ ...rep.actor, ownProspectsOnly: true }, { ids: [waiting] })).rejects.toThrow(/waiting to go out/);
    // Together, the ones in sent emails stay. On its own, one can go.
    expect(await deletePictures.orThrow(s.actor, { ids: [sent, free] })).toEqual({ deleted: 1 });
    expect(await deletePictures.orThrow(s.actor, { ids: [sent] })).toEqual({ deleted: 1 });
  });

  it("doesn't go out with a hole where a picture was", async () => {
    const s = await setup();
    const pic = await s.picture();
    const { id } = await messageProspect(s.actor, { prospectId: await s.prospect(), ...email(emailPictureText(pic, "", null), later()) });
    await systemDb().update(outboundMessages).set({ body: emailPictureText(crypto.randomUUID(), "", null), sendAt: new Date() }).where(eq(outboundMessages.id, id));
    await processDueMessages();
    const [m] = await systemDb().select().from(outboundMessages).where(eq(outboundMessages.id, id));
    expect([m.status, m.error]).toEqual(["failed", "A picture in it was deleted, so it didn't go out"]);
    expect(mail.sent).toHaveLength(0);
  });

  it("shows in the preview and the test, narrower inside the card", async () => {
    const s = await setup();
    const body = emailPictureText(await s.picture(), "Van", null);
    expect((await previewEmail(s.actor, { subject: "Hi", body, auto: false })).html).toContain('width="600"');
    expect((await previewEmail(s.actor, { subject: "Hi", body, auto: true, look: "logo" })).html).toContain('width="540"');
    await sendTestEmail(s.actor, { subject: "Hi", body, auto: false });
    expect(mail.sent[0].html).toContain("?mail=1");
  });
});
