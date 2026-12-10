import { expect, test } from "@playwright/test";
import { fillAddress } from "./support";

test.describe.configure({ mode: "serial" });
const DET = { name: "Dee Tailer", email: "dee@shineco.test", password: "detail-password-1" };

test("a detailing business prices by vehicle size and quotes a customer's truck", async ({ page }) => {
  await page.goto("/signup");
  await page.getByRole("checkbox", { name: /Car detailing/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("checkbox", { name: "Full Detail" })).toBeChecked();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: /Mobile/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: "Just me" }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: /Winning more work/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Business name").fill("Shine Co");
  await page.getByRole("button", { name: "Continue" }).click();
  await fillAddress(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Save my setup" }).click();
  await page.getByLabel("Your name").fill(DET.name);
  // an email that already has an account is refused, whatever the capitals
  await page.getByLabel("Email").fill("  Owner@RossWashes.test ");
  await page.getByLabel("Password").fill(DET.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("That email already has an account").first()).toBeVisible();
  await page.getByLabel("Email").fill(DET.email);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\?guide=1/);
  await page.getByRole("button", { name: "End the guide" }).click();
  await page.waitForURL(/\/welcome\?plans=1/);
  await page.getByRole("button", { name: /^Start my free trial/ }).click();
  await page.waitForURL(/\/dashboard/);
  await expect(page.getByRole("link", { name: "Vehicle prices" }).first()).toBeVisible();

  // prices by size
  await page.goto("/detailing/pricing");
  await page.getByLabel("Full Detail: Car / sedan / coupe").fill("250");
  await page.getByLabel("Full Detail: Large SUV / full-size truck / minivan").fill("350");
  await page.getByLabel("Pet hair removal ($)").fill("50");
  await page.getByRole("button", { name: "Save prices" }).click();
  await expect(page.getByText(/saved/i).first()).toBeVisible();

  // a customer
  await page.goto("/customers");
  await page.getByRole("button", { name: "New customer" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("First name").fill("Tom");
  await dlg.getByLabel("Last name").fill("Truck");
  await dlg.getByRole("button", { name: "Pick on map" }).click();
  const picker = page.getByRole("dialog", { name: "Pick the spot on the map" });
  await expect(picker.getByRole("button", { name: "Zoom in" })).toBeVisible();
  await picker.getByRole("application").click({ position: { x: 120, y: 120 } });
  await expect(picker.getByText(/Test Rd, Charlottetown/)).toBeVisible();
  await picker.getByRole("button", { name: "Use this spot" }).click();
  await dlg.getByRole("button", { name: "Create customer" }).click();
  await page.waitForURL(/\/customers\/[0-9a-f-]+$/);

  // add the truck from the customer's page
  await page.getByRole("link", { name: "Add or quote" }).click();
  await page.waitForURL(/\/detailing\?customer=/);
  await expect(page.getByText("Owner:")).toContainText("Tom Truck");
  await page.getByLabel("Year").fill("2022");
  await page.getByLabel("Make").fill("Ford");
  await page.getByLabel("Model").fill("F-150");
  await expect(page.getByLabel("Size")).toContainText("Auto: Large SUV");
  await page.getByRole("button", { name: "Save vehicle" }).click();
  await expect(page.getByRole("row", { name: /2022 Ford F-150/ })).toBeVisible();

  // quote it
  await page.getByRole("button", { name: "Quote 2022 Ford F-150" }).click();
  await page.getByRole("checkbox", { name: "Pet hair removal" }).check();
  await expect(page.getByTestId("vehicle-total")).toHaveText("$400.00");
  await page.getByRole("button", { name: "Make a quote" }).click();
  await page.waitForURL(/\/estimates\/[0-9a-f-]+$/);
  await expect(page.getByText("Pet hair removal").first()).toBeVisible();
});
