import { describe, expect, it, vi } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { domainEvents, files, notifications, outboundActivity, outboundFileRequests, outboundProspects, outboundWorkflowRuns } from "@/server/db/schema";
import { addProspect, askForFiles, dropFileRequest, mergeProspects, prospectDetail, replacePortalLink, saveWorkflow, setPortalOpen, setTags, shareFile, switchWorkflow } from "@/server/domain/outbound";
import { FROM_CLIENT, roomForFile } from "@/server/domain/outbound/files";
import { clientFile, clientPage, takeClientFile, type ClientPage } from "@/server/domain/outbound/portal";
import { portalUrl } from "@/server/domain/outbound/portal-links";
import { readFileForActor } from "@/server/domain/files";
import { processEvents } from "@/server/events/processor";
import { storage } from "@/server/integrations/storage";
import { newStep, type Step } from "@/lib/outbound-workflows";
import { POST } from "@/app/client/[token]/file/route";
import { addMember } from "../support/factories";
import { createAgency } from "../support/agency";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const rnd = () => Math.random().toString(36).slice(2, 9);
const bytes = (head: number[] | string, size = 200) => { const b = new Uint8Array(size); b.set(typeof head === "string" ? new TextEncoder().encode(head) : head); return b; };
const pdf = (size?: number) => bytes("%PDF-1.4", size);
const png = () => bytes([0x89, 0x50, 0x4e, 0x47]);

async function setup() {
  const a = await createAgency(`Files ${rnd()}`);
  const add = async (company: string) => (await addProspect.orThrow(a.actor, { company, contactName: "Dana Smith", email: `d${rnd()}@x.test` })).id;
  const id = await add("Island HVAC");
  const row = async (of = id) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, of)))[0];
  const token = async (of = id) => portalUrl(await row(of)).split("/").at(-1)!;
  const page = async (of = id) => (await clientPage(await token(of))) as ClientPage;
  const send = async (v: Partial<Parameters<typeof takeClientFile>[1]> = {}, of = id) => takeClientFile(await token(of), { requestId: null, name: "logo.png", bytes: png(), first: true, count: 1, ...v });
  const kept = async (of = id) => systemDb().select().from(files).where(and(eq(files.entityType, "prospect"), eq(files.entityId, of))).orderBy(desc(files.createdAt));
  const ask = async (what: string, of = id) => { await askForFiles.orThrow(a.actor, { prospectId: of, what }); return systemDb().select().from(outboundFileRequests).where(eq(outboundFileRequests.prospectId, of)).orderBy(outboundFileRequests.createdAt); };
  const timeline = async () => (await systemDb().select().from(outboundActivity).where(eq(outboundActivity.prospectId, id))).map((x) => x.title);
  const told = async () => systemDb().select().from(notifications).where(and(eq(notifications.organizationId, a.organizationId), eq(notifications.type, "outbound.file")));
  const events = async () => systemDb().select().from(domainEvents).where(and(eq(domainEvents.organizationId, a.organizationId), eq(domainEvents.type, "outbound.file_received")));
  return { ...a, id, add, token, page, send, kept, ask, timeline, told, events };
}

describe("files a client sends", () => {
  it("are kept with the client, for the team only", async () => {
    const s = await setup();
    const { id } = await s.send({ name: "Café menu.pdf", bytes: pdf() });
    const [f] = await s.kept();
    expect(f).toMatchObject({ id, filename: "Café menu.pdf", contentType: "application/pdf", kind: FROM_CLIENT, uploadedBy: null, sharedAt: null, organizationId: s.organizationId });
    expect((await readFileForActor(s.actor, id))?.body).toHaveLength(200);
    const d = await s.page();
    expect(d.sent.map((x) => x.name)).toEqual(["Café menu.pdf"]);
    // The page says it arrived. It doesn't hand it out, to them or to whoever else has the link.
    expect(d.files).toEqual([]);
    expect(await clientFile(await s.token(), id)).toBeNull();
    expect(await s.timeline()).toContain("Sent you a file: Café menu.pdf");
    // Unless the team puts it there.
    await shareFile.orThrow(s.actor, { id, shared: true });
    expect([(await s.page()).files.length, (await s.page()).sent.length]).toEqual([1, 0]);
    // Another business sees none of it.
    expect(await readFileForActor((await createAgency(`Other ${rnd()}`)).actor, id)).toBeNull();
  });

  it("have to be a real PDF or picture, of a size that fits, under a name that's safe", async () => {
    const s = await setup();
    await expect(s.send({ name: "logo.png", bytes: bytes("<svg onload=alert(1)>") })).rejects.toThrow(/PDF or a picture/);
    await expect(s.send({ bytes: bytes("MZ") })).rejects.toThrow(/PDF or a picture/);
    await expect(s.send({ bytes: new Uint8Array(0) })).rejects.toThrow(/empty/);
    await expect(s.send({ bytes: pdf(4 * 1024 * 1024 + 1) })).rejects.toThrow(/over 4 MB/);
    expect(await s.kept()).toHaveLength(0);
    const names = [["../../etc/passwd", "_.._etc_passwd.pdf"], ["run\u202Efdp.exe", "run_fdp.exe.pdf"], ['a"b\r\nSet-Cookie: x.pdf', "a_b_Set-Cookie_ x.pdf"], ["<img src=x>.PDF", "_img src_x_.pdf"], ["", "file.pdf"], [`${"x".repeat(300)}.pdf`, `${"x".repeat(100)}.pdf`]];
    for (const [raw, clean] of names) expect((await s.send({ name: raw, bytes: pdf() })).name).toBe(clean);
  });

  it("need a link that works", async () => {
    const s = await setup();
    const old = await s.token();
    const go = (t: string) => takeClientFile(t, { requestId: null, name: "a.png", bytes: png(), first: true, count: 1 });
    await expect(go(`${old.slice(0, -1)}${old.endsWith("A") ? "B" : "A"}`)).rejects.toThrow(/not found/i);
    await replacePortalLink.orThrow(s.actor, { id: s.id });
    await expect(go(old)).rejects.toThrow(/not found/i);
    await setPortalOpen.orThrow(s.actor, { id: s.id, open: false });
    await expect(s.send()).rejects.toThrow(/not found/i);
    expect(await s.kept()).toHaveLength(0);
  });

  it("stop after so many, without taking the team's room", async () => {
    const s = await setup();
    const many = (n: number, kind: string) => systemDb().insert(files).values(Array.from({ length: n }, () => ({ organizationId: s.organizationId, storageKey: `x/${crypto.randomUUID()}`, filename: "a.png", contentType: "image/png", sizeBytes: 1, entityType: "prospect", entityId: s.id, kind })));
    await many(60, FROM_CLIENT);
    let put = "";
    const real = storage().put.bind(storage());
    storage().put = async (k, ...r) => { put = k; return real(k, ...r); };
    await expect(s.send()).rejects.toThrow(/no room/);
    storage().put = real;
    // Nothing is left behind.
    expect(put).not.toBe("");
    expect(await storage().get(put)).toBeNull();
    await many(39, "document");
    await expect(roomForFile(s.actor, "prospect", s.id, "image/png")).resolves.toBeUndefined();
    await many(61, "document");
    await expect(roomForFile(s.actor, "prospect", s.id, "image/png")).rejects.toThrow(/100 files/);
  });

  it("stop after so many in one day", async () => {
    const s = await setup();
    for (let i = 0; i < 40; i++) await s.send({ first: false });
    await expect(s.send()).rejects.toThrow(/lot of files for one day/);
  });

  it("make one alert and one event for a whole batch, for whoever looks after them", async () => {
    const s = await setup();
    const ann = await addMember(s.actor, "sales", "Ann");
    await systemDb().update(outboundProspects).set({ ownerId: ann.actor.userId }).where(eq(outboundProspects.id, s.id));
    for (const first of [true, false, false]) await s.send({ first, count: 3 });
    expect(await s.told()).toMatchObject([{ userId: ann.actor.userId, title: "Island HVAC sent you files", body: "logo.png", link: `/outbound/prospects/${s.id}` }]);
    expect(await s.events()).toHaveLength(1);
  });

  it("can't come in unnoticed, or fill anybody's alerts", async () => {
    const s = await setup();
    await s.send({ first: false });
    expect([(await s.told()).length, (await s.events()).length]).toEqual([1, 1]);
    for (let i = 0; i < 10; i++) await s.send({ first: true });
    expect(await s.told()).toHaveLength(6);
  });

  it("go along when two prospects are merged", async () => {
    const s = await setup();
    await s.ask("Your logo\nA photo");
    await s.send();
    const keep = await s.add("Island HVAC Ltd");
    await mergeProspects.orThrow(s.actor, { keepId: keep, dropId: s.id });
    const d = await s.page(keep);
    expect([d.asked.length, d.sent.length]).toEqual([2, 1]);
  });
});

describe("asking for files", () => {
  it("shows on their page until something comes in for it", async () => {
    const s = await setup();
    const [logo, photos] = await s.ask("- Your logo\n2. Photos of your team\n\nyour LOGO");
    expect((await s.page()).asked.map((a) => a.what)).toEqual(["Your logo", "Photos of your team"]);
    const ids = Object.fromEntries([logo, photos].map((r) => [r.what, r.id]));
    await s.send({ requestId: ids["Photos of your team"] });
    // The rest of the same batch still belongs to it.
    await s.send({ requestId: ids["Photos of your team"], first: false });
    const d = await s.page();
    expect(d.asked.map((a) => a.what)).toEqual(["Your logo"]);
    expect(d.sent.map((x) => x.what)).toEqual(["Photos of your team", "Photos of your team"]);
    expect((await prospectDetail(s.actor, s.id)).portal.asked.map((a) => a.what)).toEqual(["Your logo"]);
    await dropFileRequest.orThrow(s.actor, { id: ids["Your logo"] });
    expect((await s.page()).asked).toEqual([]);
  });

  it("only settles a request of that client", async () => {
    const s = await setup();
    const other = await s.add("Somebody else");
    const [r] = await s.ask("Your logo", other);
    await s.send({ requestId: r.id });
    await s.send({ requestId: "nonsense" });
    expect((await s.page(other)).asked).toHaveLength(1);
    expect((await s.kept()).map((f) => f.caption)).toEqual([null, null]);
  });

  it("asks for sensible things, once, and not on a page that's off", async () => {
    const s = await setup();
    await expect(s.ask(" \n- \n")).rejects.toThrow(/Say what you need/);
    await expect(s.ask("x".repeat(161))).rejects.toThrow(/160/);
    await expect(s.ask(Array.from({ length: 11 }, (_, i) => `File ${i}`).join("\n"))).rejects.toThrow(/up to 10/);
    await s.ask("Your logo");
    await expect(s.ask("your logo")).rejects.toThrow(/waiting for that already/);
    await setPortalOpen.orThrow(s.actor, { id: s.id, open: false });
    await expect(s.ask("Photos")).rejects.toThrow(/page is off/);
  });

  it("is for people who can change prospects, in their own business", async () => {
    const s = await setup();
    const [r] = await s.ask("Your logo");
    const tech = (await addMember(s.actor, "technician", "Tech")).actor;
    const other = await createAgency(`Other ${rnd()}`);
    for (const a of [tech, other.actor]) {
      await expect(askForFiles.orThrow(a, { prospectId: s.id, what: "Photos" })).rejects.toThrow();
      await expect(dropFileRequest.orThrow(a, { id: r.id })).rejects.toThrow();
    }
  });

  it("works as a step in a workflow, and a file moves on whoever waits for it", async () => {
    const s = await setup();
    const steps = [{ ...newStep("ask"), what: "Your logo\nPhotos" }, { ...newStep("until"), minutes: 1440, on: { type: "file", value: "" }, yes: [{ ...newStep("tag"), add: "files in" }], no: [] }] as Step[];
    const { id: flow } = await saveWorkflow.orThrow(s.actor, { name: "Files", trigger: { type: "tag", value: "", rules: [] }, steps, again: false, stopOnReply: false, stopOnBooked: false } as never);
    await switchWorkflow.orThrow(s.actor, { id: flow, on: true });
    await setTags.orThrow(s.actor, { id: s.id, add: ["signed up"] });
    for (let i = 0; i < 5; i++) await processEvents();
    expect((await s.page()).asked).toHaveLength(2);
    await s.send();
    for (let i = 0; i < 5; i++) await processEvents();
    const [p] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, s.id));
    const [run] = await systemDb().select().from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.prospectId, s.id));
    expect(p.tags, JSON.stringify(run.log)).toContain("files in");
  });
});

describe("the address files are sent to", () => {
  const post = async (token: string, form: FormData | null, headers: Record<string, string> = {}) => {
    const r = new Request("http://x.test", { method: "POST", body: form });
    const body = form ? await r.clone().arrayBuffer() : null;
    const req = new Request("http://x.test", { method: "POST", body, headers: { ...(form ? { "content-type": r.headers.get("content-type")!, "content-length": String(body!.byteLength) } : {}), ...headers } });
    return POST(req, { params: Promise.resolve({ token }) });
  };
  const form = (b: Uint8Array, name = "logo.png") => { const f = new FormData(); f.append("file", new File([b as unknown as BlobPart], name)); f.append("first", "1"); f.append("count", "999999999"); return f; };

  it("answers plainly, and says nothing about a link that's wrong", async () => {
    const s = await setup();
    const ok = await post(await s.token(), form(png()));
    expect([ok.status, await ok.json()]).toEqual([200, { name: "logo.png" }]);
    expect((await post("nope", form(png()))).status).toBe(404);
    expect((await post(await s.token(), form(bytes("hello")))).status).toBe(422);
    expect((await post(await s.token(), null)).status).toBe(411);
    expect((await post(await s.token(), form(png()), { "content-length": "9999999" })).status).toBe(413);
  });
});
