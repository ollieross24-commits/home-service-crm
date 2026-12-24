import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("an app sends someone in, a workflow picks them up, and people can be sent on", async ({ page, request }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Abe Apps", email: "abe@apps.test", password: "connect-pass-123" }, "Lighthouse Leads");
  await page.goto("/outbound/apps");
  await expect(page.getByText("Nothing connected")).toHaveCount(2);
  await shot(page, "app-empty");
  await page.getByRole("button", { name: "Add a source" }).click();
  await page.getByLabel("Name").fill("Facebook ads");
  await page.getByLabel("Tag them").fill("ad lead");
  await page.getByRole("switch", { name: "These people asked to hear from you" }).click();
  await shot(page, "app-source");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const url = await page.getByRole("textbox", { name: "Address" }).inputValue();
  expect(url).toMatch(/\/api\/apps\/in\/[\w-]{22}\.[\w-]{32}$/);
  await shot(page, "app-address");
  await page.getByRole("button", { name: "Done" }).click();

  await page.goto("/outbound/workflows");
  await page.getByRole("link", { name: "Call ad leads first" }).click();
  await page.getByLabel("App", { exact: true }).selectOption({ label: "Facebook ads" });
  await page.getByRole("switch", { name: "Workflow on" }).click();
  await expect(page.getByText("Workflow on", { exact: true })).toBeVisible();

  const path = new URL(url).pathname;
  expect((await request.post(path, { data: { full_name: "Gail Guest", email: "gail@gutters.test", phone_number: "902-555-0123", company_name: "Gail's Gutters", "Number of trucks": "3" } })).status()).toBe(200);
  expect((await request.post(path, { data: { full_name: "No contact" } })).status()).toBe(400);
  expect((await request.post(path.slice(0, -1), { data: { email: "x@x.test" } })).status()).toBe(404);
  await expect.poll(async () => (await db`select count(*)::int as n from outbound_workflow_runs where organization_id = ${org} and waiting`)[0].n, { timeout: 30_000 }).toBe(1);

  await page.goto("/outbound/apps");
  await expect(page.getByText(/1 came in, last .* tagged ad lead/)).toBeVisible();
  await expect(page.getByText("Last try failed. Send at least an email or a phone number.")).toBeVisible();
  await page.getByRole("button", { name: "Add a destination" }).click();
  await page.getByLabel("Name").fill("Lead spreadsheet");
  await page.getByLabel("Webhook address").fill("https://example.com/hook");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/It starts with https:\/\/hook\./)).toBeVisible();
  await page.getByLabel("Webhook address").fill("https://hook.eu2.make.com/abcdefghijklmnopqrst");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Lead spreadsheet")).toBeVisible();
  await shot(page, "app-list");

  await page.goto("/outbound/workflows/new");
  await page.getByRole("button", { name: "Add a step", exact: true }).click();
  await page.getByRole("menuitem", { name: "Send to Make or Zapier" }).click();
  await page.getByLabel("App", { exact: true }).selectOption({ label: "Lead spreadsheet" });
  await shot(page, "app-step");
  await page.getByRole("button", { name: "Send to Make or Zapier", exact: true }).click();
  await expect(page.getByRole("button", { name: "Send to Lead spreadsheet" })).toBeVisible();

  await page.goto("/outbound/prospects");
  await page.getByRole("link", { name: "Gail's Gutters" }).first().click();
  await expect(page.getByText("Came in from Facebook ads")).toBeVisible();
  await expect(page.getByText(/Number of trucks: 3/)).toBeVisible();
  await shot(page, "app-prospect");
});

test("try two versions of a landing page and keep the better one", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Tess Split", email: "tess@split.test", password: "splitting-pass-123" }, "Two Tides Marketing");
  await page.goto("/outbound/pages/new?from=website_review");
  if (!(await page.getByRole("button", { name: /^Opening/ }).isVisible())) {
    await page.goto("/outbound/pages");
    await page.getByRole("link", { name: "Free website review" }).click();
  }
  await page.getByRole("button", { name: /^Opening/ }).click();
  await page.getByLabel("Headline", { exact: true }).fill("The first headline");
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Address", { exact: true }).fill("two-tides");
  await page.getByRole("switch", { name: "Live" }).click();
  await expect(page.getByText("It's live", { exact: true })).toBeVisible();
  await page.waitForURL(/pages\/[0-9a-f-]{36}$/);
  const home = page.url();
  await page.getByRole("tab", { name: "Test" }).click();
  await shot(page, "split-start");
  await page.getByRole("button", { name: "Make version B" }).click();
  await expect(page.getByText(/^This is version B of/)).toBeVisible();
  await page.getByRole("button", { name: /^Opening/ }).click();
  await page.getByLabel("Headline", { exact: true }).fill("The second headline");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  await shot(page, "split-b");
  await page.goto(home);
  await page.getByRole("tab", { name: "Test" }).click();
  await page.getByRole("button", { name: "Start the test" }).click();
  await expect(page.getByText(/^Too early to say/)).toBeVisible();

  const seen = new Set<string>();
  for (let i = 0; i < 24 && seen.size < 2; i++) {
    const ctx = await browser.newContext({ userAgent: `Mozilla/5.0 (Visitor ${i}) Safari/605.1.15` });
    const g = await ctx.newPage();
    await g.goto("/l/two-tides");
    const h = (await g.getByRole("heading", { level: 1 }).textContent())!;
    if (h === "The second headline" && !seen.has(h)) {
      await g.getByLabel(/^Your name/).fill("Bea Second");
      await g.getByLabel(/^Email/).fill("bea@second.test");
      await g.getByRole("button", { name: "Send me my review" }).click();
      await expect(g.getByText("Your review is on its way")).toBeVisible();
    }
    seen.add(h);
    await ctx.close();
  }
  expect([...seen].sort()).toEqual(["The first headline", "The second headline"]);
  await expect.poll(async () => (await db`select (views_a > 0 and views_b > 0) as ok from outbound_page_tests where organization_id = ${org}`)[0].ok).toBe(true);

  await db`update outbound_page_tests set views_a = 412, views_b = 398 where organization_id = ${org}`;
  const [t] = await db`select id, page_id from outbound_page_tests where organization_id = ${org}`;
  await db`insert into outbound_submissions (organization_id, page_id, answers, test_id, side) select ${org}, ${t.page_id}, '[]'::jsonb, ${t.id}, case when n <= 14 then 'a' else 'b' end from generate_series(1, 51) n`;
  await page.goto(home);
  await page.getByRole("tab", { name: "Test" }).click();
  await expect(page.getByText("Version B brings in more answers, and it's unlikely to be luck.")).toBeVisible();
  await shot(page, "split-result");
  await page.getByRole("button", { name: "Keep version B" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Keep version B" }).click();
  await expect(page.getByText("Kept version B", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Earlier tests" })).toBeVisible();
  await page.goto("/l/two-tides");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The second headline");
  await page.goto("/outbound/pages");
  await expect(page.getByText("Free website review, not kept")).toBeVisible();
});
