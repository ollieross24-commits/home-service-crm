import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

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

test("a lights mockup drawn on a photo shows on the customer's online quote", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/lighting/mockup/new");
  await page.getByLabel("Customer").fill("Jane");
  await page.getByRole("button", { name: /Jane Smith/ }).first().click();
  await page.getByLabel("Name").fill("Jane's house");
  await page.getByRole("button", { name: "Next: add the photo" }).click();
  await page.waitForURL(/\/lighting\/mockup\/[0-9a-f-]+$/);
  await page.getByLabel("House photo").setInputFiles("tests/e2e/receipt.png");

  const photo = page.getByRole("img", { name: "House photo with lights" });
  await expect(photo).toBeVisible();
  await page.getByLabel("Colours").selectOption("multi");
  await page.getByRole("button", { name: "Draw lights" }).click();
  await photo.click({ position: { x: 20, y: 20 } });
  await photo.click({ position: { x: 120, y: 20 } });
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Strands (1)")).toBeVisible();
  await page.getByLabel("Light glow").fill("0.9");
  await page.getByRole("button", { name: "Save mockup" }).click();
  await expect(page.getByText("Mockup saved")).toBeVisible();

  await page.getByRole("button", { name: /Show on estimate #/ }).first().click();
  await expect(page.getByRole("link", { name: /Shown on estimate #/ })).toBeVisible();

  // the customer sees it at the top of their quote
  const [e] = await db`select e.public_token from estimates e join light_mockups m on m.estimate_id = e.id where m.label = 'Jane''s house'`;
  await page.goto(`/p/estimate/${e.public_token}`);
  const img = page.getByRole("img", { name: "Lights mockup: Jane's house" });
  await expect(img).toBeVisible();
  expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
});

test("installs & takedowns page lists the season", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/lighting/installs");
  await expect(page.getByRole("heading", { name: "Installs & takedowns" })).toBeVisible();
  await expect(page.getByText(/Season 20\d\d–\d\d/)).toBeVisible();
  await expect(page.getByText("Permanent systems")).toBeVisible();
});
