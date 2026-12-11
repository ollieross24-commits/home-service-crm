import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });

const PW = "brand-new-password-1"; // set by 01-foundation's password reset test

/** A Ross' Washes customer whose only visit was `daysAgo` days ago. Backdated so later specs never pick these jobs. */
async function pastCustomer(first: string, last: string, daysAgo: number, service: string, cents: number) {
  const [org] = await db`select id from organizations where name = 'Ross'' Washes'`;
  const [c] = await db`
    insert into customers (organization_id, first_name, last_name, display_name, phone, phone_normalized, email)
    values (${org.id}, ${first}, ${last}, ${`${first} ${last}`}, ${"902-555-0177"}, ${"9025550177"}, ${`${first.toLowerCase()}@example.com`})
    returning id`;
  await db`insert into addresses (organization_id, customer_id, line1, city, is_primary) values (${org.id}, ${c.id}, '12 Water St', 'Charlottetown', true)`;
  // Take the number from the business's job sequence, as the app does, so later jobs don't collide with it.
  const [{ n }] = await db`
    insert into number_sequences (organization_id, key, next_value) values (${org.id}, 'job', 1002)
    on conflict (organization_id, key) do update set next_value = number_sequences.next_value + 1
    returning next_value - 1 as n`;
  const at = `${daysAgo} days`;
  const [j] = await db`
    insert into jobs (organization_id, number, customer_id, title, status, starts_at, ends_at, completed_at, subtotal_cents, total_cents, confirmation_token, created_at, updated_at)
    values (${org.id}, ${n}, ${c.id}, ${service}, 'completed', now() - ${at}::interval - interval '2 hours', now() - ${at}::interval, now() - ${at}::interval,
      ${cents}, ${cents}, md5(random()::text), now() - ${at}::interval, now() - ${at}::interval)
    returning id, number`;
  await db`insert into job_items (organization_id, job_id, name, quantity, unit_price_cents, tax_rate_bps, duration_minutes, line_total_cents, sort_order)
    values (${org.id}, ${j.id}, ${service}, 1, ${cents}, 0, 90, ${cents}, 0)`;
  return { customerId: c.id as string, jobNumber: Number(j.number) };
}

test("due for service: book a customer again from their last visit, snooze another, and nothing is sent", async ({ page }) => {
  const rita = await pastCustomer("Rita", "Rebook", 380, "Gutter cleaning", 24000);
  await pastCustomer("Sam", "Snooze", 400, "House wash", 31000);
  const sentBefore = await db`select (select count(*) from outbound_emails) + (select count(*) from messages where direction = 'outbound') as n`;

  await signIn(page, OWNER.email, PW);
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: /Due for service/ })).toBeVisible();
  await page.getByRole("link", { name: /Due for service/ }).click();
  await expect(page).toHaveURL(/\/customers\/due$/);
  await expect(page.getByRole("heading", { name: "Due for service" })).toBeVisible();

  const ritaRow = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Rita Rebook" }) });
  await expect(ritaRow.getByText("2 weeks overdue")).toBeVisible();
  await expect(ritaRow.getByText("$240")).toBeVisible();
  await expect(ritaRow.getByRole("link", { name: "Text" })).toHaveAttribute("href", /^sms:\+19025550177\?&body=Hi%20Rita/);

  // Book again starts a new job from the last one.
  await ritaRow.getByRole("link", { name: "Book again" }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/new\\?customer=${rita.customerId}&again=`));
  await expect(page.getByText(`Starting from job #${rita.jobNumber}`)).toBeVisible();
  await expect(page.getByLabel("Job title")).toHaveValue("Gutter cleaning");
  await expect(page.getByLabel("Item 1 name")).toHaveValue("Gutter cleaning");
  await expect(page.getByLabel("Item 1 price")).toHaveValue("240.00");
  await page.getByRole("button", { name: "Create job" }).click();
  await page.waitForURL(/\/jobs\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Gutter cleaning" })).toBeVisible();

  // Booked customers leave the list.
  await page.goto("/customers/due");
  await expect(page.getByRole("link", { name: "Rita Rebook" })).toHaveCount(0);

  // Snooze, then bring them back from the hidden list.
  await page.getByRole("button", { name: "Snooze or hide Sam Snooze" }).click();
  await page.getByRole("menuitem", { name: "Snooze 3 months" }).click();
  await expect(page.getByText("Sam Snooze is snoozed for 3 months.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Sam Snooze" }) }).getByRole("link", { name: "Book again" })).toHaveCount(0);
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await page.getByRole("listitem").filter({ hasText: "Sam Snooze" }).getByRole("button", { name: "Show again" }).click();
  await expect(page.getByText("Sam Snooze is back in Due for service.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Sam Snooze" }) }).getByRole("link", { name: "Book again" })).toBeVisible();

  const sentAfter = await db`select (select count(*) from outbound_emails) + (select count(*) from messages where direction = 'outbound') as n`;
  expect(Number(sentAfter[0].n)).toBe(Number(sentBefore[0].n));
});
