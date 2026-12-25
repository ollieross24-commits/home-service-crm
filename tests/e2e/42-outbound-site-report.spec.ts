import { expect, test } from "@playwright/test";
import { readSite } from "../../src/lib/site-check";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

const OLD = `<title>Home</title><meta name="viewport" content="width=device-width"><p>${"We have looked after roofs on the Island since 1998. ".repeat(12)}</p><p>Call 902-555-0123</p><a href="/contact">Contact us</a>${'<img src="a.jpg">'.repeat(9)}<footer>&copy; 2019 Gail's Roofing</footer>`;

test("check a prospect's website, send them the report, and hear when they open it", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Rae Report", email: "rae@report.test", password: "report-pass-123" }, "Lighthouse Leads");
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, phone, email, city, timezone) values (${org}, ${"Gail's Roofing"}, 'Gail Guest', '9025550123', 'gail@roofing.test', 'Charlottetown', 'America/Halifax') returning id`;
  await page.goto(`/outbound/prospects/${p.id}`);
  const site = page.getByRole("textbox", { name: "Their website" });
  await site.fill("192.168.1.1");
  await page.getByRole("button", { name: "Check it" }).click();
  await expect(page.getByText(/That isn't a website address/).first()).toBeVisible();
  // This address can never exist, so the answer is the same on every machine.
  await site.fill("gailsroofing.invalid");
  await page.getByRole("button", { name: "Check it" }).click();
  await expect(page.getByText(/No website was found|didn't answer|took more than/).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();

  const result = readSite({ html: OLD, url: "http://gailsroofing.invalid/", ms: 2600, header: null }, "Charlottetown");
  await db`insert into outbound_site_checks (organization_id, prospect_id, url, result) values (${org}, ${p.id}, 'http://gailsroofing.invalid/', ${db.json(result as never)})`;
  await page.reload();
  await expect(page.getByText("Browsers call the site not secure")).toBeVisible();
  await expect(page.getByText(/Not opened yet/)).toBeVisible();
  await page.getByText("Browsers call the site not secure").scrollIntoViewIfNeeded();
  await shot(page, "report-prospect");
  const link = await page.getByRole("link", { name: "Open report" }).getAttribute("href");

  const guest = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  // A form on somebody's own site can lead here, so it has to open inside it.
  expect((await guest.goto(link!))!.headers()["content-security-policy"]).toContain("frame-ancestors *");
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText("How gailsroofing.invalid looks to a customer");
  await expect(guest.getByText("Your description would go here.")).toBeVisible();
  await expect(guest.getByText('The title only says "Home"')).toBeVisible();
  await shot(guest, "report-public");
  await expect.poll(async () => (await db`select opens from outbound_site_checks where prospect_id = ${p.id} and result is not null`)[0].opens, { timeout: 20_000 }).toBeGreaterThan(0);
  await page.reload();
  await expect(page.getByText(/They opened it/)).toBeVisible();
  await expect(page.getByText("Opened their website report")).toBeVisible();

  await page.goto("/outbound/dialer");
  await expect(page.getByText("From their website")).toBeVisible();
  await shot(page, "report-dialer");

  await page.goto("/outbound/workflows/new");
  await page.getByRole("button", { name: "Add a step", exact: true }).click();
  await page.getByRole("menuitem", { name: "Check their website" }).click();
  await shot(page, "report-workflow");

  // The version for visitors.
  await page.goto("/outbound/pages");
  await page.getByRole("link", { name: "Instant website report" }).click();
  await page.waitForURL(/\/outbound\/pages\/[^/]+$|from=report/);
  await expect(page.getByText("Look at your website the way a homeowner does").first()).toBeVisible();
  await shot(page, "report-page");
});
