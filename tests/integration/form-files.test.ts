import { describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { files, outboundActivity, outboundProspects, outboundSubmissions } from "@/server/db/schema";
import { addProspect, deletePage, deleteProspectFile, mergeProspects, pageDetail, prospectDetail, savePage, saveField, setPageLive, submitPage } from "@/server/domain/outbound";
import { clearFormFiles, FORM_FILE } from "@/server/domain/outbound/form-files";
import { FROM_FORM } from "@/server/domain/outbound/files";
import { takeFormFile } from "@/server/domain/outbound/pages";
import { clientPage, type ClientPage } from "@/server/domain/outbound/portal";
import { portalUrl } from "@/server/domain/outbound/portal-links";
import { deleteFile, readFileForActor, uploadFile } from "@/server/domain/files";
import { storage } from "@/server/integrations/storage";
import { signId } from "@/server/security/signed";
import { DEFAULT_STYLE, newField, startForm, type PageField } from "@/lib/landing-pages";
import { POST } from "@/app/api/form-file/[slug]/route";
import { createAgency } from "../support/agency";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const rnd = () => Math.random().toString(36).slice(2, 9);
const bytes = (head: number[] | string, size = 200) => { const b = new Uint8Array(size); b.set(typeof head === "string" ? new TextEncoder().encode(head) : head); return b; };
const pdf = (size?: number) => bytes("%PDF-1.4", size);
const png = () => bytes([0x89, 0x50, 0x4e, 0x47]);
const photos = (o: Partial<PageField> = {}): PageField => ({ ...newField("file", "pics1"), label: "Photos of your shop", ...o });

async function setup() {
  const a = await createAgency(`Form files ${rnd()}`);
  const make = async (extra: PageField[] = [photos()], live = true) => {
    const p = await savePage.orThrow(a.actor, { kind: "form", name: "Brief", blocks: [], form: startForm("Acme", { fields: [newField("name", "name1"), newField("email", "mail1"), ...extra] }), style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "", listId: "", ownerId: "" });
    if (live) await setPageLive.orThrow(a.actor, { id: p.id, live: true });
    return p;
  };
  const send = (slug: string, answers: Record<string, string | string[]>, mail = `al.${rnd()}@x.test`) => submitPage(slug, { answers: { name1: "Al", mail1: mail, ...answers } });
  const loose = () => systemDb().select().from(files).where(and(eq(files.organizationId, a.organizationId), eq(files.entityType, FORM_FILE)));
  const kept = () => systemDb().select().from(files).where(and(eq(files.organizationId, a.organizationId), eq(files.entityType, "prospect")));
  return { ...a, make, send, loose, kept };
}
const fieldErrors = (e: unknown) => (e as { fieldErrors?: Record<string, string[]> }).fieldErrors;

describe("files sent in with a form", () => {
  it("wait for the form, then belong to the prospect and to nobody outside the team", async () => {
    const s = await setup();
    const p = await s.make();
    const a = await takeFormFile(p.slug, { name: "Shop front.png", bytes: png() });
    const b = await takeFormFile(p.slug, { name: "../../Menu.exe", bytes: pdf() });
    const waiting = await s.loose();
    expect(waiting).toHaveLength(2);
    // Until the form is sent, nobody opens them.
    expect(await readFileForActor(s.actor, waiting[0].id)).toBeNull();
    await expect(deleteFile.orThrow(s.actor, { id: waiting[0].id })).rejects.toThrow("not found");
    await expect(uploadFile(s.actor, { name: "a.png", bytes: png(), kind: "document", entityType: FORM_FILE, entityId: p.id })).rejects.toThrow("can't be added here");
    await s.send(p.slug, { pics1: [a, b] });
    expect(await s.loose()).toHaveLength(0);
    const rows = await s.kept();
    expect(rows.map((f) => f.filename).sort()).toEqual(["Shop front.png", "_.._Menu.exe.pdf"].sort());
    expect(rows[0]).toMatchObject({ kind: FROM_FORM, caption: "Photos of your shop", sharedAt: null, uploadedBy: null });
    const { people } = await pageDetail(s.actor, p.id);
    expect(people[0].answers.at(-1)).toMatchObject({ label: "Photos of your shop", files: [{ name: "Shop front.png", gone: false }, { gone: false }] });
    expect((await readFileForActor(s.actor, rows[0].id))?.body).toHaveLength(200);
    expect(await readFileForActor((await createAgency(`Other ${rnd()}`)).actor, rows[0].id)).toBeNull();
    const [did] = await systemDb().select().from(outboundActivity).where(and(eq(outboundActivity.prospectId, rows[0].entityId!), eq(outboundActivity.kind, "form")));
    expect(did.detail).toContain("Photos of your shop: Shop front.png, ");
    // A deleted one is still named in the answer, without a link that goes nowhere.
    await deleteProspectFile(s.actor, rows.find((f) => f.filename === "Shop front.png")!.id);
    expect((await pageDetail(s.actor, p.id)).people[0].answers.at(-1)!.files!.map((f) => f.gone)).toEqual([true, false]);
  });

  it("work once, and only on the page they were sent to", async () => {
    const s = await setup();
    const [p, other] = [await s.make(), await s.make()];
    const t = await takeFormFile(p.slug, { name: "a.png", bytes: png() });
    const [f] = await s.loose();
    const refused = async (slug: string, tokens: string[]) => fieldErrors(await s.send(slug, { pics1: tokens }).catch((e) => e))?.pics1?.[0];
    const words = "These didn't come through. Press the button again to send them.";
    expect(await refused(other.slug, [t])).toBe(words);
    expect(await refused(p.slug, [`${t.slice(0, -1)}${t.endsWith("A") ? "B" : "A"}`])).toBe(words);
    // A signature made for another kind of link is worthless here, and a plain id too.
    expect(await refused(p.slug, [signId("shared-file", f.id)])).toBe(words);
    expect(await refused(p.slug, [f.id])).toBe(words);
    // A form that's refused leaves nothing behind.
    expect(await systemDb().select().from(outboundProspects).where(eq(outboundProspects.organizationId, s.organizationId))).toHaveLength(0);
    expect(await s.loose()).toHaveLength(1);
    // The same one twice is one file.
    await s.send(p.slug, { pics1: [t, t] });
    expect(await s.kept()).toHaveLength(1);
    expect(await refused(p.slug, [t])).toBe(words);
    expect(await systemDb().select().from(outboundSubmissions).where(eq(outboundSubmissions.organizationId, s.organizationId))).toHaveLength(1);
    // Two people can't both get it.
    const u = await takeFormFile(p.slug, { name: "b.png", bytes: png() });
    const both = await Promise.allSettled([s.send(p.slug, { pics1: [u] }), s.send(p.slug, { pics1: [u] })]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("follow the question: required, at most five, only when it was asked, never into a field", async () => {
    const s = await setup();
    await saveField.orThrow(s.actor, { label: "Notes", type: "text", options: [] });
    const p = await s.make([{ ...newField("choice", "have1"), label: "Do you have photos?", options: ["Yes", "No"] }, photos({ required: true, showIf: { id: "have1", is: ["Yes"] }, saveTo: "notes" })]);
    const t = async () => takeFormFile(p.slug, { name: "a.png", bytes: png() });
    const wrong = async (a: Record<string, string | string[]>) => fieldErrors(await s.send(p.slug, a).catch((e) => e))?.pics1?.[0];
    expect(await wrong({ have1: "Yes" })).toBe("Add a file");
    expect(await wrong({ have1: "Yes", pics1: "photo.png" })).toBe("Add a file");
    expect(await wrong({ have1: "Yes", pics1: Array.from({ length: 6 }, () => "x") })).toBe("Add up to 5 files");
    await s.send(p.slug, { have1: "No", pics1: [await t()] });
    expect(await s.kept()).toHaveLength(0);
    await s.send(p.slug, { have1: "Yes", pics1: [await t()] });
    const [f] = await s.kept();
    expect((await prospectDetail(s.actor, f.entityId!)).prospect.custom).toEqual({});
  });

  it("have to be a real PDF or picture, for a live form that asks for one", async () => {
    const s = await setup();
    const p = await s.make();
    const [plain, off] = [await s.make([]), await s.make([photos()], false)];
    await expect(takeFormFile(p.slug, { name: "a.png", bytes: bytes("MZ") })).rejects.toThrow("Send a PDF or a picture");
    await expect(takeFormFile(p.slug, { name: "a.pdf", bytes: pdf(4 * 1024 * 1024 + 1) })).rejects.toThrow("over 4 MB");
    await expect(takeFormFile(p.slug, { name: "a.pdf", bytes: new Uint8Array() })).rejects.toThrow("empty");
    for (const slug of [plain.slug, off.slug, "nothing-here"]) await expect(takeFormFile(slug, { name: "a.png", bytes: png() }), slug).rejects.toThrow("not found");
    expect(await s.loose()).toHaveLength(0);
  });

  it("don't show on the client page of whoever's email was typed", async () => {
    const s = await setup();
    const p = await s.make();
    const email = `dana.${rnd()}@x.test`;
    const { id } = await addProspect.orThrow(s.actor, { company: "Harbour Roofing", contactName: "Dana Smith", email });
    await s.send(p.slug, { pics1: [await takeFormFile(p.slug, { name: "not mine.png", bytes: png() })] }, email);
    const [row] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id));
    const page = (await clientPage(portalUrl(row).split("/").at(-1)!)) as ClientPage;
    expect([page.sent, page.files]).toEqual([[], []]);
    expect((await prospectDetail(s.actor, id)).files).toMatchObject([{ name: "not mine.png", kind: FROM_FORM }]);
    // They stay with the person when two records become one, and when the form goes.
    const { id: to } = await addProspect.orThrow(s.actor, { company: "Harbour Roofing Ltd", email: `h.${rnd()}@x.test` });
    await mergeProspects.orThrow(s.actor, { keepId: to, dropId: id } as never);
    await deletePage.orThrow(s.actor, { id: p.id });
    expect((await prospectDetail(s.actor, to)).files).toHaveLength(1);
  });

  it("are thrown out after a day when the form never came", async () => {
    const s = await setup();
    const p = await s.make();
    const [old, fresh] = [await takeFormFile(p.slug, { name: "old.png", bytes: png() }), await takeFormFile(p.slug, { name: "new.png", bytes: png() })];
    expect(old).not.toBe(fresh);
    const [f] = (await s.loose()).filter((x) => x.filename === "old.png");
    await systemDb().update(files).set({ createdAt: sql`now() - interval '25 hours'` }).where(eq(files.id, f.id));
    expect(await clearFormFiles()).toBe(1);
    expect((await s.loose()).map((x) => x.filename)).toEqual(["new.png"]);
    expect(await storage().get(f.storageKey)).toBeNull();
  });

  it("come in through an address that says what went wrong", async () => {
    const s = await setup();
    const p = await s.make();
    const post = async (slug: string, file: File | null, length?: number) => {
      const body = new FormData();
      if (file) body.append("file", file);
      const r = await POST({ headers: new Headers({ "content-length": String(length ?? 500) }), formData: async () => body } as never, { params: Promise.resolve({ slug }) });
      return { status: r.status, ...((await r.json()) as { token?: string; error?: string }) };
    };
    const ok = await post(p.slug, new File([png()], "a.png"));
    expect(ok.status).toBe(200);
    await s.send(p.slug, { pics1: [ok.token!] });
    expect(await s.kept()).toHaveLength(1);
    expect((await post(p.slug, null)).status).toBe(400);
    expect((await post(p.slug, new File([png()], "a.png"), 0)).status).toBe(411);
    expect((await post(p.slug, new File([png()], "a.png"), 9_000_000)).status).toBe(413);
    expect(await post(p.slug, new File(["MZ"], "a.png"))).toMatchObject({ status: 422, error: "Send a PDF or a picture (JPG, PNG, WebP or HEIC)." });
    expect((await post("nothing-here", new File([png()], "a.png"))).status).toBe(404);
  });
});
