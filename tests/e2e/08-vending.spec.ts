import { expect, test } from "@playwright/test";
import { config } from "dotenv";
import { db, fillAddress } from "./support";

test.describe.configure({ mode: "serial" });
const VENDOR = { name: "Vera Vendor", email: "vera@islandvending.test", password: "vending-password-1" };
const env = config({ path: ".env.e2e", processEnv: {} }).parsed!;

test("a new vending business signs up, sets up a machine, restocks, gets a QR report and pays the host", async ({ page, browser, request }) => {
  // sign up a separate business
  await page.goto("/signup");
  await page.getByRole("checkbox", { name: /Vending/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: "Just me" }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Business name").fill("Island Vending");
  await page.getByRole("button", { name: "Continue" }).click();
  await fillAddress(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Restock board and route planning")).toBeVisible();
  await page.getByRole("button", { name: "Save my setup" }).click();
  await page.getByLabel("Your name").fill(VENDOR.name);
  await page.getByLabel("Email").fill(VENDOR.email);
  await page.getByLabel("Password").fill(VENDOR.password);
  await page.getByRole("button", { name: "Create account" }).click();
  // Straight after sign-up: the guided setup, then the plans and the free trial.
  await page.waitForURL(/\/vending\?guide=1/);
  await expect(page.getByRole("heading", { name: "Your vending home" })).toBeVisible();
  await page.getByRole("button", { name: "End the guide" }).click();
  await page.waitForURL(/\/welcome\?plans=1/);
  await expect(page.getByRole("heading", { name: "Free for your trial, then pick a plan" })).toBeVisible();
  await expect(page.getByText("Any team size")).toBeVisible();
  await page.getByRole("link", { name: "Start my free trial" }).click();
  await page.waitForURL(/\/vending$/);
  await expect(page.getByText(/1[34] days left in your free trial/)).toBeVisible();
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
  await d.getByLabel("Selling price ($)").fill("2.30");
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

  // host payout for this month: 10% of sales ($13.80 → $1.38); tax is left to the business
  await page.goto("/vending/payouts");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Halifax" });
  await page.getByLabel("From", { exact: true }).fill(`${today.slice(0, 8)}01`);
  await page.getByLabel("To", { exact: true }).fill(today);
  await page.getByRole("button", { name: "Calculate" }).click();
  await expect(page.getByText("$1.38").first()).toBeVisible();
  await page.getByRole("button", { name: "Save payout" }).click();
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText(/paid \d{4}-/)).toBeVisible();

  await page.goto("/vending/profit");
  await expect(page.getByRole("cell", { name: "$13.80" }).first()).toBeVisible();

  // sticker page renders
  await page.goto(machineUrl.replace("/vending/machines/", "/print/machine/"));
  await expect(page.getByText("Scan to tell us")).toBeVisible();
  void request;
  void env;
});

test("card sales from a linked reader show up live on the machine", async ({ page, request }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(VENDOR.email);
  await page.getByLabel("Password").fill(VENDOR.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/vending$/);
  await expect(page.getByRole("heading", { name: "Live card sales" })).toBeVisible();
  await page.getByRole("button", { name: "Connect readers" }).click();
  await page.getByRole("button", { name: "Make my feed URL" }).click();
  const feed = page.getByRole("textbox", { name: "Sales feed URL" });
  await expect(feed).toHaveValue(/\/api\/vending\/feed\//);
  const url = new URL(await feed.inputValue());

  // link a reader to the machine
  const [m] = await db`select id from vending_machines where code = 'VM-0001' and organization_id = (select id from organizations where name = 'Island Vending')`;
  await page.goto(`/vending/machines/${m.id}`);
  await page.getByRole("button", { name: "Edit / move" }).click();
  await page.getByRole("dialog").getByLabel("Card reader ID").fill("NX-0042");
  await page.getByRole("dialog").getByRole("button", { name: /Save/ }).click();
  await expect(page.getByText("Live card sales on (reader NX-0042)")).toBeVisible();

  // the reader platform posts a sale, then retries it, then posts one for a reader we don't know
  const sale = { reader: "NX-0042", amount_cents: 325, id: "nx-txn-1" };
  expect((await request.post(url.pathname, { data: sale })).status()).toBe(200);
  const again = await (await request.post(url.pathname, { data: sale })).json();
  expect(again.results[0].result).toBe("duplicate");
  expect((await request.post(url.pathname, { data: { reader: "NOPE", amount_cents: 100, id: "x" } })).status()).toBe(422);
  expect((await request.post("/api/vending/feed/not-a-real-token-123456", { data: sale })).status()).toBe(404);

  await page.goto("/vending");
  await expect(page.getByText("$3.25").first()).toBeVisible();
  await expect(page.getByText("today, 1 sale")).toBeVisible();
  const [r] = await db`select channel, gross_cents, source from machine_revenue where external_ref = 'nx-txn-1'`;
  expect({ ...r, gross_cents: Number(r.gross_cents) }).toMatchObject({ channel: "card", gross_cents: 325, source: "card_feed" });
  const [je] = await db`select count(*)::int as n from journal_entries where source_type = 'machine_revenue' and source_id = (select id from machine_revenue where external_ref = 'nx-txn-1')`;
  expect(je.n).toBe(1); // booked to the books once, not twice
});

test("an owner runs a separate vending business next to the service business and switches between them", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("owner@rosswashes.test");
  await page.getByLabel("Password").fill("brand-new-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/dashboard/);
  await expect(page.getByRole("link", { name: "Restock board" })).toHaveCount(0); // service business: no vending menu
  await page.getByRole("button", { name: /Switch business/ }).click();
  await page.getByRole("menuitem", { name: "Add a business" }).click();
  await page.waitForURL(/\/businesses\/new/);
  await page.getByLabel("Business name").fill("Ross Vending");
  await page.getByRole("checkbox", { name: /Vending & kiosks/ }).check();
  await page.getByRole("button", { name: "Create business" }).click();
  await page.waitForURL(/\/vending$/);
  await expect(page.getByRole("button", { name: "Business: Ross Vending. Switch business" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Estimates" })).toHaveCount(0); // vending business: no service menu
  await page.goto("/customers");
  await expect(page.getByText("Jane Smith")).toHaveCount(0); // separate customers
  const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary"));
  expect(accent).toContain("58");
  // switch back
  await page.getByRole("button", { name: /Switch business/ }).click();
  await page.getByRole("menuitem", { name: /Ross' Washes/ }).click();
  await page.waitForURL(/\/dashboard/);
  await expect(page.getByRole("button", { name: "Business: Ross' Washes. Switch business" })).toBeVisible();
  await page.goto("/customers");
  await expect(page.getByText("Jane Smith").first()).toBeVisible();
  const [v] = await db`select billing_status from organizations where name = 'Ross Vending'`;
  expect(v.billing_status).toBe("exempt");
});
