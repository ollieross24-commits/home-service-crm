import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("see where a page's visitors come from and how far they get", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Nora Number", email: "nora@number.test", password: "numbers-pass-123" }, "Harbour Numbers");
  await page.goto("/outbound/pages/new?from=review");
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Free website review");
  await page.getByLabel("Address", { exact: true }).fill("numbers-review");
  await page.getByRole("switch", { name: "Live" }).click();
  await expect(page.getByText("It's live", { exact: true })).toBeVisible();
  await page.waitForURL(/pages\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop()!;
  await page.goto(`/outbound/pages/${id}/numbers`);
  await expect(page.getByText("Nobody has been here in this time.").first()).toBeVisible();
  await shot(page, "numbers-empty");

  // A phone that taps a link on Facebook, fills in one question and leaves.
  const phone = await browser.newContext({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605 Mobile/15E148 Safari/604", viewport: { width: 390, height: 800 } });
  const a = await phone.newPage();
  await a.goto("/l/numbers-review?fbclid=abc");
  await a.getByLabel(/^Your name/).fill("Gail");
  const count = async () => (await db`select source, phone, views, starts from outbound_page_sources where organization_id = ${org} order by source, phone`).map((r) => [r.source, r.phone, r.views, r.starts]);
  await expect.poll(count).toEqual([["Facebook", true, 1, 1]]);
  await a.getByLabel(/^Your name/).fill("Gail Guest");
  await phone.close();
  // A computer coming from Google that sends it in.
  const desk = await browser.newContext({ userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/140 Safari/537.36" });
  const b = await desk.newPage();
  const errors: string[] = [];
  b.on("pageerror", (e) => errors.push(e.message));
  await b.goto("/l/numbers-review", { referer: "https://www.google.ca/" });
  await b.getByLabel(/^Your name/).fill("Ben Buyer");
  await b.getByLabel("Business name").fill("Ben's Boilers");
  await b.getByLabel(/^Email/).fill("ben@boilers.test");
  await b.getByRole("button", { name: "Send me my review" }).click();
  await expect(b.getByText("Your review is on its way")).toBeVisible();
  expect(errors).toEqual([]);
  await expect.poll(count).toEqual([["Facebook", true, 1, 1], ["Google", false, 1, 1]]);
  const [s] = await db`select via, phone from outbound_submissions where organization_id = ${org}`;
  expect([s.via, s.phone]).toEqual(["Google", false]);
  await desk.close();

  // A month like a real one: mostly phones from Facebook, a few from the flyer, and one who became a client.
  await db`insert into outbound_page_days (organization_id, page_id, day, views) select ${org}, ${id}, current_date - i, (18 + 14 * abs(sin(i * 0.9)) + (30 - i % 30) * 0.6)::int from generate_series(1, 58) i`;
  await db`insert into outbound_page_sources (organization_id, page_id, day, source, phone, views, starts)
    select ${org}, ${id}, current_date - i, x.source, x.phone, x.views, x.starts from generate_series(1, 28) i, (values ('Facebook', true, 14, 2), ('Facebook', false, 3, 1), ('Google', false, 6, 1), ('Google', true, 5, 1), ('Flyer', true, 2, 1), ('Direct or unknown', false, 2, 0)) x(source, phone, views, starts)`;
  await db`insert into outbound_page_sources (organization_id, page_id, day, source, phone, views, starts) values (${org}, ${id}, current_date - 3, 'prince-edward-island-contractors-forum.test', false, 4, 0)`;
  const people = await db`insert into outbound_prospects (organization_id, company, email) select ${org}, 'Company ' || i, 'c' || i || '@numbers.test' from generate_series(1, 38) i returning id`;
  for (const [i, p] of people.entries()) {
    await db`insert into outbound_submissions (organization_id, page_id, prospect_id, answers, via, phone, created_at) values (${org}, ${id}, ${p.id}, '[]'::jsonb, ${i % 5 === 0 ? "Flyer" : i % 2 ? "Google" : "Facebook"}, ${i % 6 === 0}, now() - make_interval(days => ${(i % 27) + 1}))`;
    if (i < 9) await db`insert into outbound_bookings (organization_id, prospect_id, title, starts_at, ends_at) values (${org}, ${p.id}, 'Talk', now() + make_interval(days => ${i + 1}), now() + make_interval(days => ${i + 1}, hours => 1))`;
  }
  await page.reload();
  await expect(page.getByRole("button", { name: /^Visits/ })).toHaveAttribute("aria-pressed", "true");
  const came = page.locator("table").filter({ hasText: "Source" });
  await expect(came.getByRole("row", { name: /^Facebook/ })).toContainText("477");
  await expect(came.getByRole("row", { name: /^Flyer/ })).toContainText("56");
  await expect(page.getByText(/People on a phone fill it in far less often/)).toBeVisible();
  await expect(page.getByText("Had a meeting")).toBeVisible();
  await shot(page, "numbers");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByLabel("Make a link you can recognize").fill("Spring flyer & truck");
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByText("Link copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/l\/numbers-review\?utm_source=Spring%20flyer%20%26%20truck$/);
  if (process.env.SHOTS) {
    for (const [w, h] of [[1280, 1700], [390, 2700]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${process.env.SHOTS}/numbers-tall-${w}.png` });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  await page.getByRole("button", { name: /^Filled in/ }).click();
  await expect(page.getByRole("group", { name: /^Filled in/ })).toBeVisible();
  await page.getByLabel("Days").selectOption({ label: "Last 7 days" });
  await expect(page).toHaveURL(/days=7/);
  await expect(came.getByRole("row", { name: /^Flyer/ })).toContainText("12");
  await shot(page, "numbers-week");

  await page.goto("/outbound/pages");
  await shot(page, "numbers-list");
  await page.getByRole("link", { name: /visits to Free website review/ }).click();
  await expect(page.getByRole("heading", { name: "Free website review" })).toBeVisible();
});
