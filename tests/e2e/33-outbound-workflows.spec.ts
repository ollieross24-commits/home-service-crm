import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("start from a ready-made workflow, change it, turn it on, and watch it run", async ({ page }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Wes Flow", email: "wes@flow.test", password: "workflow-pass-123" }, "Flow Agency");
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, phone, email) values (${org}, 'Harbour Roofing', 'Dana Smith', '9025550177', 'dana@harbour.test') returning id`;
  await db`insert into outbound_prospects (organization_id, company, phone) values (${org}, 'Shore Plumbing', '9025550178')`;

  await page.goto("/outbound/workflows");
  await expect(page.getByText("None yet")).toBeVisible();
  await shot(page, "wf-list");
  await page.getByRole("link", { name: "Answer a new lead" }).click();
  await expect(page.getByRole("heading", { name: "Answer a new lead" })).toBeVisible();
  await page.getByLabel("Start when").selectOption("manual");
  await page.getByRole("button", { name: /^Text: Hi/ }).click();
  await shot(page, "wf-builder");
  await page.getByRole("button", { name: "Send a text", exact: true }).click();

  // A new check at the end, with a step on one side.
  await page.getByRole("button", { name: "Add a step", exact: true }).last().click();
  await page.getByRole("menuitem", { name: "Check something" }).click();
  await expect(page.getByText("Before you turn it on")).toBeVisible();
  await page.getByRole("button", { name: "Add what to check" }).click();
  await page.getByLabel("Filter by").selectOption("openDeal");
  await page.getByRole("region", { name: "If not" }).getByRole("button", { name: "Add a step", exact: true }).click();
  await page.getByRole("menuitem", { name: "Change tags" }).click();
  await page.getByLabel("Add", { exact: true }).fill("no deal yet");
  await shot(page, "wf-branch");
  await expect(page.getByText("Before you turn it on")).toBeHidden();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(/workflows\/[0-9a-f-]{36}/);
  await page.getByRole("switch", { name: "Workflow on" }).click();
  await expect(page.getByText("Workflow on", { exact: true })).toBeVisible();

  await page.goto("/outbound/prospects");
  await page.getByRole("checkbox", { name: "Select this page" }).click();
  await page.getByLabel("What to change").selectOption("workflow");
  await page.getByLabel("Workflow", { exact: true }).selectOption({ label: "Answer a new lead" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("2 added")).toBeVisible();
  // The timer runs at most once a minute, so let the next page view run it now.
  await expect
    .poll(async () => {
      await db`delete from rate_limit where key like '%heartbeat%'`;
      await page.reload();
      return (await db`select count(*)::int as n from outbound_workflow_runs where organization_id = ${org} and waiting`)[0].n;
    }, { timeout: 30_000 })
    .toBe(2);

  await page.goto(`/outbound/prospects/${p.id}`);
  await expect(page.getByRole("link", { name: "Answer a new lead" }).first()).toBeVisible();
  await shot(page, "wf-prospect");
  await page.getByRole("link", { name: "Answer a new lead" }).first().click();
  await page.getByText("What was done").first().click();
  await expect(page.getByText("Text not sent. No consent recorded").first()).toBeVisible();
  await expect(page.getByText("2 here")).toBeVisible();
  await shot(page, "wf-running");
  await page.getByRole("button", { name: "Take out" }).first().click();
  await expect(page.getByText("Taken out by hand")).toBeVisible();
  await page.getByRole("switch", { name: "Workflow on" }).click();
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByText("Workflow off. 1 taken out of it")).toBeVisible();
});
