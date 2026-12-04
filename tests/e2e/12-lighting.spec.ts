import { expect, test } from "@playwright/test";
import { OWNER, signIn } from "./support";

test.describe.configure({ mode: "serial" });
const PW = "brand-new-password-1"; // set by 01-foundation's password reset test

test("a lighting business sets prices, traces a roofline and turns it into a quote", async ({ page }) => {
  await signIn(page, OWNER.email, PW);

  // prices per foot
  await page.goto("/lighting/settings");
  await page.getByLabel("Seasonal lights: Eaves & gutter lines").fill("4");
  await page.getByLabel("Minimum job price ($)").fill("0");
  await page.getByRole("button", { name: "Save prices" }).click();
  await expect(page.getByText(/saved/i).first()).toBeVisible();

  // trace an eave on the map (no satellite key in tests, so the street map is used)
  await page.goto("/lighting/measure/new");
  await expect(page.getByText(/Satellite view isn't set up yet/)).toBeVisible();
  await page.getByRole("toolbar", { name: "What are you drawing?" }).getByRole("button", { name: "Eave", exact: true }).click();
  const map = page.getByRole("application", { name: "Satellite map for tracing rooflines" });
  await map.click({ position: { x: 200, y: 200 } });
  await map.click({ position: { x: 320, y: 200 } });
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(/Eaves & gutter lines \(\d+ ft ×/)).toBeVisible();
  await expect(page.getByTestId("quote-total")).not.toHaveText("$0.00");

  // attach a customer and quote it
  await page.getByLabel("Customer").fill("Jane");
  await page.getByRole("button", { name: /Jane Smith/ }).first().click();
  await page.getByRole("button", { name: "Make a quote" }).click();
  await page.waitForURL(/\/estimates\/[0-9a-f-]+$/);
  await expect(page.getByText("Eaves & gutter lines").first()).toBeVisible();

  // it's listed under Lighting as quoted
  await page.goto("/lighting");
  await expect(page.getByText("Quoted")).toBeVisible();
});
