import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("write a post from an outline, put it out, and a reader fills in the form under it", async ({ page, browser }) => {
  test.setTimeout(200_000);
  const org = await signUpAgency(page, { name: "Bea Blogger", email: "bea@blogger.test", password: "blogger-pass-123" }, "Harbour Growth");
  // A form that's already made and switched on.
  await db`insert into outbound_pages (organization_id, kind, name, slug, live, style, form) values (${org}, 'form', 'Ask us', 'ask-us-blog', true, ${db.json({ look: "light", type: "slab", accent: "#0f5e6b" })}, ${db.json({ fields: [{ id: "name1", kind: "name", label: "Your name", required: true, options: [], saveTo: "" }, { id: "mail1", kind: "email", label: "Email", required: true, options: [], saveTo: "" }], button: "Send it", consent: "", after: "thanks", thanksTitle: "Thanks, we'll write back", thanksBody: "", nextPageId: "", bookingId: "", url: "" })})`;

  await page.goto("/outbound/blog");
  await expect(page.getByText("No posts yet")).toBeVisible();
  await shot(page, "blog-empty");
  // Any real picture will do, and this one is at hand.
  const picture = await page.screenshot({ clip: { x: 0, y: 60, width: 1200, height: 675 } });
  await page.getByRole("button", { name: "Change" }).click();
  await page.getByLabel("Name", { exact: false }).first().fill("The Missed Call");
  await page.getByLabel("What it's about").fill("Short answers for owners who would rather be on a job than on the phone.");
  await page.getByLabel("What comes after each post").selectOption({ label: "Ask us" });
  await page.getByLabel("Heading above it").fill("Want us to count yours?");
  await page.getByLabel("A line under the heading").fill("Send us your name. We'll go through last week's calls with you.");
  await shot(page, "blog-settings");
  await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("After each post: Ask us.")).toBeVisible();

  await page.getByRole("link", { name: "Answer a question you always get" }).click();
  await expect(page.getByText("Before it can go out")).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish" })).toBeDisabled();
  await page.getByLabel("Title", { exact: false }).first().fill("How many calls does a roofer miss in a week?");
  const box = page.getByLabel("Post", { exact: true });
  await box.fill("More than most owners guess. One week of the call log is enough to find out.\n\nWhat to count\nEvery missed call\nEvery call you returned within ten minutes\n\nThe ones you returned late are the ones that went to somebody else.");
  // The buttons put the marks in.
  const pick = (from: string, to = from) => box.evaluate((el: HTMLTextAreaElement, [a, b]) => { el.focus(); el.setSelectionRange(el.value.indexOf(a), el.value.indexOf(b) + b.length); }, [from, to]);
  await pick("What to count");
  await page.getByRole("button", { name: "Heading", exact: true }).click();
  await pick("Every missed call", "within ten minutes");
  await page.getByRole("button", { name: "Numbered list" }).click();
  await pick("went to somebody else");
  await page.getByRole("button", { name: "Bold" }).click();
  await expect(box).toHaveValue(/# What to count\n1\. Every missed call\n2\. Every call you returned within ten minutes\n[\s\S]*\*\*went to somebody else\*\*/);
  await box.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
  await page.getByRole("button", { name: "Picture in the post" }).click();
  await page.getByRole("dialog").getByLabel("New picture").setInputFiles({ name: "log.png", mimeType: "image/png", buffer: picture });
  await expect(page.getByText("Say what's in each picture, for people who can't see it.")).toBeVisible();
  // What it asks for is already selected, so typing replaces it.
  await page.keyboard.type("A call log with nine missed calls");
  await expect(box).toHaveValue(/!\[A call log with nine missed calls\]\(picture:/);
  const preview = page.getByRole("region", { name: "The post as visitors see it" });
  await expect(preview.getByRole("img", { name: "A call log with nine missed calls", includeHidden: true })).toBeAttached();
  await page.locator('fieldset input[type="file"]').setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: picture });
  await page.getByLabel("What's in the picture").fill("A desk with a call log on the screen");
  await shot(page, "blog-editor");
  await page.getByRole("button", { name: "Publish" }).click();
  await shot(page, "blog-publish");
  await page.getByRole("dialog").getByRole("button", { name: "Put it out" }).click();
  await expect(page.getByText("It's out", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Out since/)).toBeVisible();
  await db`insert into outbound_posts (organization_id, title, slug, body, topic, author, published_at) values
    (${org}, 'What a text back is worth', 'what-a-text-back-is-worth', 'A caller who gets a text within a minute mostly waits for you.', 'Questions', 'Bea Blogger', now() - interval '9 days'),
    (${org}, 'Three things to check before you pay for ads', 'before-you-pay-for-ads', 'Ads only work when somebody picks up. Check these first.', 'Checklists', 'Bea Blogger', now() - interval '20 days'),
    (${org}, 'Next month''s news', 'next-months-news', 'Not yet.', 'Questions', 'Bea Blogger', now() + interval '20 days')`;

  const [{ slug }] = await db`select slug from outbound_blogs where organization_id = ${org}`;
  const ctx = await browser.newContext({ userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/140 Safari/537.36" });
  const g = await ctx.newPage();
  await g.goto(`/blog/${slug}`);
  await expect(g.getByRole("heading", { name: "The Missed Call" })).toBeVisible();
  await expect(g.getByText("Next month's news")).toBeHidden();
  await shot(g, "blog-home");
  await g.getByRole("link", { name: "Checklists" }).click();
  await expect(g.getByRole("link", { name: "What a text back is worth" })).toBeHidden();
  await g.getByRole("link", { name: "Everything" }).click();
  await g.getByRole("link", { name: "How many calls does a roofer miss in a week?" }).click();
  await expect(g.getByRole("heading", { level: 1 })).toHaveText("How many calls does a roofer miss in a week?");
  await expect(g.getByRole("heading", { name: "What to count" })).toBeVisible();
  await shot(g, "blog-post");
  const about = JSON.parse((await g.locator('script[type="application/ld+json"]').textContent())!);
  expect(about).toMatchObject({ "@type": "BlogPosting", headline: "How many calls does a roofer miss in a week?", author: { name: "Bea Blogger" } });
  await expect(g.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`/blog/${slug}/how-many-calls-does-a-roofer-miss-in-a-week$`));
  await g.getByLabel("Your name").fill("Rory Roofer");
  await g.getByLabel("Email").fill("rory@roofs.test");
  await g.getByRole("button", { name: "Send it" }).click();
  await expect(g.getByText("Thanks, we'll write back")).toBeVisible();
  expect((await db`select came_from from outbound_submissions where organization_id = ${org}`)[0].came_from).toMatchObject({ source: "Blog", campaign: "How many calls does a roofer miss in a week?" });
  expect((await g.request.get(`/blog/${slug}/next-months-news`)).status()).toBe(404);
  const feed = await g.request.get(`/blog/${slug}/feed.xml`);
  expect(feed.headers()["content-type"]).toContain("rss+xml");
  expect(await feed.text()).toContain("What a text back is worth");
  expect((await (await g.request.get(`/blog/${slug}/posts.xml`)).text()).match(/<url>/g)).toHaveLength(4);

  expect(await (await g.request.get("/robots.txt")).text()).toContain(`/blog/${slug}/posts.xml`);

  // The address changes, and the old link still leads there.
  await page.getByLabel("Address").fill("missed-calls");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();
  await g.goto(`/blog/${slug}/how-many-calls-does-a-roofer-miss-in-a-week`);
  await expect(g).toHaveURL(new RegExp(`/blog/${slug}/missed-calls$`));
  await ctx.close();

  await page.goto("/outbound/blog");
  await expect(page.getByRole("row", { name: /How many calls does a roofer miss/ }).getByText("Out", { exact: true })).toBeVisible();
  await shot(page, "blog-list");
});
