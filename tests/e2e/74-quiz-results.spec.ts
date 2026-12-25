import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("a quiz ends with the result that fits, and the prospect keeps it", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Quinn Quiz", email: "quinn@quiz.test", password: "quiz-pass-12345" }, "Quiz Agency");
  await page.goto("/outbound/pages");
  await page.getByRole("link", { name: "Score quiz" }).click();
  await page.getByRole("tab", { name: "Form" }).click();
  await expect(page.getByText("Answers on this form add up to between 0 and 100 points.")).toBeVisible();
  await page.getByRole("button", { name: /You're easy to find/ }).click();
  await expect(page.getByText("40 to 74 points")).toBeVisible();
  // One that can't be reached is caught before it goes live.
  await page.getByLabel("Points it starts at").fill("120");
  await expect(page.getByText(/Nobody can get "You're easy to find/)).toBeVisible();
  await page.getByLabel("Points it starts at").fill("35");
  await expect(page.getByText("35 to 74 points")).toBeVisible();
  await expect(page.getByText("Before it goes live")).toBeHidden();
  await page.getByLabel("Button under it").selectOption("url");
  await page.getByLabel("Its address").fill("https://quiz.test/plan");
  await page.getByLabel("What the button says").fill("See how we follow up");
  await page.getByLabel("What the preview shows").selectOption({ label: "Result: You're easy to find, but jobs slip away" });
  await expect(page.getByText("out of 100 points")).toBeVisible();
  await page.getByLabel("After they send it").scrollIntoViewIfNeeded();
  await shot(page, "quiz-editor");
  await page.getByRole("switch", { name: "Live" }).click();
  await page.waitForURL(/\/outbound\/pages\/[0-9a-f-]{36}$/);
  await expect.poll(async () => (await db`select live from outbound_pages where organization_id = ${org}`)[0]?.live).toBe(true);
  const [{ slug, id }] = await db`select slug, id from outbound_pages where organization_id = ${org}`;

  const v = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const errors: string[] = [];
  v.on("pageerror", (e) => errors.push(e.message));
  await v.goto(`/l/${slug}`);
  expect(await v.content()).not.toContain("jobs slip away");
  const next = () => v.getByRole("button", { name: "Next" }).click();
  await shot(v, "quiz-start");
  await v.getByLabel("I call back the same day").check();
  await next();
  await v.getByLabel("Yes, in under a minute").check();
  await v.getByLabel("1 or 2").check();
  await next();
  await v.getByLabel("We follow up once").check();
  await v.getByLabel("The same day", { exact: true }).check();
  await v.getByLabel("No", { exact: true }).check();
  await next();
  await v.getByLabel("Your name").fill("Rory Roofer");
  await v.getByLabel(/^Email/).first().fill("rory@roofer.test");
  await v.getByRole("button", { name: "Show my score" }).click();
  await expect(v.getByRole("heading", { name: "You're easy to find, but jobs slip away" })).toBeVisible();
  await expect(v.getByText("48", { exact: true })).toBeVisible();
  await expect(v.getByRole("link", { name: "See how we follow up" })).toHaveAttribute("href", "https://quiz.test/plan");
  await expect(v.getByRole("group", { name: "Your result" })).toBeFocused();
  await shot(v, "quiz-result");
  expect(errors).toEqual([]);

  const [p] = await db`select tags, score from outbound_prospects where organization_id = ${org} and email = 'rory@roofer.test'`;
  expect(p).toMatchObject({ tags: ["Quiz: middle"], score: 48 });
  await page.reload();
  await page.getByRole("tab", { name: "Answers" }).click();
  await expect(page.getByRole("definition").filter({ hasText: "You're easy to find" })).toBeVisible();
  await page.goto(`/outbound/pages/${id}/numbers`);
  await expect(page.getByText("Which result they got")).toBeVisible();
  await page.getByText("Which result they got").scrollIntoViewIfNeeded();
  await shot(page, "quiz-numbers");
});
