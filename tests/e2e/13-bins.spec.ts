import { expect, test } from "@playwright/test";
import { fillAddress } from "./support";

test.describe.configure({ mode: "serial" });
const BINS = { name: "Bea Bins", email: "bea@cleancans.test", password: "bin-password-1" };

test("a bin cleaning business imports its pickup schedule and books a clean after garbage day", async ({ page }) => {
  // sign up a separate bins business
  await page.goto("/signup");
  await page.getByRole("checkbox", { name: /Trash bin cleaning/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("checkbox", { name: "Bin Cleaning" })).toBeChecked();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "A little about how you work" })).toBeVisible();
  await page.getByLabel("Which town or area do you serve?").fill("Charlottetown");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: "Just me" }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: /Winning more work/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Business name").fill("Clean Cans");
  await page.getByRole("button", { name: "Continue" }).click();
  await fillAddress(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Save my setup" }).click();
  await page.getByLabel("Your name").fill(BINS.name);
  await page.getByLabel("Email").fill(BINS.email);
  await page.getByLabel("Password").fill(BINS.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\?guide=1/);
  await page.getByRole("button", { name: "End the guide" }).click();
  await page.waitForURL(/\/welcome\?plans=1/);
  // tap a plan; the button names it and the choice is saved
  await page.getByRole("radio", { name: /Crew/ }).click();
  await expect(page.getByRole("radio", { name: /Crew/ })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Start my free trial on Crew" }).click();
  await page.waitForURL(/\/dashboard/);
  await page.goto("/settings/plan");
  await expect(page.getByText("Service · Crew", { exact: true }).first()).toBeVisible();
  // switch back down from the plan page
  await page.getByRole("button", { name: "Switch to Solo" }).click();
  await expect(page.getByText("You're on Solo")).toBeVisible();
  await page.goto("/dashboard");
  // bins puts the pickup schedule first
  await expect(page.getByRole("link", { name: "Pickup schedule" }).first()).toBeVisible();

  // a customer on Test Rd (the test geocoder's street)
  await page.goto("/customers");
  await page.getByRole("button", { name: "New customer" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("First name").fill("Gary");
  await dlg.getByLabel("Last name").fill("Garbage");
  await dlg.getByRole("button", { name: "Pick on map" }).click();
  const picker = page.getByRole("dialog", { name: "Pick the spot on the map" });
  await expect(picker.getByRole("button", { name: "Zoom in" })).toBeVisible();
  await picker.getByRole("application").click({ position: { x: 120, y: 120 } });
  await expect(picker.getByText(/Test Rd, Charlottetown/)).toBeVisible();
  await picker.getByRole("button", { name: "Use this spot" }).click();
  await dlg.getByRole("button", { name: "Create customer" }).click();
  await page.waitForURL(/\/customers\/[0-9a-f-]+$/);

  // import the city's street list
  await page.goto("/bins/schedule");
  await expect(page.getByText("Add your pickup areas first")).toBeVisible();
  await page.getByLabel("Schedule file").setInputFiles({ name: "pickup.csv", mimeType: "text/csv", buffer: Buffer.from("Street,Collection Day\nTest Rd,Wednesday\nQueen St,Monday\n") });
  await expect(page.getByText(/Added 2 pickup areas/)).toBeVisible();
  await expect(page.getByText("Every Wednesday")).toBeVisible();
  const row = page.getByRole("row", { name: /Gary Garbage/ });
  await expect(row).toContainText("Wed");

  // holiday change on the Wednesday area
  await page.getByRole("button", { name: "Edit" }).last().click();
  await expect(page.getByRole("heading", { name: "Edit pickup area" })).toBeVisible();

  // book the clean
  await row.getByRole("link", { name: "Book Gary Garbage" }).click();
  await page.waitForURL(/\/jobs\/new\?customer=/);
  await expect(page.getByText("Gary Garbage").first()).toBeVisible();
});
