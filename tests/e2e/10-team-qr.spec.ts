import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { db, OWNER, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });
const PW = "brand-new-password-1"; // set by 01-foundation's password reset test
const TECH = { email: "keegan@rosswashes.test", password: "keegan-password-1" };

test("a tracked QR code counts scans and tags the lead with its offer", async ({ page, browser }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/quote-form");
  await page.getByRole("button", { name: "New code" }).click();
  await page.getByLabel("Name").fill("Main St yard sign");
  await page.getByLabel("Offer on the sign (optional)").fill("$50 off your first wash");
  await page.getByRole("button", { name: "Create code" }).click();
  await expect(page.getByText("Main St yard sign")).toBeVisible();
  const [link] = await db`select id, code from tracking_links where name = 'Main St yard sign'`;

  // someone scans the printed code with their phone
  const ctx = await browser.newContext();
  const phone = await ctx.newPage();
  await phone.goto(`/r/${link.code}`);
  await expect(phone).toHaveURL(new RegExp(`t=${link.code}`));
  await phone.getByLabel("Your name").fill("Sign Scanner");
  await phone.getByLabel("Phone").fill("902-555-0188");
  await phone.getByRole("button", { name: /quote/i }).click();
  await expect(phone.getByText(/Thanks! We got your request/)).toBeVisible();
  await ctx.close();

  const [lead] = await db`select tracking_link_id, message, utm_campaign from leads where display_name = 'Sign Scanner'`;
  expect(lead.tracking_link_id).toBe(link.id);
  expect(lead.message).toContain("$50 off your first wash");
  expect(lead.utm_campaign).toBe("Main St yard sign");

  await page.reload();
  const row = page.getByRole("listitem").filter({ hasText: "Main St yard sign" });
  await expect(row.getByText("Scans").locator("..")).toContainText("1");
  await expect(row.getByText("Leads").locator("..")).toContainText("1");
});

async function printName(page: Page) {
  const pad = page.getByLabel("Print your name here");
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + 110, { steps: 8 });
  await page.mouse.up();
}

test("a new hire signs the agreement and ticks off training from their phone", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/team");
  await page.getByRole("tab", { name: "Onboarding" }).click();
  await page.getByRole("tab", { name: "Agreements" }).click();
  await page.getByRole("button", { name: "Add agreement" }).first().click();
  await page.getByRole("dialog").getByLabel("Title").fill("Contractor agreement");
  await page.getByRole("dialog").getByLabel("Or paste the agreement text").fill("I agree to wear safety gear on every ladder job.");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // a second agreement is the business's own PDF
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]).drawText("Ladder safety policy");
  await page.getByRole("button", { name: "Add agreement" }).first().click();
  await page.getByRole("dialog").getByLabel("Title").fill("Safety policy");
  await page.getByRole("dialog").getByLabel("Upload agreement PDF").setInputFiles({ name: "safety-policy.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /PDF: safety-policy\.pdf/ })).toBeVisible();
  await signOut(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Email").fill(TECH.email);
  await page.getByLabel("Password").fill(TECH.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/(dashboard|field)/);
  await page.goto("/field");
  await page.getByRole("link", { name: /to finish before you start/i }).click();
  await page.waitForURL(/\/onboarding$/);
  await expect(page.getByText("I agree to wear safety gear")).toBeVisible();
  await expect(page.getByText("Sign these 2 agreements together")).toBeVisible();
  await page.getByLabel("Your full name").fill("Keegan Woikin");
  await printName(page);
  await page.getByText(/I have read and agree to all 2/).click();
  await page.getByRole("button", { name: "Sign", exact: true }).click();
  await expect(page.getByText(/Signed as Keegan Woikin/).first()).toBeVisible();
  const rows = await db`select signed_name, signed_body, signature_image from onboarding_completions order by completed_at desc limit 2`;
  expect(rows).toHaveLength(2);
  expect(rows.every((c) => c.signed_name === "Keegan Woikin" && String(c.signature_image).startsWith("data:image/png"))).toBe(true);
  expect(rows.map((c) => c.signed_body).join(" ")).toContain("safety gear");
  expect(rows.map((c) => c.signed_body).join(" ")).toContain("PDF document: safety-policy.pdf");
});

test("invoice every finished job in one go, then share the customer's hub", async ({ page, browser }) => {
  // make one finished job unbilled again
  const [j] = await db`select j.id, j.customer_id from jobs j join invoices i on i.job_id = j.id where j.status = 'completed' and i.status <> 'void' and j.total_cents > 0 order by j.completed_at desc limit 1`;
  await db`update invoices set status = 'void' where job_id = ${j.id}`;

  await signIn(page, OWNER.email, PW);
  await page.goto("/invoices");
  await page.getByRole("link", { name: "Invoice finished jobs" }).click();
  await page.waitForURL(/\/invoices\/batch$/);
  await page.getByLabel("Email each customer their invoice now").click(); // off: just create them
  await page.getByRole("button", { name: /^Create \d+ invoices?$/ }).click();
  await expect(page.getByText(/invoices? created/).first()).toBeVisible();
  const [inv] = await db`select status from invoices where job_id = ${j.id} and status <> 'void'`;
  expect(inv.status).toBe("open");
  await expect(page.getByText("Nothing to invoice")).toBeVisible();

  // client hub
  await page.goto(`/customers/${j.customer_id}`);
  const btn = page.getByRole("button", { name: "Client hub link" });
  await btn.click();
  await expect(btn).toHaveAttribute("data-hub-url", /\/p\/hub\//);
  const hub = new URL((await btn.getAttribute("data-hub-url"))!);
  const ctx = await browser.newContext();
  const visitor = await ctx.newPage();
  await visitor.goto(hub.pathname);
  await expect(visitor.getByRole("heading", { name: /^Hi / })).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "Invoices" })).toBeVisible();
  await expect(visitor.getByRole("link", { name: "Request a quote" })).toBeVisible();
  await visitor.goto("/p/hub/not-a-real-token-at-all-123");
  await expect(visitor.getByText(/not found|404/i).first()).toBeVisible();
  await ctx.close();
});
