import { expect, test, type Page } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });
const PW = "brand-new-password-1";

/** Tick only this one agreement in the "Agreements to send" list. */
async function pickOnly(page: Page, name: string) {
  const labels = page.locator("label:has(button[role=checkbox])").filter({ hasText: /agreement/i });
  const n = await labels.count();
  for (let i = 0; i < n; i++) {
    const l = labels.nth(i);
    const box = l.locator("button[role=checkbox]");
    const want = (await l.innerText()).includes(name);
    if (((await box.getAttribute("aria-checked")) === "true") !== want) await box.click();
  }
}

async function draw(page: Page, label: string, nth = 0) {
  const pad = page.getByLabel(label).nth(nth);
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 150, box.y + 80, { steps: 8 });
  await page.mouse.up();
}

test("prepare a technician agreement, sign it in person, PDF saved on the profile", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  const [me] = await db`select id from "user" where email = ${OWNER.email}`;
  await page.goto(`/team/${me.id}`);
  const techRows = page.locator("li").filter({ hasText: "Technician agreement" });
  const before = await techRows.count();
  await page.getByRole("button", { name: "New agreement" }).click();
  await pickOnly(page, "Technician agreement (Canada)");
  await page.getByLabel("Reports to").fill("Pat Owner, Owner");
  await page.getByPlaceholder("$18.00 per hour").fill("$19.00 per hour");
  await page.getByRole("button", { name: "Prepare agreement" }).click();
  await expect(techRows).toHaveCount(before + 1); // the new one has appeared in the list
  const pending = page.locator("li").filter({ hasText: "Technician agreement" }).filter({ hasText: "waiting for a signature" });
  await expect(pending).toHaveCount(1); // a newer one replaces any older unsigned one
  await pending.getByRole("link", { name: "Sign in person" }).click();
  await page.waitForURL(/\/sign$/);
  await expect(page.getByRole("heading", { name: "Technician Employment Agreement" })).toBeVisible();
  await expect(page.getByText("$19.00 per hour").first()).toBeVisible();
  await draw(page, "Print your name here");
  await page.getByText("I have read and agree").click();
  await page.getByRole("button", { name: "Sign", exact: true }).click();
  await page.waitForURL(new RegExp(`/team/${me.id}$`));
  await expect(page.getByText(/Signed .* in person/).first()).toBeVisible();
  const [row] = await db`select id from staff_agreements where status = 'signed' order by signed_at desc limit 1`;
  const pdf = await page.request.get(`/api/staff-agreements/${row.id}/pdf`);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
});

test("a minor's agreement needs a co-signer, signing by link", async ({ page, browser }) => {
  await signIn(page, OWNER.email, PW);
  const [me] = await db`select id from "user" where email = ${OWNER.email}`;
  await page.goto(`/team/${me.id}`);
  const [{ n: before }] = await db`select count(*)::int n from staff_agreements where title like 'Sales%'`;
  await page.getByRole("button", { name: "New agreement" }).click();
  await pickOnly(page, "Sales rep agreement (Canada)");
  await page.getByLabel("Reports to").fill("Pat Owner, Owner");
  await page.getByPlaceholder("$18.00 per hour").fill("$16.00 per hour");
  await page.getByLabel("Commission, one-time job").fill("15% of the job price");
  await page.getByText("This employee is a minor.").click();
  await page.getByLabel("Parent or guardian's name").fill("Gail Guardian");
  await page.getByRole("button", { name: "Prepare agreement" }).click();
  await expect.poll(async () => (await db`select count(*)::int n from staff_agreements where title like 'Sales%'`)[0].n).toBe(before + 1);
  const [row] = await db`select public_token from staff_agreements order by created_at desc limit 1`;

  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(`/p/staff/${row.public_token}`);
  await expect(p.getByText("Parent or Guardian Consent")).toBeVisible();
  await p.getByText("have read and agree").click();
  await p.getByRole("button", { name: "Sign", exact: true }).click();
  await expect(p.getByText("The parent or guardian needs to print their name")).toBeVisible();
  await draw(p, "Print your name here", 0);
  await draw(p, "Print your name here", 1);
  await p.getByRole("button", { name: "Sign", exact: true }).click();
  await expect(p.getByText("Signed. Thank you.")).toBeVisible();
  const dl = await p.request.get(`/api/staff-agreements/${row.public_token}/pdf`);
  expect(dl.status()).toBe(200);
  await ctx.close();
});
