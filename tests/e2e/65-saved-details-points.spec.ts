import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("an offer written once shows everywhere, and answers decide who books", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Sada Saver", email: "sada@saver.test", password: "saver-pass-12345" }, "Saver Agency");

  // Write it once.
  await page.goto("/outbound/messages");
  const save = async (name: string, value: string) => {
    await page.getByRole("button", { name: "New detail" }).click();
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("What it says").fill(value);
    await page.getByRole("button", { name: "Save detail" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  };
  await save("This month's offer", "No setup fee until March 31");
  await save("How fast we answer", "within one hour, seven days a week");
  await expect(page.getByText("No setup fee until March 31")).toBeVisible();
  await page.getByText("Saved details", { exact: true }).scrollIntoViewIfNeeded();
  await shot(page, "saved-details");

  // Put it in a workflow's email, next to a step that changes the score.
  await page.goto("/outbound/workflows/new");
  await page.getByRole("button", { name: "Add a step" }).first().click();
  await page.getByRole("menuitem", { name: "Send an email" }).click();
  await page.getByLabel("Subject").fill("Before March 31");
  await page.getByLabel("Insert a detail").selectOption({ label: "This month's offer" });
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("{{saved.this_months_offer}}");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.frameLocator("iframe").first().getByText("No setup fee until March 31")).toBeVisible();
  await page.getByRole("button", { name: "Add a step" }).last().click();
  await page.getByRole("menuitem", { name: "Change their score" }).click();
  await page.getByLabel("Points", { exact: true }).fill("15");
  await shot(page, "score-step");
  await page.getByRole("button", { name: "Change their score", exact: true }).click();
  await expect(page.getByText("Add 15 to their score")).toBeVisible();

  // A page that uses it, with a form that gives points.
  await page.goto("/outbound/pages/new?from=survey");
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Name").fill("Fit check");
  await page.getByRole("tab", { name: "Form" }).click();
  await page.getByRole("button", { name: /How many people work with you/ }).first().click();
  await page.getByLabel("Give points for the answer").check();
  for (const [i, n] of ["-5", "10", "20", "30"].entries()) await page.getByLabel(`Points for choice ${i + 1}`).fill(n);
  await page.getByLabel("After they send it").selectOption("url");
  await page.getByLabel("Website address").fill("https://saver.test/book");
  await page.getByLabel("Who goes there").selectOption("some");
  await page.getByLabel("Points needed").fill("20");
  await page.getByLabel("Thank-you title").fill("Thanks! We answer {{saved.how_fast_we_answer}}");
  await expect(page.getByText("The form gives between -5 and 30 points.")).toBeVisible();
  await page.getByLabel("Who goes there").scrollIntoViewIfNeeded();
  await shot(page, "form-points");
  await page.getByLabel("Points for choice 1").scrollIntoViewIfNeeded();
  await shot(page, "form-points-choices");
  await page.getByRole("switch", { name: "Live" }).click();
  await page.waitForURL(/\/outbound\/pages\/[0-9a-f-]{36}$/);
  await expect.poll(async () => (await db`select live from outbound_pages where organization_id = ${org}`)[0]?.live).toBe(true);
  const [{ slug }] = await db`select slug from outbound_pages where organization_id = ${org}`;

  const v = await (await browser.newContext()).newPage();
  await v.goto(`/l/${slug}`);
  await v.getByLabel("More calls").check();
  await v.getByRole("button", { name: "Next" }).click();
  await v.getByLabel("Just me").check();
  await v.getByLabel("No", { exact: true }).check();
  await v.getByRole("button", { name: "Next" }).click();
  await v.getByLabel("Your name").fill("Solo Sam");
  await v.getByLabel(/^Email/).first().fill("solo@sam.test");
  await v.getByRole("button", { name: "Send", exact: true }).click();
  await expect(v.getByText("Thanks! We answer within one hour, seven days a week")).toBeVisible();
  expect((await db`select score from outbound_prospects where organization_id = ${org} and email = 'solo@sam.test'`)[0].score).toBe(-5);

  await page.reload();
  await page.getByRole("tab", { name: "Answers" }).click();
  await expect(page.getByText("New prospect. -5 points")).toBeVisible();

  // It can't go while the page needs it.
  await page.goto("/outbound/messages");
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Edit How fast we answer" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText(/It's still used in: Fit check/).first()).toBeVisible();
});
