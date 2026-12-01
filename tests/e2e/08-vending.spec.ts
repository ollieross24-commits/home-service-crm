import { expect, test } from "@playwright/test";
import { config } from "dotenv";
import { db } from "./support";

test.describe.configure({ mode: "serial" });
const VENDOR = { name: "Vera Vendor", email: "vera@islandvending.test", password: "vending-password-1" };
const env = config({ path: ".env.e2e", processEnv: {} }).parsed!;

test("a new vending business signs up, sets up a machine, restocks, gets a QR report and pays the host", async ({ page, browser, request }) => {
  // sign up a separate business
  await page.goto("/signup");
  await page.getByLabel("Your name").fill(VENDOR.name);
  await page.getByLabel("Email").fill(VENDOR.email);
  await page.getByLabel("Password").fill(VENDOR.password);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Step 2 of 2")).toBeVisible();
  await page.getByLabel("Business name").fill("Island Vending");
  await page.getByRole("checkbox", { name: /Exterior cleaning/ }).uncheck();
  await page.getByRole("checkbox", { name: /Vending/ }).check();
  await page.getByRole("button", { name: "Create business" }).click();
  await page.waitForURL(/\/dashboard/);
  await expect(page.getByRole("link", { name: "Restock board" })).toBeVisible();

  // it can't see the other business's customers
  await page.goto("/customers");
  await expect(page.getByText("Jane Smith")).toHaveCount(0);

  // product, location, machine, slots
  await page.goto("/vending/products");
  await page.getByRole("button", { name: "Add product" }).click();
  let d = page.getByRole("dialog");
  await d.getByLabel("Name").fill("Chips");
  await d.getByLabel("Your cost per unit ($)").fill("0.60");
  await d.getByLabel("Selling price ($, incl. tax)").fill("2.30");
  await d.getByLabel("Units per case").fill("24");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(d).toBeHidden();
  await page.getByRole("button", { name: "Receive Chips" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Add to stock" }).click();
  await expect(page.getByRole("cell", { name: "24", exact: true })).toBeVisible();

  await page.goto("/vending/locations");
  await page.getByRole("button", { name: "Add location" }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Location name").fill("Downtown Gym");
  await d.getByLabel("Street address").fill("100 Grafton St");
  await d.getByLabel("Town").fill("Charlottetown");
  await d.getByLabel("Percent").fill("10");
  await d.getByRole("button", { name: "Add location" }).click();
  await page.waitForURL(/\/vending\/locations\/[0-9a-f-]{36}$/);

  await page.goto("/vending/machines");
  await page.getByRole("button", { name: "Add machine" }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Name").fill("Lobby snack");
  await d.getByLabel("Location").selectOption({ label: "Downtown Gym" });
  await d.getByLabel("What you paid ($)").fill("3500");
  await d.getByRole("button", { name: "Add machine" }).click();
  await page.waitForURL(/\/vending\/machines\/[0-9a-f-]{36}$/);
  const machineUrl = page.url();
  await expect(page.getByRole("heading", { name: "VM-0001 · Lobby snack" })).toBeVisible();
  await page.getByRole("button", { name: "Add slot" }).click();
  await page.getByLabel("Product in A1").selectOption({ label: "Chips · $2.30" });
  await page.getByRole("button", { name: "Save slots" }).click();
  await expect(page.getByText("Slots · 1")).toBeVisible();

  // first fill, then a visit where 6 sold and $13.80 cash was collected
  await page.getByRole("button", { name: "Fill all to full" }).click();
  await page.getByRole("button", { name: "Save visit" }).click();
  await expect(page.getByText("Visit saved")).toBeVisible();
  await page.reload();
  await page.getByLabel("A1 counted").fill("4");
  await page.getByLabel("A1 added").fill("6");
  await expect(page.getByText(/6 sold · should have taken in \$13\.80/)).toBeVisible();
  await page.getByLabel("Cash collected").fill("13.80");
  await page.getByRole("button", { name: "Save visit" }).click();
  await expect(page.getByText("Visit saved")).toBeVisible();
  const [chips] = await db`select (select coalesce(sum(qty),0)::int from stock_moves sm where sm.product_id = p.id) as on_hand from vending_products p where p.name = 'Chips'`;
  expect(chips.on_hand).toBe(24 - 10 - 6);

  // public QR report
  const [m] = await db`select public_token from vending_machines where code = 'VM-0001' and organization_id = (select id from organizations where name = 'Island Vending')`;
  const ctx = await browser.newContext();
  const pub = await ctx.newPage();
  await pub.goto(`/m/${m.public_token}`);
  await expect(pub.getByText("Machine VM-0001 · Downtown Gym")).toBeVisible();
  await pub.getByLabel("Which item?").selectOption({ label: "A1 · Chips" });
  await pub.getByRole("button", { name: "Send" }).click();
  await expect(pub.getByText("Thanks — we're on it.")).toBeVisible();
  await ctx.close();

  await page.goto("/vending");
  await expect(page.getByText("Problem reports · 1")).toBeVisible();
  await expect(page.getByText("Sold out reported")).toBeVisible();
  await page.getByRole("button", { name: /Make route \(1\)/ }).click();
  await page.waitForURL(/\/vending\/routes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("link", { name: "Start visit" })).toBeVisible();

  // host payout for this month: 10% of sales before HST ($13.80 incl. tax → $12.00 → $1.20)
  await page.goto("/vending/payouts");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Halifax" });
  await page.getByLabel("From", { exact: true }).fill(`${today.slice(0, 8)}01`);
  await page.getByLabel("To", { exact: true }).fill(today);
  await page.getByRole("button", { name: "Calculate" }).click();
  await expect(page.getByText("$1.20").first()).toBeVisible();
  await page.getByRole("button", { name: "Save payout" }).click();
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText(/paid \d{4}-/)).toBeVisible();

  await page.goto("/vending/profit");
  await expect(page.getByRole("cell", { name: "$12.00" }).first()).toBeVisible();

  // sticker page renders
  await page.goto(machineUrl.replace("/vending/machines/", "/print/machine/"));
  await expect(page.getByText("Scan to tell us")).toBeVisible();
  void request;
  void env;
});
