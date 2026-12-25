import { expect, test } from "@playwright/test";
import { addDays, format } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("a renewal date starts one by itself, fills in a detail, and splits people", async ({ page }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Tia Clock", email: "tia@clock.test", password: "clock-pass-123" }, "Clock Agency");
  // Nine in the morning has to have passed where the business is, whatever time this test runs.
  const tz = ["America/Toronto", "Europe/London", "Asia/Tokyo", "Pacific/Auckland", "Pacific/Honolulu"].find((z) => new TZDate(Date.now(), z).getHours() >= 10)!;
  await db`update organizations set timezone = ${tz} where id = ${org}`;
  await db`insert into outbound_fields (organization_id, key, label, type, sort_order) values (${org}, 'renewal', 'Renewal date', 'date', 0)`;
  const due = format(addDays(new TZDate(Date.now(), tz), 30), "yyyy-MM-dd");
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, phone, custom) values (${org}, 'Harbour Roofing', 'Dana Smith', '9025550177', ${db.json({ renewal: `${Number(due.slice(0, 4)) - 1}${due.slice(4)}` })}) returning id`;
  await db`insert into outbound_prospects (organization_id, company, phone) values (${org}, 'Shore Plumbing', '9025550178')`;

  await page.goto("/outbound/workflows");
  await page.getByRole("link", { name: "Renewal coming up" }).click();
  await expect(page.getByText("Choose which date starts it")).toBeVisible();
  await page.getByLabel("Date", { exact: true }).selectOption({ label: "Renewal date" });
  await expect(page.getByText("Choose which date starts it")).toBeHidden();
  await expect(page.getByLabel("How many days")).toHaveValue("30");
  await expect(page.getByRole("switch", { name: "Allow repeats" })).toBeDisabled();
  await expect(page.getByRole("switch", { name: "Allow repeats" })).toBeChecked();

  // Change the days it waits for, then take that step and the email out so the test can run at any hour.
  await page.getByRole("button", { name: /^Wait for Mon to Fri, 9 AM to 5 PM/ }).click();
  await page.getByRole("button", { name: "Sat", exact: true }).click();
  await shot(page, "wf-window");
  await page.getByRole("button", { name: "Wait for a good time", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Wait for Mon to Sat, 9 AM to 5 PM/ })).toBeVisible();
  for (const n of [3, 2]) {
    await page.getByRole("button", { name: new RegExp(`Change step ${n}`) }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
  }

  const add = async (name: string, inside = page.getByRole("main")) => {
    await inside.getByRole("button", { name: "Add a step", exact: true }).last().click();
    await page.getByRole("menuitem", { name }).click();
  };
  await add("Fill in a detail");
  await page.getByLabel("What to fill in").selectOption({ label: "Niche" });
  await page.getByLabel("With", { exact: true }).fill("Renewing");
  await add("Close their deal");
  await page.getByLabel("Why").fill("Up for renewal");
  await add("Split people by lot");
  const share = page.getByLabel("Group A gets this share, in percent");
  await share.fill("");
  await share.fill("25");
  await expect(page.getByRole("region", { name: "Group B, 75%" })).toBeVisible();
  for (const side of ["Group A, 25%", "Group B, 75%"]) {
    await add("Change tags", page.getByRole("region", { name: side }));
    await page.getByLabel("Add", { exact: true }).fill(side.slice(0, 7).toLowerCase());
    await page.getByRole("button", { name: "Change tags", exact: true }).click();
  }
  await shot(page, "wf-steps");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(/workflows\/[0-9a-f-]{36}/);
  await page.getByRole("switch", { name: "Workflow on" }).click();
  await expect(page.getByText("Workflow on", { exact: true })).toBeVisible();

  // Nobody adds anybody: the date does it.
  await expect
    .poll(async () => {
      await db`delete from rate_limit where key like '%heartbeat%'`;
      await page.reload();
      return (await db`select prospect_id, status from outbound_workflow_runs where organization_id = ${org}`).map((r) => `${r.prospect_id} ${r.status}`);
    }, { timeout: 30_000 })
    .toEqual([`${p.id} done`]);
  const [now] = await db`select niche, tags from outbound_prospects where id = ${p.id}`;
  expect(now.niche).toBe("Renewing");
  expect(["group a", "group b"]).toContain(now.tags[0]);
  await page.reload();
  await page.getByText("What was done").first().click();
  await expect(page.getByText("No open deal to close")).toBeVisible();
  await expect(page.getByText(/Went with group [AB]/)).toBeVisible();
  await shot(page, "wf-dated");

  await page.goto("/outbound/workflows");
  await expect(page.getByText("30 days before: Renewal date, every year")).toBeVisible();
  await page.getByRole("link", { name: "Deal gone quiet" }).click();
  await expect(page.getByLabel("Days without changing stage")).toHaveValue("7");
  await add("Start or stop another workflow");
  await page.getByLabel("Workflow", { exact: true }).selectOption({ label: "Renewal coming up" });
  await shot(page, "wf-quiet");
});
