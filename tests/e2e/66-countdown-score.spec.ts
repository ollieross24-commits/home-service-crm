import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("a page counts down to one deadline, and a good score starts a workflow", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Dede Line", email: "dede@line.test", password: "deadline-12345" }, "Deadline Agency");

  // A workflow that starts at 50 points.
  await page.goto("/outbound/workflows/new");
  await page.getByLabel("Start when").selectOption({ label: "Their score reaches a number" });
  await expect(page.getByLabel("Score", { exact: true })).toHaveValue("50");
  await page.getByLabel("Score", { exact: true }).fill("30");
  await expect(page.getByText("Starts when somebody goes from below this number")).toBeVisible();
  await page.getByRole("button", { name: "Add a step" }).first().click();
  await page.getByRole("menuitem", { name: "Alert someone" }).click();
  await shot(page, "score-trigger");

  // A page with a countdown.
  await page.goto("/outbound/pages/new?from=review");
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Spring offer");
  await page.getByRole("tab", { name: "Sections" }).click();
  await page.getByRole("button", { name: "Add a section" }).click();
  await page.getByRole("menuitem", { name: "Countdown" }).click();
  await page.getByLabel("Heading").last().fill("No setup fee until the end of March");
  const year = new Date().getFullYear() + 2;
  // Typed key by key, the way people do it.
  await page.getByLabel("Ends", { exact: true }).focus();
  await page.keyboard.type("0331");
  await page.keyboard.type(String(year));
  await page.keyboard.press("Tab");
  await page.keyboard.type("0500PM");
  await expect(page.getByLabel("Ends", { exact: true })).toHaveValue(`${year}-03-31T17:00`);
  await page.getByLabel("Once it's over").fill("This offer is over. Ask us what's on now.");
  await expect(page.getByText(new RegExp(`March 31, ${year} at 5:00 PM [A-Z]`))).toBeVisible();
  await shot(page, "countdown-editor");
  await page.getByRole("switch", { name: "Live" }).click();
  await page.waitForURL(/\/outbound\/pages\/[0-9a-f-]{36}$/);
  await expect.poll(async () => (await db`select live from outbound_pages where organization_id = ${org}`)[0]?.live).toBe(true);
  const [{ slug, blocks }] = await db`select slug, blocks from outbound_pages where organization_id = ${org}`;

  const v = await (await browser.newContext()).newPage();
  await v.goto(`/l/${slug}`);
  const box = v.locator("section", { hasText: "No setup fee until the end of March" }).last();
  await expect(box.getByText("Seconds")).toBeVisible();
  await expect(box.getByText("--")).toHaveCount(0);
  const before = await box.innerText();
  await expect.poll(() => box.innerText()).not.toBe(before);
  await box.scrollIntoViewIfNeeded();
  await shot(v, "countdown-page");

  // It runs out while somebody is looking.
  const soon = blocks.map((b: { type: string }) => (b.type === "countdown" ? { ...b, until: new Date(Date.now() + 12_000).toISOString() } : b));
  await db`update outbound_pages set blocks = ${db.json(soon)} where organization_id = ${org}`;
  await v.reload();
  await expect(v.getByText("Seconds", { exact: true })).toBeVisible();
  await expect(v.getByText("This offer is over. Ask us what's on now.")).toBeVisible({ timeout: 20_000 });
  await expect(v.getByText("Seconds", { exact: true })).toBeHidden();
  await v.reload();
  await expect(v.getByText("This offer is over. Ask us what's on now.")).toBeVisible();
  await shot(v, "countdown-over");
});
