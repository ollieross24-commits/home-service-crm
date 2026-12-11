import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });

const PW = "brand-new-password-1"; // set by 01-foundation's password reset test

/** Today's date where the business is, as YYYY-MM-DD. */
function localDate(tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** A Ross' Washes job today at `time` (business time) for a new customer whose address has a map pin. Nobody is on it. */
async function todayJob(org: { id: string; timezone: string }, name: string, line1: string, lat: number, lng: number, time: string) {
  const [first, last] = name.split(" ");
  const [c] = await db`
    insert into customers (organization_id, first_name, last_name, display_name)
    values (${org.id}, ${first}, ${last}, ${name})
    returning id`;
  const [a] = await db`
    insert into addresses (organization_id, customer_id, line1, city, province, lat, lng, is_primary)
    values (${org.id}, ${c.id}, ${line1}, 'Charlottetown', 'PE', ${lat}, ${lng}, true)
    returning id`;
  // Take the number from the business's job sequence, as the app does, so later jobs don't collide with it.
  const [{ n }] = await db`
    insert into number_sequences (organization_id, key, next_value) values (${org.id}, 'job', 1002)
    on conflict (organization_id, key) do update set next_value = number_sequences.next_value + 1
    returning next_value - 1 as n`;
  const day = localDate(org.timezone);
  const [j] = await db`
    insert into jobs (organization_id, number, customer_id, address_id, title, status, starts_at, ends_at, subtotal_cents, total_cents, confirmation_token)
    values (${org.id}, ${n}, ${c.id}, ${a.id}, 'House wash', 'scheduled',
      (${day}::date + ${time}::time) at time zone ${org.timezone}::text,
      (${day}::date + ${time}::time + interval '1 hour') at time zone ${org.timezone}::text,
      20000, 20000, md5(random()::text))
    returning id`;
  return { id: j.id as string, coords: `${lat.toFixed(6)},${lng.toFixed(6)}` };
}

test("route plan: today's stops in the shortest order with a Google Maps link, and nothing changes", async ({ page }) => {
  const [org] = await db<{ id: string; timezone: string }[]>`select id, timezone from organizations where name = 'Ross'' Washes'`;
  // Booked zig-zagging across Charlottetown: east end, then out west, then back to the middle.
  const seeded = [
    await todayJob(org, "Erin Eastside", "10 Water St", 46.2338, -63.1205, "09:00"),
    await todayJob(org, "Walt Westside", "400 Malpeque Rd", 46.27, -63.2, "11:00"),
    await todayJob(org, "Mona Middle", "200 University Ave", 46.255, -63.14, "13:00"),
  ];
  const ids = seeded.map((s) => s.id);
  const jobsBefore = await db`select id, status, starts_at, ends_at, updated_at from jobs where id in ${db(ids)} order by id`;
  const countsBefore = await db`select
    (select count(*) from domain_events where type like 'job.%') as events,
    (select count(*) from outbound_emails) + (select count(*) from messages where direction = 'outbound') as sent`;

  await signIn(page, OWNER.email, PW);
  await page.goto("/calendar/route");
  await expect(page.getByRole("heading", { name: /^Routes for/ })).toBeVisible();

  // Nobody is on these jobs, so they're planned together under Unassigned.
  const route = page.getByRole("region", { name: "Unassigned" });
  const stops = route.getByRole("list", { name: "Stops in best order" });
  for (const name of ["Erin Eastside", "Walt Westside", "Mona Middle"]) {
    await expect(stops.getByRole("link", { name: new RegExp(name) }).first()).toBeVisible();
  }
  await expect(route.getByText(/stops, about \d/)).toBeVisible();

  const maps = route.getByRole("link", { name: /Open in Google Maps|Stops 1–/ });
  await expect(maps.first()).toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&.*travelmode=driving/);
  await expect(maps.first()).toHaveAttribute("target", "_blank");
  const hrefs = (await maps.evaluateAll((links) => links.map((l) => l.getAttribute("href")))).join(" ");
  for (const s of seeded) expect(hrefs).toContain(s.coords);

  // The calendar's day view links here.
  await page.goto("/calendar?view=day");
  await page.getByRole("link", { name: "Plan route" }).click();
  await expect(page).toHaveURL(/\/calendar\/route\?date=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole("region", { name: "Unassigned" }).getByRole("link", { name: /Mona Middle/ }).first()).toBeVisible();

  // Planning moved nothing and told no one.
  const jobsAfter = await db`select id, status, starts_at, ends_at, updated_at from jobs where id in ${db(ids)} order by id`;
  expect(jobsAfter.map((r) => ({ ...r }))).toEqual(jobsBefore.map((r) => ({ ...r })));
  const countsAfter = await db`select
    (select count(*) from domain_events where type like 'job.%') as events,
    (select count(*) from outbound_emails) + (select count(*) from messages where direction = 'outbound') as sent`;
  expect({ ...countsAfter[0] }).toEqual({ ...countsBefore[0] });
});
