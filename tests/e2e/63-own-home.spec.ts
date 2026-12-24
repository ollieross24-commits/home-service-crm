import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("somebody arranges their own Outbound home", async ({ page }) => {
  test.setTimeout(120_000);
  const org = await signUpAgency(page, { name: "Ada Arrange", email: "ada@arrange.test", password: "arrange-pass-123" }, "Arrange Agency");
  const [{ id: ada }] = await db`select id from "user" where email = 'ada@arrange.test'`;
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, city, tags) values (${org}, 'Aster Roofing', 'Sam Field', 'Souris', '{hot}') returning id`;
  await db`insert into outbound_prospects (organization_id, company, city, tags) values (${org}, 'Birch Plumbing', 'Souris', '{hot}')`;
  await db`insert into outbound_views (organization_id, name, rules) values (${org}, 'Hot in Souris', ${db.json([{ field: "tags", op: "has", value: "hot" }])})`;
  await db`insert into tasks (organization_id, title, due_at, assignee_id, entity_type, entity_id) values (${org}, 'Send the price list', now() - interval '1 hour', ${ada}, 'outbound_prospect', ${p.id})`;
  await db`insert into outbound_bookings (organization_id, prospect_id, host_id, title, starts_at, ends_at, how) values (${org}, ${p.id}, ${ada}, 'Intro call', now() + interval '1 day', now() + interval '1 day 30 minutes', 'video')`;

  await page.goto("/outbound");
  await expect(page.getByRole("heading", { name: "Your next meetings" })).toBeVisible();
  await shot(page, "home-usual");
  await page.getByRole("button", { name: "Done: Send the price list" }).click();
  await expect(page.getByRole("heading", { name: "Your to-dos" })).toHaveCount(0);

  await page.getByRole("button", { name: "Arrange", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: "How many are on Hot in Souris" }).check();
  await dialog.getByRole("checkbox", { name: "The team this week" }).uncheck();
  await dialog.getByRole("button", { name: "Move Dials, last 7 days up" }).click();
  await shot(page, "home-arrange");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "The team this week" })).toHaveCount(0);
  const titles = await page.getByRole("main").getByRole("heading").allTextContents();
  expect(titles.indexOf("Dials, last 7 days")).toBeLessThan(titles.indexOf("Callbacks"));
  await shot(page, "home-own");
  await page.getByRole("link", { name: /Hot in Souris/ }).click();
  await expect(page).toHaveURL(/view=/);
  await expect(page.getByRole("link", { name: "Birch Plumbing" })).toBeVisible();

  // It stays that way, and there's a way back.
  await page.goto("/outbound");
  await expect(page.getByRole("link", { name: /Hot in Souris/ })).toBeVisible();
  await page.getByRole("button", { name: "Arrange", exact: true }).click();
  await page.getByRole("button", { name: "Back to the usual" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "The team this week" })).toBeVisible();
});
