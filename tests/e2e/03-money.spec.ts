import path from "node:path";
import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });
const PW = "brand-new-password-1";

test("invoice a completed job, collect payments, refund, and see it in the books", async ({ page, browser }) => {
  await signIn(page, OWNER.email, PW);
  const [job] = await db`select id from jobs where status = 'completed' order by created_at desc limit 1`;
  await page.goto(`/jobs/${job.id}`);
  await page.getByRole("button", { name: "Create invoice" }).click();
  await page.waitForURL(/\/invoices\/[0-9a-f-]+$/);
  await expect(page.getByText(/This is a draft/)).toBeVisible();

  // Issue & email from Gmail: the invoice is issued and a ready-written message opens
  await page.context().route("https://mail.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: "Gmail" }));
  const gmail = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Issue & email" }).click();
  await page.getByRole("menuitem", { name: "Email from Gmail" }).click();
  const tab = await gmail;
  await expect(page.getByText("Invoice marked as sent")).toBeVisible();
  await expect.poll(() => tab.url()).toContain("mail.google.com/mail/?view=cm");
  await tab.close();
  await page.reload();
  await expect(page.getByText("Unpaid").first()).toBeVisible();

  // Customer view: no card option (Stripe not connected), shows balance
  const [inv] = await db`select public_token, id from invoices order by created_at desc limit 1`;
  const ctx = await browser.newContext();
  const cust = await ctx.newPage();
  await cust.goto(`/p/invoice/${inv.public_token}`);
  await expect(cust.getByText("Amount due").first()).toBeVisible();
  await expect(cust.getByText(/Online card payment isn't available/)).toBeVisible();
  await expect(cust.getByText("$425.50").first()).toBeVisible();
  await ctx.close();

  // Partial e-Transfer
  await page.getByRole("button", { name: "Record payment" }).click();
  await page.getByLabel("Amount ($)").fill("200");
  await page.getByLabel("Reference").fill("ET-123");
  await page.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Payment recorded")).toBeVisible();
  await expect(page.getByText("Partly paid").first()).toBeVisible();

  // Rest in cash with a tip
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByLabel("Amount ($)")).toHaveValue("225.50");
  await page.getByLabel("Tip ($)").fill("20");
  await page.getByLabel("Method").selectOption("cash");
  await page.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByRole("heading", { name: /Invoice #\d+/ }).getByText("Paid")).toBeVisible();

  // Refund $23 of the cash payment
  await page.getByRole("button", { name: "Refund" }).first().click();
  await page.getByRole("dialog").getByLabel("Amount ($)").fill("23");
  await page.getByRole("dialog").getByLabel("Reason").fill("Missed one window");
  await page.getByRole("dialog").getByRole("button", { name: "Refund" }).click();
  await expect(page.getByText("Refund recorded")).toBeVisible();

  // Books: revenue 370, refund 20 (pre-tax)
  await page.goto("/profit");
  await expect(page.getByText("Service revenue")).toBeVisible();
  await expect(page.getByRole("row", { name: /Service revenue/ })).toContainText("$370.00");
  await expect(page.getByRole("row", { name: /Refunds & returns/ })).toContainText("$20.00");
});

test("expense with a receipt photo is recorded", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/expenses?new=1");
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Attach receipt").setInputFiles(path.join(__dirname, "receipt.png"));
  await expect(dlg.getByText("Receipt attached")).toBeVisible();
  await dlg.getByLabel("Paid to").fill("Canadian Tire");
  await dlg.getByLabel("Amount ($)").fill("46");
  await dlg.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByText("Expense saved")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Canadian Tire", exact: true })).toBeVisible();
  await expect(page.getByLabel("Open receipt")).toBeVisible();
  await expect(page.getByRole("cell", { name: "$46.00" })).toBeVisible();
});

test("reports export CSV", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/reports?r=top_customers&range=year");
  await expect(page.getByRole("cell", { name: "Jane Smith" })).toBeVisible();
  const dl = page.waitForEvent("download");
  await page.getByRole("link", { name: "CSV" }).click();
  const f = await dl;
  const text = Buffer.concat(await (await f.createReadStream()).toArray()).toString();
  expect(text).toContain("Jane Smith");
  expect(text).toContain("370.00");
});
