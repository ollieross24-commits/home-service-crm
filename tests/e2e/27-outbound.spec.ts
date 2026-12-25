import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const SELLER = { name: "Sam Seller", email: "sam@coldcalls.test", password: "cold-calls-pass-1" };

test("an agency adds prospects, works a deal through its own pipeline and keeps the history", async ({ page }) => {
  test.setTimeout(240_000);
  await signUpAgency(page, SELLER, "Cold Calls Inc");

  await page.goto("/outbound/prospects");
  for (const [company, contact, phone] of [["Harbour Dental", "Dana Lee", "902-555-0111"], ["Birch Roofing", "Omar Aziz", "902-555-0112"], ["Birch Roofing Ltd", "O. Aziz", "902-555-0113"]]) {
    await page.getByRole("button", { name: "Add prospect" }).first().click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Business", { exact: false }).first().fill(company);
    await d.getByLabel("Decision-maker").fill(contact);
    await d.getByLabel("Phone").fill(phone);
    await d.getByRole("button", { name: "Add prospect" }).click();
    await expect(d).toBeHidden();
    await page.goto("/outbound/prospects");
  }
  await expect(page.getByRole("link", { name: "Harbour Dental" }).first()).toBeVisible();
  await shot(page, "prospects");

  await page.getByRole("checkbox", { name: /Harbour Dental/ }).first().check();
  await shot(page, "prospects-bulk");

  await page.getByRole("link", { name: "Harbour Dental" }).first().click();
  await page.waitForURL(/prospects\/[0-9a-f-]{36}/);
  await page.getByRole("button", { name: "Add deal" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Setup fee").fill("500");
  await d.getByLabel("Per month").fill("1200");
  await d.getByLabel("Should close by").fill("2099-03-15");
  await shot(page, "deal-dialog");
  await d.getByRole("button", { name: "Add deal" }).click();
  await expect(d).toBeHidden();
  await expect(page.getByText("$1,200/mo")).toBeVisible();

  await page.getByLabel("Write a note").fill("Wants a site before spring.");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText("Wants a site before spring.")).toBeVisible();
  await page.getByLabel("Add a tag").fill("dentist");
  await page.getByLabel("Add a tag").press("Enter");
  await expect(page.getByRole("button", { name: "Remove the tag dentist" })).toBeVisible();
  await page.getByLabel("New to-do").fill("Send the case study");
  await page.getByRole("button", { name: "Add to-do" }).click();
  await expect(page.getByText("Send the case study")).toBeVisible();
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await page.getByLabel("Why you can message them").selectOption("express");
  await page.getByLabel("How you know").fill("Said yes on the call");
  await page.getByRole("button", { name: "Save consent" }).click();
  await expect(page.getByText("Said yes on the call").first()).toBeVisible();
  await shot(page, "prospect");

  await page.goto("/outbound/pipeline");
  await expect(page.getByRole("heading", { name: "Likely to close" })).toBeVisible();
  await shot(page, "pipeline");
  await page.getByLabel("Move Harbour Dental").selectOption({ label: "Won" });
  await expect(page.getByRole("region", { name: "Won" }).getByRole("link", { name: "Harbour Dental" })).toBeVisible();
  await expect.poll(async () => (await db`select status from outbound_deals`)[0].status).toBe("won");
  await page.getByRole("button", { name: "Edit stages" }).click();
  await shot(page, "pipeline-editor");
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.goto("/outbound/prospects/duplicates");
  await shot(page, "duplicates");
});
