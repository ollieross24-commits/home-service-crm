import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("a bulk email and a workflow go to some people at a time", async ({ page }) => {
  test.setTimeout(150_000);
  const org = await signUpAgency(page, { name: "Bo Batches", email: "bo@batches.test", password: "batches-pass-123" }, "Batches Agency");
  await db`update organizations set email = 'bo@agency.test' where id = ${org}`;
  for (const n of ["Aster Roofing", "Birch Plumbing", "Cedar Electric", "Dune Paving", "Elm Heating"]) await db`insert into outbound_prospects (organization_id, company, contact_name, email, consent_basis, consent_note, consent_at) values (${org}, ${n}, 'Sam Field', ${`${n.split(" ")[0].toLowerCase()}@batches.test`}, 'express', 'Said yes on a call', now())`;
  await db`insert into outbound_workflows (organization_id, name, trigger, steps, enabled_at) values (${org}, 'Welcome', ${db.json({ type: "manual", value: "", rules: [] })}, ${db.json([{ id: "a", type: "tag", add: "welcomed", remove: "" }])}, now())`;

  await page.goto("/outbound/prospects");
  await page.getByLabel("Select this page").click();
  await page.getByLabel("What to change").selectOption("message");
  await expect(page.getByText("5 will get it")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Winter hello");
  await page.getByLabel("Subject", { exact: true }).fill("A quick hello");
  await page.getByLabel("Message", { exact: true }).fill("Hi, how is the season going?");
  await page.getByRole("checkbox", { name: "Send in batches" }).check();
  await page.getByRole("checkbox", { name: "Only Monday to Friday, 9 to 5" }).uncheck();
  const size = page.getByLabel("How many at a time");
  await size.fill("0");
  await expect(page.getByText("Choose between 1 and 1,000 people at a time.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send to 5 in batches" })).toBeDisabled();
  await size.fill("2");
  await expect(page.getByText(/3 batches\. The first goes right away, the last /)).toBeVisible();
  await page.getByText(/3 batches\./).scrollIntoViewIfNeeded();
  await shot(page, "batches-email");
  await page.getByRole("button", { name: "Send to 5 in batches" }).click();
  await expect(page.getByText("Sending to 2 now and the other 3 in batches")).toBeVisible();

  await page.goto("/outbound/messages");
  await expect(page.getByText(/next batch/)).toBeVisible();
  await page.getByRole("link", { name: /Winter hello/ }).click();
  await expect(page.getByText(/2 every hour\. The last ones go /)).toBeVisible();
  await shot(page, "batches-sent");
  await page.getByRole("button", { name: "Stop the rest" }).click();
  await expect(page.getByText("Stopped", { exact: true }).first()).toBeVisible();

  await page.goto("/outbound/prospects");
  await page.getByLabel("Select this page").click();
  await page.getByLabel("What to change").selectOption("workflow");
  await page.getByLabel("Workflow", { exact: true }).selectOption({ label: "Welcome" });
  await page.getByRole("checkbox", { name: "Start them in batches" }).check();
  await page.getByRole("checkbox", { name: "Only Monday to Friday, 9 to 5" }).uncheck();
  await page.getByLabel("How many at a time").fill("2");
  await page.getByLabel("How often").selectOption({ label: "day" });
  await shot(page, "batches-workflow");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("5 added, and 2 of them start now")).toBeVisible();
  await expect.poll(async () => (await db`select count(*)::int as n from outbound_prospects where organization_id = ${org} and 'welcomed' = any(tags)`)[0].n, { timeout: 20_000 }).toBe(2);
});
