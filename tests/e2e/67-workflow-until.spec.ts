import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("a workflow waits until a tag is added, then goes on", async ({ page }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Una Till", email: "una@till.test", password: "until-pass-12345" }, "Until Agency");
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, phone, email) values (${org}, 'Harbour Roofing', 'Dana Smith', '9025550177', 'dana@harbour.test') returning id`;

  await page.goto("/outbound/workflows/new");
  await page.getByLabel("Start when").selectOption({ label: "You add them yourself" });
  await page.getByLabel("Name").fill("Wait for the quote");
  await page.getByRole("button", { name: "Add a step" }).first().click();
  await page.getByRole("menuitem", { name: "Wait until something happens" }).click();
  await expect(page.getByLabel("Wait until", { exact: true })).toHaveValue("booked");
  await page.getByLabel("Wait until", { exact: true }).selectOption({ label: "Their score reaches a number" });
  await expect(page.getByLabel("Score", { exact: true })).toHaveValue("50");
  await page.getByLabel("Wait until", { exact: true }).selectOption({ label: "A tag is added" });
  await expect(page.getByLabel("Tag", { exact: true })).toHaveValue("");
  await page.getByLabel("For up to").fill("3");
  const side = (name: string) => page.getByRole("region", { name });
  for (const [name, words] of [["As soon as it happens", "They're ready"], ["If it doesn't happen in time", "Nothing yet"]] as const) {
    await side(name).getByRole("button", { name: "Add a step", exact: true }).click();
    await page.getByRole("menuitem", { name: "Add a note" }).click();
    await side(name).getByRole("textbox").first().fill(words);
  }
  await shot(page, "until-open");
  await page.getByRole("button", { name: "Wait until something happens", exact: true }).click();
  await expect(page.getByText("Wait up to 3 days until a tag is added")).toBeVisible();
  await shot(page, "until-closed");
  await page.getByRole("switch", { name: "Workflow on" }).click();
  await page.waitForURL(/workflows\/[0-9a-f-]{36}/);
  await expect(page.getByText("Workflow on", { exact: true })).toBeVisible();

  await page.goto("/outbound/prospects");
  await page.getByRole("checkbox", { name: "Select this page" }).click();
  await page.getByLabel("What to change").selectOption("workflow");
  await page.getByLabel("Workflow", { exact: true }).selectOption({ label: "Wait for the quote" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("1 added")).toBeVisible();
  const run = async () => (await db`select status, waiting, log from outbound_workflow_runs where prospect_id = ${p.id}`)[0];
  const tick = async () => {
    await db`delete from rate_limit where key like '%heartbeat%'`;
    await page.reload();
    return run();
  };
  await expect.poll(async () => (await tick()).waiting, { timeout: 30_000 }).toBe(true);

  await page.getByRole("checkbox", { name: "Select this page" }).click();
  await page.getByLabel("What to change").selectOption("tag");
  await page.getByLabel("Tag", { exact: true }).fill("quote sent");
  await page.getByRole("button", { name: "Add tag", exact: true }).click();
  await expect.poll(async () => (await tick()).status, { timeout: 30_000 }).toBe("done");
  await page.goto(`/outbound/prospects/${p.id}`);
  await expect(page.getByText("They're ready")).toBeVisible();
  await expect(page.getByText("Nothing yet")).toHaveCount(0);
});
