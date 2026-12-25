import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test("affiliates: start the program, someone asks to join, their link brings a client, pay them", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Avery Agency", email: "avery@affiliates.test", password: "affiliate-pass-123" }, "Harbourline Systems");
  await db`insert into client_plans (organization_id, name, price_cents, trial_days, slug, self_serve, includes) values (${org}, 'Growth', 19700, 14, 'growth-e2e', true, ${["Scheduling and invoices", "Review requests"]})`;
  await page.goto("/outbound/affiliates");
  await expect(page.getByRole("heading", { name: "Where links lead" })).toBeVisible();
  await expect(page.getByText("20% of their first 12 payments.")).toBeVisible();
  await page.getByRole("switch", { name: "Let people ask to join" }).click();
  await page.getByLabel("Welcome, shown at the top").fill("Know a contractor who still runs on paper? Send them to us.");
  await shot(page, "af-start");
  await page.getByRole("button", { name: "Start the program" }).click();
  await expect(page.getByText("Nobody yet")).toBeVisible();
  const [prog] = await db`select slug from affiliate_programs where organization_id = ${org}`;

  // Somebody asks to join, on a phone.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: "http://localhost:3100" });
  const v = await phone.newPage();
  await v.goto(`/affiliates/${prog.slug}`);
  await expect(v.getByRole("heading", { level: 1 })).toContainText("Send us clients and earn 20%");
  await v.getByRole("button", { name: "Ask to join" }).click();
  await expect(v.getByText("Enter your name")).toBeVisible();
  await expect(v.getByText("Tick the box to agree to the rules")).toBeVisible();
  await shot(v, "af-ask");
  await v.getByLabel("Your name").fill("Bea Bookkeeper");
  await v.getByLabel("Company").fill("Island Books");
  await v.getByLabel("Email").fill("bea@islandbooks.test");
  await v.getByLabel("Who would you tell about us?").fill("I do the books for about thirty contractors on the Island. Most of them still write invoices by hand.");
  await v.getByRole("checkbox").click();
  await v.getByRole("button", { name: "Ask to join" }).click();
  await expect(v.getByText("Thanks, we got it")).toBeVisible();

  await page.goto("/outbound/affiliates");
  await expect(page.getByText("Someone wants to join")).toBeVisible();
  await shot(page, "af-asking");
  await page.getByRole("button", { name: "Let them in" }).click();
  await page.waitForURL(/affiliates\/[0-9a-f-]{36}/);
  const portal = await page.getByRole("textbox", { name: "Private page" }).inputValue();
  const link = await page.getByRole("textbox", { name: "Growth" }).inputValue();
  expect(link).toMatch(/\/a\/bea-bookkeeper$/);

  // The link opens the plan and is remembered.
  await v.goto(new URL(link).pathname);
  await expect(v).toHaveURL(/\/join\/growth-e2e/);
  expect((await phone.cookies()).find((c) => c.name === "squall_via")).toMatchObject({ value: "bea-bookkeeper", httpOnly: true });
  expect((await v.goto("/a/nobody-here"))!.status()).toBe(404);

  // What clients paid. Stripe isn't connected here, so the payments are written in directly.
  const [bea] = await db`select id from affiliates where code = 'bea-bookkeeper'`;
  const client = async (name: string, status: string, day: string) => {
    const [o] = await db`insert into organizations (name, slug, billing_status, business_hours) select ${name}, ${`af-${name.toLowerCase().replace(/\W/g, "")}`}, ${status}, business_hours from organizations where id = ${org} returning id`;
    const [c] = await db`insert into client_accounts (organization_id, client_org_id, plan_name, price_cents, started_at) values (${org}, ${o.id}, 'Growth', 19700, now()) returning id`;
    const [r] = await db`insert into affiliate_referrals (organization_id, affiliate_id, client_account_id, terms, created_at) values (${org}, ${bea.id}, ${c.id}, ${{ kind: "percent", percent: 20, cents: 10000, payments: 12 } as never}, ${day}) returning id`;
    return r.id as string;
  };
  const [one, two] = [await client("Red Dirt Roofing", "active", "2026-10-02"), await client("Northumberland Windows", "trialing", "2026-12-18")];
  void two;
  for (const [i, d] of ["2026-10-16", "2026-11-16", "2026-12-16"].entries())
    await db`insert into affiliate_commissions (organization_id, affiliate_id, referral_id, invoice_id, paid_cents, gross_cents, full_cents, cents, earned_at, available_at) values (${org}, ${bea.id}, ${one}, ${`in_e2e_${i}`}, 19700, 22655, 3940, 3940, ${d}, ${new Date(Date.parse(d) + 30 * 86_400_000).toISOString()})`;

  await v.goto(new URL(portal).pathname);
  await expect(v.getByRole("heading", { name: "Bea Bookkeeper" })).toBeVisible();
  await expect(v.getByText("$78.80").first()).toBeVisible();
  await expect(v.getByText("Red Dirt")).toHaveCount(0);
  await v.getByLabel("How you get paid").fill("Interac to bea@islandbooks.test");
  await v.getByRole("button", { name: "Save" }).click();
  await expect(v.getByRole("button", { name: "Change" })).toBeVisible();
  await shot(v, "af-portal-phone");

  await page.reload();
  await expect(page.getByText("Interac to bea@islandbooks.test")).toBeVisible();
  await shot(page, "af-person");
  await page.getByRole("button", { name: "Pay $78.80" }).click();
  await expect(page.getByText(/They changed this on/)).toBeVisible();
  await page.getByLabel("Reference").fill("CA8812");
  await shot(page, "af-pay");
  await page.getByRole("button", { name: "Record payout" }).click();
  await expect(page.getByText("Payout recorded")).toBeVisible();
  await expect(page.getByText("Paid out", { exact: true }).first()).toBeVisible();

  await page.goto("/outbound/affiliates");
  await expect(page.getByText("You don't owe anyone right now.")).toBeVisible();
  await shot(page, "af-people");
  await page.goto("/outbound/affiliates?tab=payouts");
  await expect(page.getByText("CA8812")).toBeVisible();
  const csv = await page.request.get("/api/export/affiliate-payouts");
  expect(await csv.text()).toContain("Bea Bookkeeper");
  await shot(page, "af-payouts");

  await page.goto("/outbound/clients");
  await expect(page.getByText("Sent by Bea Bookkeeper").first()).toBeVisible();
  await page.getByRole("button", { name: "More for Red Dirt Roofing" }).click();
  await page.getByRole("menuitem", { name: "Who sent them" }).click();
  await page.getByLabel("Affiliate").selectOption({ label: "Nobody" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Credit taken off")).toBeVisible();

  // The same pages on a phone, and in the dark.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/outbound/affiliates");
  await shot(page, "af-people-phone");
  await page.goto(`/outbound/affiliates/${bea.id}`);
  await shot(page, "af-person-phone");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await shot(page, "af-person-dark");
});
