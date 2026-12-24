import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { files, organizations, outboundLinks, outboundMessages, outboundProspects } from "@/server/db/schema";
import { addProspect, cancelMessage, clearLooseFiles, deleteLink, deleteProspect, deleteProspectFile, followTriggerLink, listLinks, mergeProspects, messageProspect, processDueMessages, prospectDetail, readSharedFile, saveLink, setConsent } from "@/server/domain/outbound";
import { deleteFile, readFileForActor, uploadFile } from "@/server/domain/files";
import { storage } from "@/server/integrations/storage";
import { MAX_ATTACHED_BYTES } from "@/lib/shared-files";
import { createAgency } from "../support/agency";

type Mail = { to: string; subject: string; attachments?: { filename: string; content: Buffer; contentType: string }[] };
const mail = vi.hoisted(() => ({ sent: [] as Mail[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: Mail) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  mail.sent.length = 0;
});
afterEach(() => void delete process.env.RESEND_API_KEY);

const rnd = () => String(Math.floor(2000000 + Math.random() * 7999999));
const pdf = (size = 200) => { const b = new Uint8Array(size); b.set(new TextEncoder().encode("%PDF-1.4")); return b; };
const heic = () => new TextEncoder().encode("\0\0\0\x18ftypheic0000");

async function setup() {
  const a = await createAgency(`Files ${rnd()}`);
  await systemDb().update(organizations).set({ addressLine1: "1 Main St", city: "Charlottetown" }).where(eq(organizations.id, a.organizationId));
  const add = async (company = "Island HVAC") => {
    const { id } = await addProspect.orThrow(a.actor, { company, email: `p${rnd()}@x.test`, phone: `902${rnd()}`, contactName: "Dana Smith" } as never);
    await setConsent.orThrow(a.actor, { id, basis: "express", note: "Said yes", at: "2026-12-01", dndEmail: false, dndSms: false });
    return id;
  };
  const put = (entityId: string, name = "quote.pdf", bytes = pdf()) => uploadFile(a.actor, { name, bytes, kind: "document", entityType: "prospect", entityId });
  const share = (name = "prices.pdf", bytes: Uint8Array = pdf()) => uploadFile(a.actor, { name, bytes, kind: "document", entityType: "outbound_link", entityId: null });
  return { ...a, add, put, share };
}
const fileRow = async (id: string) => (await systemDb().select().from(files).where(eq(files.id, id)))[0];
const msg = async (id: string) => (await systemDb().select().from(outboundMessages).where(eq(outboundMessages.id, id)))[0];

describe("files on a prospect", () => {
  it("go along with an email, and stay on the record", async () => {
    const s = await setup();
    const p = await s.add();
    const f = await s.put(p);
    const r = await messageProspect(s.actor, { prospectId: p, channel: "email", subject: "Your quote", body: "Here it is.", fileIds: [f.id, f.id] });
    expect(r.status).toBe("sent");
    expect(mail.sent[0].attachments).toMatchObject([{ filename: "quote.pdf" }]);
    expect(Buffer.from(mail.sent[0].attachments![0].content).subarray(0, 5).toString()).toBe("%PDF-");
    const d = await prospectDetail(s.actor, p);
    expect(d.files.map((x) => x.name)).toEqual(["quote.pdf"]);
    expect(d.messages.items[0].files).toEqual(["quote.pdf"]);
  });

  it("never go to somebody else, with a text, or over the limit", async () => {
    const s = await setup();
    const [p, q] = [await s.add(), await s.add("Other Ltd")];
    const f = await s.put(p);
    const email = { channel: "email" as const, subject: "Hi", body: "Hello" };
    await expect(messageProspect(s.actor, { prospectId: q, ...email, fileIds: [f.id] })).rejects.toThrow(/isn't there any more/);
    await expect(messageProspect(s.actor, { prospectId: p, channel: "sms", body: "Hello", fileIds: [f.id] })).rejects.toThrow(/only go with an email/);
    const link = await s.share();
    await expect(messageProspect(s.actor, { prospectId: p, ...email, fileIds: [link.id] })).rejects.toThrow(/isn't there any more/);
    const big = await s.put(p, "big.pdf", pdf(MAX_ATTACHED_BYTES));
    await expect(messageProspect(s.actor, { prospectId: p, ...email, fileIds: [f.id, big.id] })).rejects.toThrow(/together/);
    expect(mail.sent).toHaveLength(0);
  });

  it("can't be deleted while an email with it is waiting, and nothing goes out without its file", async () => {
    const s = await setup();
    const p = await s.add();
    const f = await s.put(p);
    const later = { prospectId: p, channel: "email" as const, subject: "Hi", body: "Hello", sendAt: new Date(Date.now() + 3600_000).toISOString(), fileIds: [f.id] };
    const a = await messageProspect(s.actor, later);
    await expect(deleteProspectFile(s.actor, f.id)).rejects.toThrow(/waiting to go out/);
    await cancelMessage.orThrow(s.actor, { id: a.id });
    const b = await messageProspect(s.actor, later);
    // Lost by the storage service, say.
    await storage().remove((await fileRow(f.id)).storageKey);
    await processDueMessages(new Date(Date.now() + 2 * 3600_000));
    expect(await msg(b.id)).toMatchObject({ status: "failed", error: expect.stringMatching(/file/) });
    expect(mail.sent).toHaveLength(0);
    await deleteProspectFile(s.actor, f.id);
    expect(await fileRow(f.id)).toBeUndefined();
  });

  it("move when two prospects are merged, and go when the prospect is deleted", async () => {
    const s = await setup();
    const [p, q] = [await s.add(), await s.add("Other Ltd")];
    const f = await s.put(q);
    await mergeProspects.orThrow(s.actor, { keepId: p, dropId: q });
    await clearLooseFiles(s.organizationId);
    expect((await prospectDetail(s.actor, p)).files.map((x) => x.id)).toEqual([f.id]);
    const { storageKey } = await fileRow(f.id);
    await deleteProspect.orThrow(s.actor, { id: p });
    await clearLooseFiles(s.organizationId);
    expect(await fileRow(f.id)).toBeUndefined();
    expect(await storage().get(storageKey)).toBeNull();
  });

  it("stay inside the business and its outbound side", async () => {
    const [s, other] = [await setup(), await setup()];
    const p = await s.add();
    const f = await s.put(p);
    const add = (actor: typeof s.actor, entityId: string) => uploadFile(actor, { name: "x.pdf", bytes: pdf(), kind: "document", entityType: "prospect", entityId });
    await expect(add(other.actor, p)).rejects.toThrow(/Prospect/);
    await expect(add({ ...s.actor, permissions: ["leads.view"] } as never, p)).rejects.toThrow();
    await expect(deleteProspectFile(other.actor, f.id)).rejects.toThrow(/File/);
    await expect(deleteProspectFile({ ...s.actor, permissions: ["leads.view"] } as never, f.id)).rejects.toThrow();
    // The door for job photos doesn't open these.
    await expect(deleteFile.orThrow(s.actor, { id: f.id })).rejects.toThrow(/File/);
    expect(await readFileForActor(other.actor, f.id)).toBeNull();
    expect(await readFileForActor({ ...s.actor, userId: other.actor.userId, permissions: ["customers.view"] } as never, f.id)).toBeNull();
    expect((await readFileForActor(s.actor, f.id))?.meta.filename).toBe("quote.pdf");
    await systemDb().update(organizations).set({ billingStatus: "trialing" }).where(eq(organizations.id, s.organizationId));
    await expect(add(s.actor, p)).rejects.toThrow();
  });
});

describe("a trigger link that opens a file", () => {
  it("counts the tap, tags them and shows the file until the link is deleted", async () => {
    const s = await setup();
    const p = await s.add();
    const f = await s.share();
    const token = async (code: string, m: string | null) => (await followTriggerLink(code, m, true))!.split("/file/")[1];
    const { id } = await saveLink.orThrow(s.actor, { name: "Price list", url: "", fileId: f.id, tag: "warm" });
    const [l] = await listLinks(s.actor);
    expect(l).toMatchObject({ url: "", fileName: "prices.pdf", key: "price_list" });
    const m = await messageProspect(s.actor, { prospectId: p, channel: "email", subject: "Prices", body: "Have a look: {{link.price_list}}" });
    const t = await token(l.code, m.id);
    expect(await readSharedFile(t)).toMatchObject({ name: "prices.pdf", type: "application/pdf" });
    expect((await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, p)))[0].tags).toContain("warm");
    expect(await readSharedFile(`${t.slice(0, -1)}${t.endsWith("A") ? "B" : "A"}`)).toBeNull();
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, s.organizationId));
    expect(await readSharedFile(t)).toBeNull();
    await systemDb().update(organizations).set({ suspendedAt: null }).where(eq(organizations.id, s.organizationId));
    await deleteLink.orThrow(s.actor, { id });
    expect(await readSharedFile(t)).toBeNull();
  });

  it("only takes its own business's shared files, and types everybody can open", async () => {
    const [s, other] = [await setup(), await setup()];
    const theirs = await other.share();
    const private_ = await s.put(await s.add());
    for (const fileId of [theirs.id, private_.id]) await expect(saveLink.orThrow(s.actor, { name: "X", url: "", fileId })).rejects.toThrow(/isn't there/);
    await expect(saveLink.orThrow(s.actor, { name: "X", url: "" })).rejects.toThrow(/web address or choose a file/);
    await expect(s.share("a.heic", heic())).rejects.toThrow(/PDF/);
  });

  it("can switch between a file and an address, and clears what nothing uses", async () => {
    const s = await setup();
    const f = await s.share();
    const { id } = await saveLink.orThrow(s.actor, { name: "Prices", url: "", fileId: f.id });
    await systemDb().update(files).set({ createdAt: new Date(Date.now() - 3 * 86400_000) }).where(eq(files.id, f.id));
    await clearLooseFiles(s.organizationId);
    expect(await fileRow(f.id)).toBeDefined();
    await saveLink.orThrow(s.actor, { id, name: "Prices", url: "example.com/prices" });
    const [l] = await systemDb().select().from(outboundLinks).where(eq(outboundLinks.id, id));
    expect(l).toMatchObject({ url: "https://example.com/prices", fileId: null });
    await clearLooseFiles(s.organizationId);
    expect(await fileRow(f.id)).toBeUndefined();
  });
});
