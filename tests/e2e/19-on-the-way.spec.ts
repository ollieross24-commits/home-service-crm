import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });

const PW = "brand-new-password-1"; // set by 01-foundation's password reset test
const HOUR = 3600_000;
const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

type Org = { id: string; timezone: string; business_hours: Record<string, { open: string; close: string } | null> | null };

/** A time's local day (YYYY-MM-DD) where the business is. */
const localDay = (ms: number, tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** A YYYY-MM-DD day worded like the app does ("Mon, Dec 14" or "Monday, Dec 14"). */
const dayWords = (day: string, weekday: "short" | "long") =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday, month: "short", day: "numeric" }).format(new Date(`${day}T12:00:00Z`));
/** Same rounding as the app's forecast cells. */
const cellOf = (lat: number, lng: number) => {
  const la = Math.round(lat * 10) / 10;
  const lo = Math.round(lng * 10) / 10;
  return { key: `${la.toFixed(1)},${lo.toFixed(1)}`, lat: la, lng: lo };
};

// Main Street, Montague: well away from the other tests' Charlottetown jobs, so this is the only route out here.
const BOOKED = { lat: 46.166, lng: -62.648 };
const NEIGHBOUR = { lat: 46.1662, lng: -62.6485 };

const seeded = { cells: [] as string[], customers: [] as string[] };

test.afterAll(async () => {
  // Let the app go back to real forecasts, and take this test's customers and jobs off the books so a rerun starts clean.
  if (seeded.cells.length) await db`delete from weather_forecasts where cell in ${db(seeded.cells)}`;
  if (seeded.customers.length) {
    await db`update job_assignments set active = false, during = null where job_id in (select id from jobs where customer_id in ${db(seeded.customers)})`;
    await db`update jobs set deleted_at = now() where customer_id in ${db(seeded.customers)}`;
    await db`update addresses set deleted_at = now() where customer_id in ${db(seeded.customers)}`;
    await db`update customers set deleted_at = now() where id in ${db(seeded.customers)}`;
  }
});

/** The first open day at least three days out with nothing booked on it yet, so this test's route is the only one that day. */
async function quietDay(org: Org) {
  const today = localDay(Date.now(), org.timezone);
  for (let i = 3; i < 10; i++) {
    const day = shiftDay(today, i);
    if (!org.business_hours?.[DAY_KEYS[new Date(`${day}T12:00:00Z`).getUTCDay()]]) continue;
    const [{ n }] = await db`select
      (select count(*) from holidays where organization_id = ${org.id} and closed and date = ${day}::date)
      + (select count(*) from jobs where organization_id = ${org.id} and deleted_at is null
           and (starts_at at time zone ${org.timezone}::text)::date = ${day}::date) as n`;
    if (Number(n) === 0) return day;
  }
  throw new Error("No open day in the next ten without jobs on it");
}

/** A mild, dry forecast over the next ten days for the cell these houses are in, stored so the app never downloads one. */
async function seedForecast() {
  const start = Math.floor(Date.now() / HOUR) * HOUR - 2 * HOUR;
  const points = [];
  for (let t = start; t < start + 10 * 24 * HOUR; t += HOUR) points.push({ t: new Date(t).toISOString(), temp: 12, wind: 3, p1: 0, s1: "clearsky_day" });
  const c = cellOf(BOOKED.lat, BOOKED.lng);
  await db`insert into weather_forecasts (cell, lat, lng, points, fetched_at, expires_at)
    values (${c.key}, ${c.lat}, ${c.lng}, ${db.json(points)}, now(), now() + interval '1 day')
    on conflict (cell) do update set points = excluded.points, fetched_at = now(), expires_at = excluded.expires_at, last_modified = null`;
  seeded.cells.push(c.key);
}

/** A Ross' Washes customer with a pinned house on Main Street, Montague. */
async function customerAt(org: Org, name: string, phone: string, line1: string, pin: { lat: number; lng: number }) {
  const [first, last] = name.split(" ");
  const [c] = await db`
    insert into customers (organization_id, first_name, last_name, display_name, phone, phone_normalized)
    values (${org.id}, ${first}, ${last}, ${name}, ${phone}, ${phone.replace(/\D/g, "")})
    returning id`;
  seeded.customers.push(c.id);
  const [a] = await db`
    insert into addresses (organization_id, customer_id, line1, city, province, lat, lng, is_primary)
    values (${org.id}, ${c.id}, ${line1}, 'Montague', 'PE', ${pin.lat}, ${pin.lng}, true)
    returning id`;
  return { id: c.id as string, addressId: a.id as string };
}

/** Takes the number from the business's job sequence, as the app does, so later jobs don't collide with it. */
async function nextJobNumber(org: Org) {
  const [{ n }] = await db`
    insert into number_sequences (organization_id, key, next_value) values (${org.id}, 'job', 1002)
    on conflict (organization_id, key) do update set next_value = number_sequences.next_value + 1
    returning next_value - 1 as n`;
  return Number(n);
}

/** Puts someone on a job for its booked time, as the app does. */
const assign = (jobId: string, userId: string) => db`
  insert into job_assignments (organization_id, job_id, user_id, active, during)
  select organization_id, id, ${userId}, true, tstzrange(starts_at, ends_at) from jobs where id = ${jobId}`;

const sentCounts = async () => {
  const [r] = await db`select
    (select count(*) from outbound_emails)::int as emails,
    (select count(*) from messages where direction = 'outbound')::int as texts,
    (select count(*) from automation_runs)::int as runs`;
  return { ...r };
};

test("on the way: a due neighbour of a booked job gets that route's free slot, ready to book, and nothing is booked or sent", async ({ page }) => {
  const [org] = await db<Org[]>`select id, timezone, business_hours from organizations where name = 'Ross'' Washes'`;
  const [owner] = await db`select id from "user" where email = ${OWNER.email}`;
  const day = await quietDay(org);

  // Booked: Ollie washes Bea's house 9:00 to 10:30 that day.
  const bea = await customerAt(org, "Bea Booked", "902-555-0190", "512 Main St", BOOKED);
  const [booked] = await db`
    insert into jobs (organization_id, number, customer_id, address_id, title, status, starts_at, ends_at, subtotal_cents, total_cents, confirmation_token)
    values (${org.id}, ${await nextJobNumber(org)}, ${bea.id}, ${bea.addressId}, 'House wash', 'scheduled',
      (${day}::date + time '09:00') at time zone ${org.timezone}::text,
      (${day}::date + time '10:30') at time zone ${org.timezone}::text,
      30000, 30000, md5(random()::text))
    returning id, number`;
  await assign(booked.id, owner.id);

  // Due: Bea's neighbour Nell, whose windows Ollie did 380 days ago in an hour and a half.
  const nell = await customerAt(org, "Nell Neighbour", "902-555-0191", "516 Main St", NEIGHBOUR);
  const at = "380 days";
  const [last] = await db`
    insert into jobs (organization_id, number, customer_id, address_id, title, status, starts_at, ends_at, completed_at, subtotal_cents, total_cents, confirmation_token, created_at, updated_at)
    values (${org.id}, ${await nextJobNumber(org)}, ${nell.id}, ${nell.addressId}, 'Window cleaning', 'completed',
      now() - ${at}::interval - interval '90 minutes', now() - ${at}::interval, now() - ${at}::interval,
      18000, 18000, md5(random()::text), now() - ${at}::interval, now() - ${at}::interval)
    returning id, number`;
  await db`insert into job_items (organization_id, job_id, name, quantity, unit_price_cents, tax_rate_bps, duration_minutes, line_total_cents, sort_order)
    values (${org.id}, ${last.id}, 'Window cleaning', 1, 18000, 0, 90, 18000, 0)`;
  await assign(last.id, owner.id);

  await seedForecast();
  const before = await sentCounts();

  await signIn(page, OWNER.email, PW);

  // Due for service: the slot after Bea's job (10:30, plus the 15-minute travel buffer, on the half hour), on Ollie's route.
  await page.goto("/customers/due");
  const card = page.getByRole("region", { name: "On the way" });
  await expect(card.getByRole("heading", { name: /^On the way · \d+$/ })).toBeVisible();
  const more = card.getByRole("button", { name: /^Show all \d+$/ });
  if (await more.count()) await more.click();
  const row = card.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Nell Neighbour", exact: true }) });
  await expect(row.getByText("2 weeks overdue", { exact: true })).toBeVisible();
  await expect(row.getByText(`${dayWords(day, "short")} · 11:00 AM · with Ollie Ross`, { exact: true })).toBeVisible();
  await expect(row.getByText(`Next door to #${booked.number} Bea Booked · right on the way`, { exact: true })).toBeVisible();
  await expect(row.getByTitle(/12°/)).toBeVisible();

  // Text and Call open the owner's own phone; the text offers the time.
  const sms = (await row.getByRole("link", { name: "Text" }).getAttribute("href"))!;
  expect(sms.startsWith("sms:+19025550191?&body=")).toBe(true);
  expect(decodeURIComponent(sms.slice(sms.indexOf("&body=") + 6))).toBe(
    `Hi Nell, it's Ross' Washes. We'll be in your area on ${dayWords(day, "long")}. Would 11:00 AM work for your next window cleaning?`,
  );
  await expect(row.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:+19025550191");

  // Book this time: the form starts from her last visit, at that time, for as long, with Ollie on it.
  const book = row.getByRole("link", { name: "Book this time" });
  const bookHref = (await book.getAttribute("href"))!;
  await book.click();
  await page.waitForURL(/\/jobs\/new\?/);
  const params = new URL(page.url()).searchParams;
  expect(params.get("customer")).toBe(nell.id);
  expect(params.get("again")).toBe(last.id);
  expect(params.get("minutes")).toBe("90");
  expect(params.get("people")).toBe(owner.id);
  await expect(page.getByText(`Starting from job #${last.number}`)).toBeVisible();
  await expect(page.getByLabel("Start")).toHaveValue(`${day}T11:00`);
  await expect(page.getByLabel("Length")).toHaveValue("90");
  await expect(page.getByRole("checkbox", { name: /Ollie Ross$/ })).toBeChecked();
  // Her last visit's line had no tax (0%, as imported history does), so the tax box doesn't claim 15%.
  await expect(page.getByRole("checkbox", { name: "Add 15% tax" })).not.toBeChecked();

  // The route planner offers the same slot under Ollie's route for that day.
  await page.goto(`/calendar/route?date=${day}`);
  const here = page.getByRole("region", { name: "Ollie Ross" }).getByRole("region", { name: "Due customers on the way" });
  await expect(here.getByRole("heading", { name: "On the way · 1 due for service" })).toBeVisible();
  const stop = here.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Nell Neighbour", exact: true }) });
  await expect(stop.getByText("11:00 AM", { exact: true })).toBeVisible();
  await expect(stop.getByText(`Next door to #${booked.number} Bea Booked · right on the way`, { exact: true })).toBeVisible();
  await expect(stop.getByRole("link", { name: "Book this time" })).toHaveAttribute("href", bookHref);

  // Looking booked nothing and told no one.
  const [{ n: nellJobs }] = await db`select count(*)::int as n from jobs where customer_id = ${nell.id} and deleted_at is null`;
  expect(nellJobs).toBe(1);
  expect(await sentCounts()).toEqual(before);
});
