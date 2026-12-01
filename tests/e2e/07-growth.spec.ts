import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });
const PW = "brand-new-password-1";

test("public quote form → lead; QR code in settings; automations can be switched on", async ({ page, browser }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/quote-form");
  await expect(page.getByRole("img", { name: "QR code for the quote form" })).toBeVisible();
  const link = await page.getByRole("textbox", { name: "Link to share", exact: true }).inputValue();
  expect(link).toMatch(/\/q\/[a-z0-9-]+\?src=website$/);

  const ctx = await browser.newContext();
  const visitor = await ctx.newPage();
  await visitor.goto(link.replace(/^https?:\/\/[^/]+/, "").replace("src=website", "src=qr"));
  await expect(visitor.getByRole("heading", { name: "Ross' Washes" })).toBeVisible();
  await visitor.getByRole("button", { name: "Request my quote" }).click();
  await expect(visitor.getByText("Enter your name")).toBeVisible();
  await visitor.getByLabel("Your name").fill("Pat Visitor");
  await visitor.getByLabel("Phone").fill("902-555-0188");
  await visitor.getByLabel("Street address").fill("9 Shore Rd");
  await visitor.getByLabel("Town").fill("Cornwall");
  await visitor.getByLabel("Window Cleaning").check();
  await visitor.getByText(/may send me occasional offers/).click();
  await visitor.getByRole("button", { name: "Request my quote" }).click();
  await expect(visitor.getByText("Thanks! We got your request.")).toBeVisible();
  await ctx.close();

  const [lead] = await db`select l.id, l.marketing_consent_at, s.key from leads l left join lead_sources s on s.id = l.source_id where l.display_name = 'Pat Visitor'`;
  expect(lead.key).toBe("qr");
  expect(lead.marketing_consent_at).not.toBeNull();
  await page.goto(`/leads/${lead.id}`);
  await expect(page.getByText("Cornwall").first()).toBeVisible();

  await page.goto("/automations");
  await expect(page.getByText("Texting and email aren't connected")).toBeVisible();
  await page.getByRole("button", { name: "Edit Appointment reminder" }).click();
  await page.getByRole("switch", { name: "Turn Appointment reminder on" }).click();
  await page.getByLabel("Send hours before").fill("18");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Automation on")).toBeVisible();
  await expect.poll(async () => (await db`select enabled from automations where recipe = 'appointment_reminder'`)[0].enabled).toBe(true);
  await page.goto("/automations");
  await expect(page.getByText(/Before a scheduled job · 18 hours before/)).toBeVisible();
  const [a] = await db`select enabled, offset_minutes from automations where recipe = 'appointment_reminder'`;
  expect(a).toMatchObject({ enabled: true, offset_minutes: -1080 });
});
