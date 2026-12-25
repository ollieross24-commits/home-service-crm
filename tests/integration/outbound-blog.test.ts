import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { RichText } from "@/components/learn/rich-text";
import { systemDb } from "@/server/db/client";
import { organizations, outboundImages, outboundPosts, outboundSubmissions } from "@/server/db/schema";
import { addPageImage, blogFeed, blogHome, blogSitemap, countPostView, deletePost, liveBlogs, postDetail, publicBlog, publicPost, publishPost, saveBlog, saveBookingType, savePage, savePost, setPageLive, submitPage, type PostInput } from "@/server/domain/outbound";
import { POST_STARTS, articlePieces, pictureLine, postProblem, postSummary, readMinutes } from "@/lib/blog";
import { DEFAULT_STYLE, newField, startForm } from "@/lib/landing-pages";
import { OFFICE_HOURS } from "@/lib/booking-slots";
import { addMember, createOrgWithOwner } from "../support/factories";
import { createAgency } from "../support/agency";

const rnd = () => Math.random().toString(36).slice(2, 8);
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
type Agency = Awaited<ReturnType<typeof createAgency>>;
const agency = () => createAgency(`Blog ${rnd()}`);
const save = (a: Agency, o: Partial<PostInput> = {}) => savePost.orThrow(a.actor, { title: "How many calls do you miss?", summary: "", body: "More than you think.\n\n# Count them\n\nOpen your call log.", coverId: "", coverAlt: "", topic: "", author: "Ann Author", ...o });
const post = async (a: Agency, o: Partial<PostInput> = {}, at: string | null = "now") => {
  const p = await save(a, o);
  if (at) await publishPost.orThrow(a.actor, { id: p.id, at });
  return p;
};
const blogOf = async (a: Agency) => (await blogHome(a.actor)).blog;
const settings = async (a: Agency, o: object = {}) => {
  const b = await blogOf(a);
  return saveBlog.orThrow(a.actor, { title: b.title, slug: b.slug, intro: "", style: DEFAULT_STYLE, next: "", nextTitle: "", nextBody: "", nextButton: "", ...o });
};

describe("what a post is made of", () => {
  const id = "0b5f1c1e-7d3a-4f63-9d55-0a8a2f3b9a10";
  it("finds pictures, videos and quotes on their own lines and leaves the rest as words", () => {
    expect(articlePieces(`One\n\n${pictureLine(id, "A [red] van")}\n\nhttps://youtu.be/dQw4w9WgXcQ\n> Said it\n> twice\nTwo https://youtu.be/dQw4w9WgXcQ`)).toEqual([
      { kind: "text", body: "One\n" },
      { kind: "picture", id, alt: "A  red  van" },
      { kind: "video", src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" },
      { kind: "quote", body: "Said it\ntwice" },
      { kind: "text", body: "Two https://youtu.be/dQw4w9WgXcQ" },
    ]);
    expect(articlePieces("![x](picture:../../api/secret)")[0].kind).toBe("text");
    expect(articlePieces("![x](https://evil.test/a.png)")[0].kind).toBe("text");
  });
  it("links only to web addresses, and never turns words into markup", () => {
    const html = (body: string) => renderToStaticMarkup(createElement(RichText, { body }));
    expect(html("See [our guide](https://a.test/x?b=1&c=2), or **[this](https://b.test)**.")).toMatch(/<a href="https:\/\/a\.test\/x\?b=1&amp;c=2"[^>]*>our guide<\/a>, or <strong[^>]*><a href="https:\/\/b\.test"/);
    for (const bad of ["[x](javascript:alert(1))", "[x](data:text/html,hi)", "<script>alert(1)</script>", '[x](https://a.test" onclick="y)']) expect(html(bad)).not.toMatch(/<script|<a [^>]*(javascript:|data:|onclick)/);
  });
  it("sums a post up, and says what's missing", () => {
    expect(postSummary({ summary: null, body: "# Head\n\nFirst **bold** [link](https://a.test).\n\n- One\n- Two" })).toBe("First bold link.");
    expect(postSummary({ summary: null, body: "- One\n- Two" })).toBe("One Two");
    expect(postSummary({ summary: null, body: "word ".repeat(100) })).toMatch(/word…$/);
    expect(postSummary({ summary: null, body: "word ".repeat(100) }).length).toBeLessThanOrEqual(160);
    expect(readMinutes("word ".repeat(660))).toBe(3);
    expect(postProblem({ title: "", body: "x" })).toMatch(/title/);
    expect(postProblem({ title: "T", body: "# Only a heading" })).toMatch(/Write something/);
    expect(postProblem({ title: "T", body: "It costs [price] today" })).toBe("Fill in or remove [price]");
    expect(postProblem({ title: "T", body: "See [our guide](https://a.test) now" })).toBeNull();
    expect(postProblem({ title: "T", body: `Hi\n${pictureLine(id, "Say what's in the picture")}` })).toMatch(/each picture/);
    // Every outline has gaps, so none can go out as it is.
    for (const s of POST_STARTS) expect(postProblem(s)).toMatch(/Fill in or remove/);
  });
});

describe("the blog", () => {
  it("shows nothing until a post is out, then the post, its place in the feed and its visits", async () => {
    const a = await agency();
    const p = await post(a, { topic: "Calls" }, null);
    const { slug } = await blogOf(a);
    for (const f of [publicBlog(slug), publicPost(slug, p.slug), blogFeed(slug), blogSitemap(slug)]) expect(await f).toBeNull();
    expect((await liveBlogs()).map((b) => b.slug)).not.toContain(slug);
    // Another one is out. The draft still can't be found, not even by its address.
    const b = await post(a, { title: "Second & <last>", body: "Hello there.", topic: "Calls" });
    expect(await publicPost(slug, p.slug)).toBeNull();
    const seen = await publicBlog(slug);
    expect(seen!.posts.map((x) => x.title)).toEqual(["Second & <last>"]);
    expect(JSON.stringify([seen, await publicPost(slug, b.slug), await blogFeed(slug), await blogSitemap(slug)])).not.toMatch(/How many calls|how-many-calls/);
    expect((await liveBlogs()).map((b) => b.slug)).toContain(slug);
    expect(await blogFeed(slug)).toContain("<title>Second &amp; &lt;last&gt;</title>");
    await publishPost.orThrow(a.actor, { id: p.id, at: "now" });
    expect((await publicPost(slug, b.slug))).toMatchObject({ moved: null, post: { author: "Ann Author" }, more: [{ slug: p.slug }] });
    expect(await blogSitemap(slug)).toContain(`/blog/${slug}/${p.slug}</loc>`);
    await countPostView(p.id, a.organizationId, "America/Halifax");
    await countPostView(p.id, a.organizationId, "America/Halifax");
    expect((await postDetail(a.actor, p.id)).views).toBe(2);
    // Counting a visit isn't a change to the post.
    const before = (await postDetail(a.actor, p.id)).post.updatedAt;
    await countPostView(p.id, a.organizationId, "America/Halifax");
    expect((await postDetail(a.actor, p.id)).post.updatedAt).toEqual(before);
    await deletePost.orThrow(a.actor, { id: p.id });
    expect(await publicPost(slug, p.slug)).toBeNull();
  });

  it("goes out by itself when its time comes, and can be taken back", async () => {
    const a = await agency();
    await post(a, { title: "Already out" });
    const p = await post(a, {}, new Date(Date.now() + 3600_000).toISOString());
    const { slug } = await blogOf(a);
    expect(await publicPost(slug, p.slug)).toBeNull();
    expect((await publicBlog(slug))!.posts).toHaveLength(1);
    await systemDb().update(outboundPosts).set({ publishedAt: new Date(Date.now() - 1000) }).where(eq(outboundPosts.id, p.id));
    expect(await publicPost(slug, p.slug)).toMatchObject({ post: { title: "How many calls do you miss?" } });
    await publishPost.orThrow(a.actor, { id: p.id, at: null });
    expect(await publicPost(slug, p.slug)).toBeNull();
    await expect(publishPost.orThrow(a.actor, { id: p.id, at: new Date(Date.now() + 400 * 86400_000).toISOString() })).rejects.toThrow(/within a year/);
  });

  it("won't put out or keep a post with a gap in it", async () => {
    const a = await agency();
    const p = await save(a, { body: "It costs [price]." });
    await expect(publishPost.orThrow(a.actor, { id: p.id, at: "now" })).rejects.toThrow(/\[price\]/);
    await save(a, { id: p.id, body: "It costs $40." });
    await publishPost.orThrow(a.actor, { id: p.id, at: "now" });
    await expect(save(a, { id: p.id, body: "It costs [price]." })).rejects.toThrow(/This post is out/);
  });

  it("keeps old links working after the address changes, and never shares one address", async () => {
    const a = await agency();
    const one = await post(a);
    const two = await post(a);
    expect([one.slug, two.slug]).toEqual(["how-many-calls-do-you-miss", "how-many-calls-do-you-miss-2"]);
    await expect(save(a, { id: two.id, slug: one.slug })).rejects.toThrow(/Another post/);
    const { slug } = await blogOf(a);
    await save(a, { id: one.id, slug: "missed-calls" });
    expect(await publicPost(slug, "how-many-calls-do-you-miss")).toEqual({ moved: "missed-calls" });
    // A post that has the address now wins over one that had it before.
    await save(a, { id: two.id, slug: "how-many-calls-do-you-miss" });
    expect(await publicPost(slug, "how-many-calls-do-you-miss")).toMatchObject({ moved: null, post: { id: two.id } });
    // A draft's old address was never out, so it leads nowhere.
    const d = await save(a, { title: "Secret plan" });
    await save(a, { id: d.id, slug: "new-name-here" });
    expect((await postDetail(a.actor, d.id)).post.oldSlugs).toEqual([]);
    await publishPost.orThrow(a.actor, { id: one.id, at: null });
    expect(await publicPost(slug, "missed-calls")).toBeNull();
  });

  it("sorts by topic and turns pages", async () => {
    const a = await agency();
    for (let i = 0; i < 12; i++) await post(a, { title: `Post number ${i}`, topic: i % 4 ? "Calls" : "Reviews" }, new Date(Date.now() - (i + 1) * 86400_000).toISOString());
    const { slug } = await blogOf(a);
    const first = (await publicBlog(slug))!;
    expect([first.posts.length, first.pages, first.topics]).toEqual([10, 2, ["Calls", "Reviews"]]);
    expect((await publicBlog(slug, { page: 2 }))!.posts.map((p) => p.title)).toEqual(["Post number 10", "Post number 11"]);
    expect((await publicBlog(slug, { topic: "Reviews" }))!.posts).toHaveLength(3);
    for (const page of [99, -3, Number.NaN, Infinity]) expect((await publicBlog(slug, { page }))!.posts.length).toBeGreaterThan(0);
    expect((await publicBlog(slug, { topic: "'; drop table x" }))!.topic).toBeNull();
    expect((await publicPost(slug, "post-number-0"))!).toMatchObject({ more: [{ topic: "Reviews" }, { topic: "Reviews" }, { topic: "Calls" }] });
  });

  it("puts a form, a page or a booking button after posts, only while it's switched on", async () => {
    const a = await agency();
    const p = await post(a);
    const form = await savePage.orThrow(a.actor, { kind: "form", name: "Ask us", blocks: [], form: startForm("Acme", { fields: [newField("name", "name1"), newField("email", "mail1")] }), style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "", listId: "", ownerId: "" });
    const { slug } = await settings(a, { next: `page:${form.id}`, nextTitle: "Want a hand?" });
    const next = async () => ((await publicPost(slug, p.slug)) as { next: unknown }).next;
    expect(await next()).toBeNull();
    await setPageLive.orThrow(a.actor, { id: form.id, live: true });
    expect(await next()).toMatchObject({ kind: "form", title: "Want a hand?", form: { slug: form.slug } });
    await submitPage(form.slug, { answers: { name1: "Rita Reader", mail1: `rita${rnd()}@x.test` }, from: { source: "Blog", campaign: "How many calls do you miss?" } });
    expect((await systemDb().select().from(outboundSubmissions).where(eq(outboundSubmissions.pageId, form.id)))[0].from).toEqual({ source: "Blog", campaign: "How many calls do you miss?" });
    const type = await saveBookingType.orThrow(a.actor, { name: "Intro", minutes: 30, how: "phone", hostIds: [a.owner.id], hours: OFFICE_HOURS } as never);
    await settings(a, { next: `book:${type.id}` });
    expect(await next()).toMatchObject({ kind: "link", href: `/b/${type.slug}`, button: "Pick a time" });
    const other = await agency();
    await expect(settings(other, { next: `book:${type.id}` })).rejects.toThrow(/not found/i);
    await expect(settings(other, { next: `page:${form.id}` })).rejects.toThrow(/not found/i);
    await expect(settings(other, { slug })).rejects.toThrow(/taken/);
  });

  it("keeps the pictures a post uses, and takes only this business's own", async () => {
    const [a, b] = [await agency(), await agency()];
    const own = await addPageImage.orThrow(a.actor, { dataUrl: PNG });
    const inside = await addPageImage.orThrow(a.actor, { dataUrl: PNG });
    const spare = await addPageImage.orThrow(a.actor, { dataUrl: PNG });
    await save(a, { coverId: own.id, body: `Look:\n\n${pictureLine(inside.id.toUpperCase(), "Van")}` });
    await systemDb().update(outboundImages).set({ createdAt: new Date(Date.now() - 3 * 86400_000) }).where(eq(outboundImages.organizationId, a.organizationId));
    await addPageImage.orThrow(a.actor, { dataUrl: PNG });
    const left = (await systemDb().select({ id: outboundImages.id }).from(outboundImages).where(eq(outboundImages.organizationId, a.organizationId))).map((x) => x.id);
    expect(left).toEqual(expect.arrayContaining([own.id, inside.id]));
    expect(left).not.toContain(spare.id);
    await expect(save(b, { coverId: own.id })).rejects.toThrow(/not found/i);
    await expect(save(b, { body: `Look:\n\n${pictureLine(inside.id, "Van")}` })).rejects.toThrow(/not found/i);
  });

  it("is only for the agency, and only its own people", async () => {
    const [a, b] = [await agency(), await agency()];
    const p = await post(a);
    const { slug } = await blogOf(a);
    await expect(save(b, { id: p.id })).rejects.toThrow(/not found/i);
    await expect(postDetail(b.actor, p.id)).rejects.toThrow(/not found/i);
    await expect(publishPost.orThrow(b.actor, { id: p.id, at: null })).rejects.toThrow(/not found/i);
    await expect(deletePost.orThrow(b.actor, { id: p.id })).rejects.toThrow(/not found/i);
    const washer = await createOrgWithOwner(`Washer ${rnd()}`);
    await expect(blogHome(washer.actor)).rejects.toThrow();
    await expect(savePost.orThrow(washer.actor, { title: "Hi there", summary: "", body: "x", coverId: "", coverAlt: "", topic: "", author: "" })).rejects.toThrow();
    const tech = await addMember(a.actor, "technician", "Tim Tech");
    await expect(savePost.orThrow(tech.actor, { title: "Hi there", summary: "", body: "x", coverId: "", coverAlt: "", topic: "", author: "" })).rejects.toThrow();
    // A business that stops being the agency has no public blog either.
    await systemDb().update(organizations).set({ billingStatus: "trialing" }).where(eq(organizations.id, a.organizationId));
    expect(await publicBlog(slug)).toBeNull();
    expect(await publicPost(slug, p.slug)).toBeNull();
    expect(await blogFeed(slug)).toBeNull();
    expect((await liveBlogs()).map((b) => b.slug)).not.toContain(slug);
  });

  it("two people saving at once don't get the same address", async () => {
    const a = await agency();
    const all = await Promise.all(Array.from({ length: 6 }, () => save(a)));
    expect(new Set(all.map((p) => p.slug)).size).toBe(6);
  });
});
