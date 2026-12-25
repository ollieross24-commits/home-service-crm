import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("a form in steps asks only what fits, and a bulk email tries two subjects", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Sue Survey", email: "sue@survey.test", password: "question-pass-123" }, "Compass Marketing");
  await page.goto("/outbound/pages");
  await page.getByRole("link", { name: "A few questions first" }).click();
  await page.getByRole("tab", { name: "Form" }).click();
  await expect(page.getByText("Step 3", { exact: true })).toBeVisible();
  // One more question, only for people without a website worth keeping.
  await page.getByRole("button", { name: "Add a question" }).click();
  await page.getByRole("menuitem", { name: "Website" }).click();
  await page.getByLabel("Ask this").selectOption({ label: "Only for some answers to: What would help you most right now?" });
  await expect(page.getByText(/Choose which answers to "What would help you most/)).toBeVisible();
  await page.getByRole("checkbox", { name: "A better website" }).click();
  await expect(page.getByText("Before it goes live")).toBeHidden();
  await shot(page, "sv-editor");
  await page.getByRole("switch", { name: "Live" }).click();
  await expect(page.getByText("It's live", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "QR code" }).click();
  await expect(page.getByRole("img", { name: /^QR code for/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download picture" })).toHaveAttribute("download", "a-few-questions-first-code.png");
  await shot(page, "sv-qr");
  await page.keyboard.press("Escape");

  const [{ slug }] = await db`select slug from outbound_pages where organization_id = ${org}`;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const g = await ctx.newPage();
  const errors: string[] = [];
  g.on("pageerror", (e) => errors.push(e.message));
  await g.goto(`/l/${slug}`);
  await expect(g.getByText("Step 1 of 3")).toBeVisible();
  await g.getByRole("button", { name: "Next" }).click();
  await expect(g.getByText("Pick one")).toBeVisible();
  await g.getByLabel("Something else").check();
  await expect(g.getByLabel(/^What is it/)).toBeVisible();
  await g.getByLabel("A better website").check();
  await expect(g.getByLabel(/^What is it/)).toBeHidden();
  await shot(g, "sv-step1");
  await g.getByRole("button", { name: "Next" }).click();
  await expect(g.getByText("Step 2 of 3")).toBeVisible();
  await g.getByLabel("2 to 5").check();
  await g.getByLabel("Yes").check();
  await g.getByLabel("$500 to $2,000").check();
  await shot(g, "sv-step2");
  await g.getByRole("button", { name: "Back" }).click();
  await expect(g.getByLabel("A better website")).toBeChecked();
  await g.getByRole("button", { name: "Next" }).click();
  await expect(g.getByLabel("2 to 5")).toBeChecked();
  await g.getByLabel("No", { exact: true }).check();
  await g.getByRole("button", { name: "Next" }).click();
  await g.getByLabel(/^Your name/).fill("Gail Guest");
  await g.getByLabel(/^Email/).fill("gail@survey.test");
  await g.getByLabel("Website").fill("gailsgutters.example");
  await shot(g, "sv-step3");
  await g.getByRole("button", { name: "Send" }).click();
  await expect(g.getByText("Thanks, we got it")).toBeVisible();

  // One question a step, so Next and Send sit in the same place. A double tap goes one step on and doesn't send too.
  const one = (id: string, kind: string, label: string, required: boolean) => ({ id, kind, label, required, options: [], saveTo: "", step: true });
  await db`update outbound_pages set form = form || ${db.json({ fields: [one("mail1", "email", "Email", true), one("note1", "text", "Anything else?", false)], consent: "" })} where organization_id = ${org}`;
  await g.goto(`/l/${slug}`);
  await g.getByLabel(/^Email/).fill("twice@survey.test");
  await g.getByRole("button", { name: "Next" }).dblclick();
  await expect(g.getByText("Step 2 of 2")).toBeVisible();
  await g.waitForTimeout(1500);
  await expect(g.getByText("Step 2 of 2")).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();
  const sent = await db`select answers from outbound_submissions where organization_id = ${org}`;
  expect(sent).toHaveLength(1);
  const [s] = sent;
  expect((s.answers as { label: string }[]).map((a) => a.label)).toEqual(["What would help you most right now?", "How many people work with you?", "Do you pay for ads now?", "Your name", "Email", "Website"]);

  // Two subjects.
  await db`update organizations set address_line1 = '1 Water St', city = 'Charlottetown' where id = ${org}`;
  for (let i = 0; i < 5; i++) await db`insert into outbound_prospects (organization_id, company, contact_name, email, consent_basis, consent_at) values (${org}, ${`Roofers ${i}`}, 'Dana', ${`r${i}@survey.test`}, 'express', now())`;
  await page.goto("/outbound/prospects");
  await page.getByLabel("Select this page").click();
  await page.getByLabel("What to change").selectOption({ label: "Send an email or text" });
  await expect(page.getByText("6 will get it")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("January offer");
  await page.getByLabel("Subject", { exact: true }).fill("A quieter January?");
  await page.getByRole("button", { name: "Try a second subject" }).click();
  await page.getByRole("textbox", { name: "Second subject" }).fill("Fill your January, {{first_name}}");
  await page.getByLabel("Message", { exact: true }).fill("Hi {{first_name}}, we have two spots left this month.");
  await shot(page, "sv-two-subjects");
  await page.getByRole("button", { name: "Send to 6" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect.poll(async () => (await db`select count(*)::int as n from outbound_messages where organization_id = ${org} and source = 'bulk' and status in ('scheduled', 'sending')`)[0].n, { timeout: 30_000 }).toBe(0);
  expect((await db`select variant, count(*)::int as n from outbound_messages where organization_id = ${org} and source = 'bulk' group by 1 order by 1`).map((r) => [r.variant, r.n])).toEqual([["a", 3], ["b", 3]]);
  // Email isn't connected here, so stand in for a real send.
  await db`update outbound_messages set status = 'sent', sent_at = now(), error = null, opened_at = case when variant = 'b' then now() end where organization_id = ${org} and source = 'bulk'`;
  await page.goto("/outbound/messages");
  await page.getByRole("link", { name: /January offer/ }).click();
  await expect(page.getByRole("row", { name: /B\. Fill your January/ })).toContainText("100%");
  await expect(page.getByText(/Too early to say/)).toBeVisible();
  await shot(page, "sv-results");
});
