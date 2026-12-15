import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });

const PW = "brand-new-password-1"; // set by 01-foundation's password reset test

const t = { jobId: "", jobToken: "", invoiceId: "", invoiceToken: "" };

test.beforeAll(async () => {
  // A finished job of Ross' Washes that has a customer-visible invoice.
  const [r] = await db`
    select j.id as job_id, j.confirmation_token as job_token, i.id as invoice_id, i.public_token as invoice_token
    from invoices i join jobs j on j.id = i.job_id join organizations o on o.id = i.organization_id
    where o.name = 'Ross'' Washes' and i.status in ('open', 'partially_paid', 'paid') and j.deleted_at is null
    order by i.created_at limit 1`;
  Object.assign(t, { jobId: r.job_id, jobToken: r.job_token, invoiceId: r.invoice_id, invoiceToken: r.invoice_token });
});

test("a before and an after photo show on the customer's job page, in a drag-to-compare look", async ({ page, browser }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto(`/jobs/${t.jobId}`);
  await page.locator(`input[type=file][aria-label="Before photos"]`).setInputFiles("tests/e2e/house.png");
  await expect.poll(async () => Number((await db`select count(*) as n from files where entity_id = ${t.jobId} and kind = 'photo_before' and deleted_at is null`)[0].n)).toBe(1);
  await page.locator(`input[type=file][aria-label="After photos"]`).setInputFiles("tests/e2e/receipt.png");
  await expect.poll(async () => Number((await db`select count(*) as n from files where entity_id = ${t.jobId} and kind = 'photo_after' and deleted_at is null`)[0].n)).toBe(1);

  const ctx = await browser.newContext();
  const cust = await ctx.newPage();
  await cust.goto(`/p/job/${t.jobToken}`);
  await expect(cust.getByRole("heading", { name: "Before and after" })).toBeVisible();
  await expect(cust.getByLabel("Drag to compare the before and after photos")).toBeAttached();
  // The photos load through the customer's own link, and only that link.
  // The slider also holds a print-only side by side copy, so each photo appears twice.
  const srcs = [...new Set(await cust.locator("figure img").evaluateAll((els) => els.map((e) => (e as HTMLImageElement).getAttribute("src"))))];
  expect(srcs.length).toBe(2);
  for (const s of srcs) {
    const res = await cust.request.get(s!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toMatch(/^image\//);
  }
  const bad = await cust.request.get(`/p/job/${t.jobToken}/photo/00000000-0000-4000-8000-000000000000`);
  expect(bad.status()).toBe(404);
  await ctx.close();
});

test("the business picks a template, and puts the photos on its invoices", async ({ page, browser }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/documents");
  await expect(page.getByText("Before & after photos").first()).toBeVisible();
  for (const name of ["Side by side", "Drag to compare", "Stacked", "Polaroids", "Diagonal split", "Film strip"]) {
    await expect(page.getByRole("button", { name: new RegExp(name) })).toBeVisible();
  }
  await page.getByRole("button", { name: /Polaroids/ }).click();
  await page.getByLabel(/Put them on every invoice/).check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Saved\./)).toBeVisible();

  // The customer's job page now uses the template.
  const ctx = await browser.newContext();
  const cust = await ctx.newPage();
  await cust.goto(`/p/job/${t.jobToken}`);
  await expect(cust.getByLabel("Drag to compare the before and after photos")).toHaveCount(0);
  await expect(cust.locator("figcaption", { hasText: "Before" })).toBeVisible();
  // And their invoice carries the photos.
  await cust.goto(`/p/invoice/${t.invoiceToken}`);
  await expect(cust.getByText("Before & after")).toBeVisible();
  await expect(cust.locator("figcaption", { hasText: "After" })).toBeVisible();
  await ctx.close();
});

test("one invoice can use another look, or leave the photos off", async ({ page, browser }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto(`/invoices/${t.invoiceId}`);
  await expect(page.getByText("Before & after photos").first()).toBeVisible();
  await page.getByLabel("Look for this invoice").selectOption({ label: "Film strip" });
  await expect.poll(async () => (await db`select before_after_layout as l from invoices where id = ${t.invoiceId}`)[0].l).toBe("filmstrip");

  const ctx = await browser.newContext();
  const cust = await ctx.newPage();
  await cust.goto(`/p/invoice/${t.invoiceToken}`);
  await expect(cust.getByText("Before & after")).toBeVisible();
  await expect(cust.locator("figcaption")).toHaveCount(0); // film strip has tags, not captions

  await page.getByLabel("Look for this invoice").selectOption({ label: "No photos" });
  await expect.poll(async () => (await db`select before_after_layout as l from invoices where id = ${t.invoiceId}`)[0].l).toBe("none");
  await cust.reload();
  await expect(cust.getByText("Before & after")).toHaveCount(0);
  await ctx.close();

});

test("photos can be added right on the invoice, and a customer made from the picker lands on the estimate", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto(`/invoices/${t.invoiceId}`);
  await page.locator(`input[type=file][aria-label="Before photos"]`).setInputFiles("tests/e2e/house.png");
  await expect.poll(async () => Number((await db`select count(*) as n from files where entity_type = 'invoice' and entity_id = ${t.invoiceId} and kind = 'photo_before' and deleted_at is null`)[0].n)).toBe(1);
  await page.locator(`input[type=file][aria-label="After photos"]`).setInputFiles("tests/e2e/receipt.png");
  await expect.poll(async () => Number((await db`select count(*) as n from files where entity_type = 'invoice' and entity_id = ${t.invoiceId} and kind = 'photo_after' and deleted_at is null`)[0].n)).toBe(1);
  await page.reload();
  await expect(page.getByRole("img", { name: "Before photo" })).toBeVisible();

  await page.goto("/estimates/new");
  await page.getByRole("button", { name: "Choose a customer…" }).click();
  await page.getByLabel("Search customers").fill("Zelda Newperson");
  await page.getByRole("button", { name: 'Create customer "Zelda Newperson"' }).click();
  await page.getByRole("dialog").getByLabel("Phone").fill("9025550987");
  await page.getByRole("dialog").getByRole("button", { name: "Add customer" }).click();
  await expect(page.getByRole("button", { name: /Zelda Newperson/ })).toBeVisible();
  await expect.poll(async () => Number((await db`select count(*) as n from customers where last_name = 'Newperson'`)[0].n)).toBe(1);
});

test("the dashboard to-do takes a task with one Enter and checks it off", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/dashboard");
  await page.getByLabel("New task").fill("Call the paint supplier");
  await page.getByRole("button", { name: "Tomorrow" }).click();
  await page.getByLabel("New task").press("Enter");
  await expect(page.getByText("Call the paint supplier")).toBeVisible();
  await expect(page.getByText(/^Due /).first()).toBeVisible();
  await page.getByRole("button", { name: "Check off Call the paint supplier" }).click();
  await expect(page.getByText("Call the paint supplier")).toBeHidden();
  await expect.poll(async () => Number((await db`select count(*) as n from tasks where title = 'Call the paint supplier' and completed_at is not null`)[0].n)).toBe(1);
});
