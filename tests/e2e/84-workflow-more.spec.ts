import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("a finished to-do makes a proposal and asks for a payment, and signing skips the rest", async ({ page }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Mo Steps", email: "mo@steps.test", password: "steps-pass-12345" }, "Steps Agency");
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, phone, email) values (${org}, 'Harbour Roofing', 'Dana Smith', '9025550177', 'dana@harbour.test') returning id`;
  const body = { sections: [{ id: "sect1", heading: "Hello {{first_name}}", text: "A new website for {{company}}." }], items: [{ id: "item1", name: "Website", details: "", quantity: 1, cents: 150000, monthly: false, optional: false }], taxBps: 0, taxName: "", months: 0, terms: "" };
  await db`insert into outbound_proposal_templates (organization_id, name, title, body) values (${org}, 'Website offer', 'Website for {{company}}', ${db.json(body)})`;
  await db`insert into courses (organization_id, slug, key, title, live, sections) values (${org}, 'getting-started', 'getting_started', 'Getting started', true, '[]'::jsonb)`;

  await page.goto("/outbound/workflows/new");
  const start = page.getByLabel("Start when");
  await expect(start.locator("optgroup")).toHaveCount(6);
  await start.selectOption({ label: "One of their details changes" });
  await page.getByLabel("Detail", { exact: true }).selectOption({ label: "City" });
  await start.selectOption({ label: "A to-do is checked off" });
  await expect(page.getByText("Counts every to-do on a prospect")).toBeVisible();
  await page.getByLabel("Name").fill("After the site visit");
  const add = async (name: string) => {
    await page.getByRole("main").getByRole("button", { name: "Add a step", exact: true }).last().click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  await page.getByRole("button", { name: "Add a step", exact: true }).click();
  await shot(page, "more-menu");
  await page.getByRole("menuitem", { name: "Make a proposal" }).click();
  await page.getByLabel("Template", { exact: true }).selectOption({ label: "Website offer" });
  await page.getByLabel("Days they can sign it").fill("14");
  await shot(page, "more-proposal");
  await add("Ask for a payment");
  await expect(page.getByText("Ask for a payment: say what it's for")).toBeVisible();
  await page.getByLabel("What it's for").fill("Deposit");
  await page.getByLabel("Amount before tax").fill("250");
  await shot(page, "more-pay");
  await add("Give or end a course");
  await page.getByLabel("Course", { exact: true }).selectOption({ label: "Getting started" });
  await add("Wait");
  await add("Take them off their owner");
  await add("Skip ahead to here");
  await page.getByLabel("Skip ahead when").selectOption({ label: "A proposal is signed" });
  await shot(page, "more-goal");
  await add("Stop messaging them");
  await page.getByLabel("What to stop").selectOption({ label: "Texts" });
  await add("Mark their meeting");
  await page.getByRole("button", { name: "Mark their meeting", exact: true }).click();
  for (const words of ["Make a proposal from Website offer", "Ask for $250.00 plus tax: Deposit", "Give them a place in Getting started", "Wait 1 day", "Take them off their owner", "Skip ahead to here as soon as a proposal is signed", "Stop texts to them", "Mark that they showed up to their meeting"]) await expect(page.getByRole("button", { name: words, exact: true })).toBeVisible();
  await shot(page, "more-closed");
  await page.getByRole("switch", { name: "Workflow on" }).click();
  await page.waitForURL(/workflows\/[0-9a-f-]{36}/);
  await expect(page.getByText("Workflow on", { exact: true })).toBeVisible();

  await page.goto(`/outbound/prospects/${p.id}`);
  await db`insert into tasks (organization_id, title, entity_type, entity_id) values (${org}, 'Visit the site', 'outbound_prospect', ${p.id})`;
  await page.reload();
  await page.getByRole("checkbox", { name: /Visit the site/ }).click();
  const run = async () => {
    await db`delete from rate_limit where key like '%heartbeat%'`;
    await page.reload();
    return (await db`select status, waiting, step_id, log from outbound_workflow_runs where prospect_id = ${p.id}`)[0];
  };
  await expect.poll(async () => (await run())?.waiting, { timeout: 30_000 }).toBe(true);
  expect((await run()).log.map((l: { text: string }) => l.text)).toEqual(["Proposal ready: Website for Harbour Roofing", "Asked for $287.50: Deposit", "Given a place in Getting started"]);
  await expect(page.getByText("Website for Harbour Roofing").first()).toBeVisible();
  await shot(page, "more-prospect");

  // They sign. In the run's log it shows as skipped ahead, and the steps in between never happened.
  await db`insert into domain_events (organization_id, type, entity_type, entity_id, payload) values (${org}, 'outbound.proposal_signed', 'outbound_prospect', ${p.id}, '{}'::jsonb)`;
  // Any saved change makes Squall look at what happened since.
  await db`insert into tasks (organization_id, title, entity_type, entity_id) values (${org}, 'Send a thank you', 'outbound_prospect', ${p.id})`;
  await page.reload();
  await page.getByRole("checkbox", { name: /Send a thank you/ }).click();
  await expect.poll(async () => (await run()).status, { timeout: 30_000 }).toBe("done");
  expect((await run()).log.map((l: { text: string }) => l.text).slice(3)).toEqual(["Skipped ahead: A proposal is signed", "Texts to them are stopped", "No meeting to mark"]);
  await expect.poll(async () => (await db`select dnd_sms from outbound_prospects where id = ${p.id}`)[0].dnd_sms).toBe(true);
});
