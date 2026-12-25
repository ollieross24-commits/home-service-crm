import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("the history says who changed what, and can be narrowed down", async ({ page }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Hugo History", email: "hugo@history.test", password: "history-pass-1234" }, "History Agency");
  const [cleo] = await db`insert into "user" (name, email, email_verified) values ('Cleo Park', 'cleo@history.test', true) returning id`;
  await db`insert into memberships (organization_id, user_id, role_id, status) select ${org}, ${cleo.id}, id, 'active' from roles where organization_id = ${org} and key = 'admin'`;
  const as = (id: string, fn: (q: typeof db) => Promise<unknown>) => db.begin(async (q) => { await q`select set_config('app.user_id', ${id}, true)`; await fn(q as unknown as typeof db); });

  const [jane] = await db`insert into customers (organization_id, type, display_name, first_name, last_name, email) values (${org}, 'residential', 'Jane Smith', 'Jane', 'Smith', 'jane@old.test') returning id`;
  await as(cleo.id, (q) => q`update customers set email = 'jane@new.test', phone = '9025550123', tags = array['vip'] where id = ${jane.id}`);
  await as(cleo.id, (q) => q`insert into outbound_prospects (organization_id, company) select ${org}, 'Roofer ' || i from generate_series(1, 140) i`);
  await as(cleo.id, (q) => q`update roles set permissions = array_remove(permissions, 'reports.view') where organization_id = ${org} and key = 'office'`);
  await as(cleo.id, (q) => q`insert into invoices (organization_id, number, customer_id, status, subtotal_cents, total_cents, public_token) values (${org}, 1042, ${jane.id}, 'draft', 25000, 25000, 'tok-history')`);
  await as(cleo.id, (q) => q`update invoices set status = 'void', voided_at = now(), void_reason = 'Sent to the wrong house' where organization_id = ${org}`);

  // Something done on the screens themselves.
  await page.goto("/settings/taxes");
  await page.goto("/outbound/prospects");
  const [file] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => { location.href = "/api/export/prospects"; })]);
  expect(file.suggestedFilename()).toMatch(/^prospects-/);

  await page.goto("/settings/audit");
  await expect(page.getByRole("heading", { name: "Change history" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  const list = page.getByRole("listitem");
  await expect(list.filter({ hasText: "Hugo History downloaded 140 prospects" })).toBeVisible();
  await expect(list.filter({ hasText: "Cleo Park added 140 prospects" }).first()).toContainText("and 137 more");
  const mail = list.filter({ hasText: "Cleo Park changed customer Jane Smith" }).first();
  await expect(mail).toContainText("Email from jane@old.test to jane@new.test");
  await expect(mail).toContainText("Tags added vip");
  await expect(list.filter({ hasText: "changed role Office" }).first()).toContainText("removed View reports");
  await expect(list.filter({ hasText: "changed invoice 1042" }).first()).toContainText("Reason set to Sent to the wrong house");
  await shot(page, "history-all");

  await page.getByLabel("Who").selectOption({ label: "Hugo History" });
  await expect(page).toHaveURL(/who=/);
  await expect(page.getByText("Cleo Park added")).toHaveCount(0);
  await page.getByLabel("Who").selectOption({ label: "Cleo Park" });
  await page.getByLabel("About").selectOption({ label: "Money" });
  await expect(page.getByText(/customer Jane Smith/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "1042" }).first()).toHaveAttribute("href", /\/invoices\//);
  await shot(page, "history-money");
  await page.getByLabel("What happened").selectOption({ label: "Downloaded" });
  await expect(page.getByText("Nothing matches")).toBeVisible();
  await shot(page, "history-none");
  await page.getByRole("link", { name: "Clear the filters" }).click();
  await expect(mail).toBeVisible();

  // From the customer: everything that happened to her, also by itself.
  await page.goto(`/customers/${jane.id}`);
  await page.getByRole("button", { name: "More actions" }).click();
  await shot(page, "history-menu");
  await page.getByRole("menuitem", { name: "Change history" }).click();
  await expect(page.getByRole("heading", { name: "All changes to customer Jane Smith" })).toBeVisible();
  await expect(list.filter({ hasText: "was added automatically" })).toBeVisible();
  await shot(page, "history-one");
  await page.getByRole("link", { name: "Whole history" }).click();
  await expect(page.getByRole("heading", { name: "Change history" })).toBeVisible();
});
