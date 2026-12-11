import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });

const PW = "brand-new-password-1"; // set by 01-foundation's password reset test

test("owner turns referrals on, a customer shares their link, the neighbour's request is credited to them", async ({ page, request }) => {
  const [c] = await db`select id, display_name, email from customers where deleted_at is null and email is not null order by created_at limit 1`;
  const hubToken = `e2eReferralHub${Math.random().toString(36).slice(2, 12)}`;
  await db`update customers set portal_token = ${hubToken} where id = ${c.id}`;
  const [{ n: emailsBefore }] = await db`select count(*)::int as n from outbound_emails where lower(to_address) = lower(${c.email})`;

  // Off by default: the customer's page shows no referral card.
  await page.goto(`/p/hub/${hubToken}`);
  await expect(page.getByRole("heading", { name: /^Hi / })).toBeVisible();
  await expect(page.getByText("Refer a neighbour")).toHaveCount(0);

  await signIn(page, OWNER.email, PW);
  await page.goto("/customers/referrals");
  await page.getByLabel("Thank-you shown to customers").fill("$25 off your next visit");
  await page.getByRole("switch", { name: "Let customers refer neighbours" }).click();
  await expect(page.getByText("Saved").first()).toBeVisible();

  await page.goto(`/p/hub/${hubToken}`);
  await expect(page.getByText("Refer a neighbour")).toBeVisible();
  await expect(page.getByText("$25 off your next visit")).toBeVisible();
  const link = (await page.getByText(/\/refer\/[A-Z2-9]{10}$/).first().innerText()).trim();
  const path = new URL(link).pathname;

  // The neighbour follows the link to the quote form and sends a request.
  const hop = await request.get(path, { maxRedirects: 0 });
  expect(hop.status()).toBe(302);
  expect(hop.headers().location).toContain("?ref=");
  await page.goto(new URL(hop.headers().location, "http://localhost").pathname + new URL(hop.headers().location, "http://localhost").search);
  await expect(page.getByText("A neighbour sent you here")).toBeVisible();
  await page.getByLabel("Your name").fill("Nina Neighbour");
  await page.getByLabel("Phone").fill("9025550188");
  await page.getByRole("button", { name: "Request my quote" }).click();
  await expect(page.getByText("We got your request")).toBeVisible();

  const [lead] = await db`select referred_by_customer_id as by from leads where display_name = 'Nina Neighbour' order by created_at desc limit 1`;
  expect(lead.by).toBe(c.id);

  // The owner sees it, credited to the customer, and nothing was sent to that customer.
  await page.goto("/customers/referrals");
  await expect(page.getByRole("link", { name: c.display_name })).toBeVisible();
  await expect(page.getByText("Nina Neighbour")).toBeVisible();
  const [{ n: emailsAfter }] = await db`select count(*)::int as n from outbound_emails where lower(to_address) = lower(${c.email})`;
  expect(emailsAfter).toBe(emailsBefore);
});
