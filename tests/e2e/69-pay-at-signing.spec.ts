import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("ask for a deposit on a proposal, they sign, see what's due, and the paid deposit shows on both sides", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Dana Deposit", email: "dana@deposit.test", password: "deposits-pass-123" }, "Harbour Deposits");
  await db`update organizations set phone = '9025550191' where id = ${org}`;
  const item = (id: string, name: string, cents: number, monthly: boolean, optional = false) => ({ id, name, details: "", quantity: 1, cents, monthly, optional });
  const body = { sections: [{ id: "sect1", heading: "What you get", text: "A new website that opens properly on a phone, and somebody to keep it that way." }], items: [item("site1", "Website", 285_000, false), item("copy1", "Photos of your crew", 45_000, false, true), item("care1", "Care plan", 12_900, true)], taxBps: 1500, taxName: "HST", months: 0, terms: "The part marked due when you sign is paid by card right after signing." };
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, email, phone, city) values (${org}, 'MacPhee Plumbing', 'Pat MacPhee', 'pat@macphee2.test', '9025550178', 'Summerside') returning id`;
  const [r] = await db`insert into outbound_proposals (organization_id, number, prospect_id, company, title, body) values (${org}, 1, ${p.id}, 'MacPhee Plumbing', 'A new website', ${db.json(body)}) returning id`;

  await page.goto(`/outbound/proposals/${r.id}`);
  await page.getByRole("tab", { name: "Price" }).click();
  await expect(page.getByText("They sign, and you make the invoice yourself afterwards.")).toBeVisible();
  await page.getByLabel("How much of the one-time price").selectOption("50");
  await page.getByRole("checkbox", { name: "The first month" }).click();
  // Half of 3,277.50 and 148.35 for the first month.
  await expect(page.getByText(/They pay \$1,787\.10 by card right after signing\. The other \$1,638\.75 stays on their invoice/)).toBeVisible();
  const seen = page.getByRole("region", { name: "What they see" });
  await expect(seen.getByText("50% of the one-time price and the first month")).toBeVisible();
  await page.getByText("Paid when they sign").scrollIntoViewIfNeeded();
  await shot(page, "pay-editor");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy link instead" }).click();
  await expect(page.getByText("Link copied")).toBeVisible();
  const url = await page.evaluate(() => navigator.clipboard.readText());

  const ctx = await browser.newContext({ timezoneId: "America/Halifax" });
  const g = await ctx.newPage();
  const errors: string[] = [];
  g.on("pageerror", (e) => errors.push(e.message));
  const path = new URL(url).pathname;
  await g.goto(path);
  await expect(g.getByText("$1,787.10", { exact: true })).toBeVisible();
  await g.getByRole("checkbox", { name: "Add Photos of your crew" }).click();
  await expect(g.getByText("$2,045.85").first()).toBeVisible();
  await g.getByRole("checkbox", { name: "Add Photos of your crew" }).click();
  await shot(g, "pay-public");
  await g.getByLabel("Draw your signature").scrollIntoViewIfNeeded();
  const box = (await g.getByLabel("Draw your signature").boundingBox())!;
  await g.mouse.move(box.x + 30, box.y + 60);
  await g.mouse.down();
  for (const [x, y] of [[60, 20], [80, 80], [110, 30], [140, 70], [200, 45]]) await g.mouse.move(box.x + x, box.y + y, { steps: 6 });
  await g.mouse.up();
  await g.getByRole("checkbox", { name: /I agree to this proposal/ }).click();
  await g.getByRole("button", { name: "Sign, then pay $1,787.10" }).click();
  await expect(g.getByRole("heading", { name: "$1,787.10 is due now" })).toBeVisible();
  await shot(g, "pay-due");
  await g.goto(`${path}?checkout=cancelled`);
  await expect(g.getByText("nothing was charged")).toBeVisible();
  await g.goto(`${path}?checkout=success`);
  await expect(g.getByText("waiting for your payment to be confirmed")).toBeVisible();
  await shot(g, "pay-waiting");

  await page.reload();
  await expect(page.getByText(/They haven't paid the \$1,787\.10 due at signing yet/)).toBeVisible();
  await shot(page, "pay-owed");
  // The deposit comes in by e-transfer, and their page notices by itself.
  await page.getByRole("link", { name: /Open invoice/ }).click();
  await page.waitForURL(/\/invoices\//);
  const [inv] = await db`select invoice_id from outbound_proposals where id = ${r.id}`;
  await db`insert into payments (organization_id, invoice_id, customer_id, provider, method, status, amount_cents, received_at) select ${org}, id, customer_id, 'manual', 'etransfer', 'succeeded', 178710, now() from invoices where id = ${inv.invoice_id}`;
  await db`update invoices set amount_paid_cents = 178710, status = 'partially_paid' where id = ${inv.invoice_id}`;
  await expect(g.getByText("Signed, and $1,787.10 is paid. Thank you")).toBeVisible({ timeout: 15_000 });
  await expect(g.getByText(/The other \$1,638\.75 is on/)).toBeVisible();
  await shot(g, "pay-paid");
  await g.getByRole("link", { name: "your invoice" }).click();
  await expect(g.getByText("$1,638.75").first()).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();
  await page.goto(`/outbound/proposals/${r.id}`);
  await expect(page.getByText("$1,787.10 is paid, and $1,638.75 is still owed.")).toBeVisible();
  await shot(page, "pay-staff");
});
