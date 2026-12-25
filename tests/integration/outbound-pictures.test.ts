import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { GET } from "@/app/api/page-image/[id]/route";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { outboundImages } from "@/server/db/schema";
import { saveCourse } from "@/server/domain/courses";
import { addPageImage, deletePictures, listPictures, pageImage, savePage, savePicture, savePost, saveProduct } from "@/server/domain/outbound";
import { assertPictures } from "@/server/domain/outbound/pictures";
import { PICTURE_WORDS, pictureLine } from "@/lib/blog";
import { newLesson, newSection } from "@/lib/courses";
import { DEFAULT_STYLE, newBlock, startForm, type Block } from "@/lib/landing-pages";
import { findPictures, nameFromFile } from "@/lib/pictures";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const rnd = () => Math.random().toString(36).slice(2, 8);
const HEAD = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAA";
/** Starts like a real picture, and is a different one each time. */
const png = () => `data:image/png;base64,${HEAD}${Buffer.from(rnd() + rnd()).toString("base64")}`;
type Agency = Awaited<ReturnType<typeof createAgency>>;
const agency = () => createAgency(`Pictures ${rnd()}`);
const add = async (a: Agency, o: { small?: string; name?: string } = {}) => (await addPageImage.orThrow(a.actor, { dataUrl: png(), ...o })).id;
const page = (a: Agency, image: string, o: { id?: string; alt?: string; name?: string } = {}) =>
  savePage.orThrow(a.actor, { id: o.id, kind: "page", name: o.name ?? "Free review", blocks: [{ ...newBlock("hero", "hero1"), heading: "Hi", side: "image", image, alt: o.alt ?? "" } as Block], form: startForm("Acme"), style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "", listId: "", ownerId: "" });
const post = (a: Agency, o: object) => savePost.orThrow(a.actor, { title: "Missed calls", summary: "", body: "Hi", coverId: "", coverAlt: "", topic: "", author: "", ...o });
const course = (a: Agency, o: object) => saveCourse.orThrow(a.actor, { title: "Phones", summary: "", coverId: "", sections: [], open: false, forClients: false, inOrder: false, passPercent: 80, certificate: false, tag: "", ...o });
const one = async (a: Agency, id: string) => (await listPictures(a.actor)).find((p) => p.id === id)!;

describe("the picture library", () => {
  it("keeps the same picture once, and one nobody uses until it's deleted", async () => {
    const a = await agency();
    const dataUrl = png();
    const first = await addPageImage.orThrow(a.actor, { dataUrl, name: "  Van \n in the driveway " });
    await savePicture.orThrow(a.actor, { id: first.id, name: "Van", alt: "A white van" });
    await systemDb().update(outboundImages).set({ createdAt: new Date(Date.now() - 40 * 86400_000) }).where(eq(outboundImages.id, first.id));
    expect(await addPageImage.orThrow(a.actor, { dataUrl, name: "Copy" })).toEqual({ id: first.id, alt: "A white van", had: true });
    await add(a);
    const all = await listPictures(a.actor);
    expect(all.map((p) => [p.name, p.old])).toEqual([["", false], ["Van", true]]);
    expect(JSON.stringify(all)).not.toContain(HEAD);
    // Another business with the same picture gets its own.
    const b = await agency();
    expect(await addPageImage.orThrow(b.actor, { dataUrl })).toMatchObject({ had: false, alt: "" });
  });

  it("serves a small copy where there is one", async () => {
    const a = await agency();
    const small = png();
    const [withOne, without] = [await add(a, { small }), await add(a)];
    expect((await pageImage(withOne, "small"))!.data).toBe(small.split(",")[1]);
    expect((await pageImage(withOne))!.data).not.toBe(small.split(",")[1]);
    expect((await pageImage(without, "small"))!.data).toBe((await pageImage(without))!.data);
    const r = await GET(new Request("http://x.test/api/page-image/x?small=1"), { params: Promise.resolve({ id: withOne }) });
    expect([r.status, r.headers.get("content-type"), r.headers.get("x-content-type-options")]).toEqual([200, "image/png", "nosniff"]);
    expect(Buffer.from(await r.arrayBuffer()).toString("base64")).toBe(small.split(",")[1]);
    for (const bad of ["data:image/svg+xml;base64,PHN2Zz4=", `data:image/png;base64,${Buffer.from("<script>").toString("base64")}`, "javascript:alert(1)"]) await expect(add(a, { small: bad })).rejects.toThrow(/PNG, JPG or WebP/);
  });

  it("says everywhere a picture is used, once each", async () => {
    const a = await agency();
    const [x, y, z] = [await add(a), await add(a), await add(a)];
    const pg = await page(a, x);
    const ps = await post(a, { coverId: x, body: `Look:\n\n${pictureLine(x.toUpperCase(), "Van")}\n\n${pictureLine(y, "Desk")}` });
    const cs = await course(a, { coverId: y, sections: [newSection("One", [{ ...newLesson("Start"), image: x }])] });
    const pr = await saveProduct.orThrow(a.actor, { name: "Tune-up", summary: "", body: "", imageId: x, imageAlt: "", price: "200", taxable: true, ships: false, stock: "", listed: true, thanks: "", link: "", linkLabel: "", courseId: "", bookingId: "", tag: "", addonId: "", addonText: "" } as never);
    expect((await one(a, x)).uses.map((u) => [u.kind, u.id])).toEqual([["page", pg.id], ["post", ps.id], ["course", cs.id], ["product", pr.id]]);
    expect((await one(a, y)).uses.map((u) => u.name)).toEqual(["Missed calls", "Phones"]);
    expect((await one(a, z)).uses).toEqual([]);
  });

  it("won't delete one that's in use, and clears the rest around it", async () => {
    const a = await agency();
    const [used, ...loose] = [await add(a), await add(a), await add(a)];
    const p = await page(a, used, { name: "Roofer page" });
    await expect(deletePictures.orThrow(a.actor, { ids: [used] })).rejects.toThrow(/Still used on: Roofer page/);
    expect(await deletePictures.orThrow(a.actor, { ids: [used, ...loose] })).toEqual({ deleted: 2 });
    expect((await listPictures(a.actor)).map((x) => x.id)).toEqual([used]);
    expect(await pageImage(loose[0])).toBeNull();
    await expect(page(a, loose[0])).rejects.toThrow(/Picture not found/i);
    await page(a, "", { id: p.id });
    expect(await deletePictures.orThrow(a.actor, { ids: [used] })).toEqual({ deleted: 1 });
  });

  it("can't lose a picture to somebody deleting it while a page is being saved", async () => {
    const a = await agency();
    const id = await add(a);
    let gone: Promise<unknown> = Promise.resolve();
    await withSystemTenant({ organizationId: a.organizationId }, async (tx) => {
      await assertPictures(tx, a.organizationId, [{ id }]);
      gone = deletePictures(a.actor, { ids: [id] });
      await new Promise((r) => setTimeout(r, 300));
      await tx.execute(sql`insert into outbound_posts (organization_id, title, slug, cover_id) values (${a.organizationId}, 'Just saved', ${rnd()}, ${id})`);
    });
    expect(await gone).toMatchObject({ ok: false });
    expect(await pageImage(id)).toBeTruthy();
  });

  it("remembers what a picture shows from the first place that says it", async () => {
    const a = await agency();
    const [x, y, z] = [await add(a), await add(a), await add(a)];
    await page(a, x, { alt: "A white van" });
    await page(a, x, { alt: "Something else" });
    expect((await one(a, x)).alt).toBe("A white van");
    await post(a, { coverId: y, coverAlt: "{{saved.offer}}", body: pictureLine(z, PICTURE_WORDS) });
    expect([(await one(a, y)).alt, (await one(a, z)).alt]).toEqual(["", ""]);
  });

  it("is only for this business's own people", async () => {
    const [a, b] = [await agency(), await agency()];
    const id = await add(a);
    expect(await listPictures(b.actor)).toEqual([]);
    await expect(savePicture.orThrow(b.actor, { id, name: "Mine", alt: "" })).rejects.toThrow(/not found/i);
    await expect(deletePictures.orThrow(b.actor, { ids: [id] })).rejects.toThrow(/not found/i);
    // Naming somebody else's next to your own neither deletes it nor tells you it's there.
    expect(await deletePictures.orThrow(b.actor, { ids: [id, await add(b)] })).toEqual({ deleted: 1 });
    expect(await pageImage(id)).toBeTruthy();
    const tech = await addMember(a.actor, "technician", "Tim Tech");
    const washer = await createOrgWithOwner(`Washer ${rnd()}`);
    for (const who of [tech.actor, washer.actor]) {
      await expect(listPictures(who)).rejects.toThrow();
      await expect(savePicture.orThrow(who, { id, name: "x", alt: "" })).rejects.toThrow();
      await expect(deletePictures.orThrow(who, { ids: [id] })).rejects.toThrow();
      await expect(addPageImage.orThrow(who, { dataUrl: png() })).rejects.toThrow();
    }
  });
});

describe("finding a picture", () => {
  const p = (name: string, alt: string, at: string[] = []) => ({ id: name, name, alt, uses: at.map((n) => ({ kind: "page" as const, id: n, name: n })), mail: false, sent: 0 });
  it("looks at the name, what it shows and where it's used", () => {
    const all = [p("Van", "A white van"), p("Desk", "Call log", ["Roofer page"]), p("", "")];
    expect(findPictures(all, " ").length).toBe(3);
    expect(findPictures(all, "WHITE van").map((x) => x.name)).toEqual(["Van"]);
    expect(findPictures(all, "roofer log").map((x) => x.name)).toEqual(["Desk"]);
    expect(findPictures(all, "boat")).toEqual([]);
  });
  it("names it after the file", () => {
    expect(nameFromFile("Van_in the  driveway.JPEG")).toBe("Van in the driveway");
    expect(nameFromFile("v1.2 logo.png")).toBe("v1.2 logo");
    expect(nameFromFile("x".repeat(300)).length).toBe(120);
  });
});
