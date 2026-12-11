import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });

const PW = "brand-new-password-1"; // set by 01-foundation's password reset test

/** A Ross' Washes customer at a mapped house, whose only visit was `daysAgo` days ago. Backdated so other specs never pick the job. */
async function pastCustomer(first: string, last: string, daysAgo: number, service: string, cents: number) {
  const [org] = await db`select id from organizations where name = 'Ross'' Washes'`;
  const email = `${first.toLowerCase()}@example.com`;
  const [c] = await db`
    insert into customers (organization_id, first_name, last_name, display_name, phone, phone_normalized, email)
    values (${org.id}, ${first}, ${last}, ${`${first} ${last}`}, ${"902-555-0178"}, ${"9025550178"}, ${email})
    returning id`;
  const [a] = await db`
    insert into addresses (organization_id, customer_id, line1, city, is_primary, lat, lng)
    values (${org.id}, ${c.id}, '40 Kent St', 'Charlottetown', true, 46.2353, -63.1287)
    returning id`;
  // Take the number from the business's job sequence, as the app does, so later jobs don't collide with it.
  const [{ n }] = await db`
    insert into number_sequences (organization_id, key, next_value) values (${org.id}, 'job', 1002)
    on conflict (organization_id, key) do update set next_value = number_sequences.next_value + 1
    returning next_value - 1 as n`;
  const at = `${daysAgo} days`;
  const [j] = await db`
    insert into jobs (organization_id, number, customer_id, address_id, title, status, starts_at, ends_at, completed_at, subtotal_cents, total_cents, confirmation_token, created_at, updated_at)
    values (${org.id}, ${n}, ${c.id}, ${a.id}, ${service}, 'completed', now() - ${at}::interval - interval '2 hours', now() - ${at}::interval, now() - ${at}::interval,
      ${cents}, ${cents}, md5(random()::text), now() - ${at}::interval, now() - ${at}::interval)
    returning id, number`;
  await db`insert into job_items (organization_id, job_id, name, quantity, unit_price_cents, tax_rate_bps, duration_minutes, line_total_cents, sort_order)
    values (${org.id}, ${j.id}, ${service}, 1, ${cents}, 0, 90, ${cents}, 0)`;
  return { customerId: c.id as string, jobNumber: Number(j.number), email };
}

test("customer page: when they're next due, book them again, knock on the neighbours' doors, and nothing is sent", async ({ page }) => {
  const nina = await pastCustomer("Nina", "Nextvisit", 380, "Window cleaning", 18000);
  const hal = await pastCustomer("Hal", "Hidden", 400, "Roof wash", 42000);
  await db`update customers set rebook_hidden_until = now() + interval '3 months' where id = ${hal.customerId}`;
  // Only what reaches these two customers: a door-map visit can remind a rep about their own revisits.
  const sent = async () => {
    const [{ n }] = await db`select (select count(*) from outbound_emails where to_address in (${nina.email}, ${hal.email}))
      + (select count(*) from messages where direction = 'outbound') as n`;
    return Number(n);
  };
  const sentBefore = await sent();

  await signIn(page, OWNER.email, PW);

  // Due: how far past their usual time, how often they come back, and Book again from the last visit.
  await page.goto(`/customers/${nina.customerId}`);
  await expect(page.getByRole("heading", { name: "Nina Nextvisit" })).toBeVisible();
  await expect(page.getByText("2 weeks overdue", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Every year by default · Last visit [A-Z][a-z]{2} \d{1,2}, \d{4}$/)).toBeVisible();
  await page.getByRole("link", { name: "Book again" }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/new\\?customer=${nina.customerId}&again=`));
  await expect(page.getByText(`Starting from job #${nina.jobNumber}`)).toBeVisible();
  await page.getByRole("button", { name: "Create job" }).click();
  await page.waitForURL(/\/jobs\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Window cleaning" })).toBeVisible();

  // Knock nearby opens the door map on the house, ringed.
  const knock = page.getByRole("link", { name: "Knock nearby" });
  await expect(knock).toHaveAttribute("href", "/canvassing?lat=46.2353&lng=-63.1287");
  await knock.click();
  await page.waitForURL(/\/canvassing\?lat=46\.2353&lng=-63\.1287$/);
  await expect(page.locator(".leaflet-tooltip.cv-here")).toHaveText("This job");

  // Booked now, so the line says so and Book again goes away.
  await page.goto(`/customers/${nina.customerId}`);
  await expect(page.getByText("Visit booked, no date yet", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Book again" })).toHaveCount(0);

  // Snoozed: say until when, and put them back on the list from here.
  await page.goto(`/customers/${hal.customerId}`);
  await expect(page.getByText(/^Snoozed until [A-Z][a-z]{2} \d{1,2}(, \d{4})?$/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Book again" })).toHaveCount(0);
  await page.getByRole("button", { name: "Show in Due for service" }).click();
  await expect(page.getByText("Hal Hidden is back in Due for service.")).toBeVisible();
  await expect(page.getByText("5 weeks overdue", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Book again" })).toBeVisible();
  await page.goto("/customers/due");
  // In their group's list; they may also be offered a slot in "On the way", near a job booked downtown.
  await expect(page.getByRole("region", { name: /^Overdue/ }).getByRole("link", { name: "Hal Hidden" })).toBeVisible();

  expect(await sent()).toBe(sentBefore);
});
