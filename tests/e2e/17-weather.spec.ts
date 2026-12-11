import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });

const PW = "brand-new-password-1"; // set by 01-foundation's password reset test
const HOUR = 3600_000;

type Org = { id: string; timezone: string };

/** A time's local day (YYYY-MM-DD) and hour where the business is. */
function local(ms: number, tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}
const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Same rounding as the app's forecast cells. */
const cellOf = (lat: number, lng: number) => {
  const la = Math.round(lat * 10) / 10;
  const lo = Math.round(lng * 10) / 10;
  return { key: `${la.toFixed(1)},${lo.toFixed(1)}`, lat: la, lng: lo };
};

let seededCells: string[] = [];
const seededCustomers: string[] = [];
/** The rained-out job from the first test, for the settings test after it. */
let rainyId = "";

/**
 * A made-up forecast for every cell the business works in (and any cell between): mild and dry, except heavy rain
 * through the working day on `wetDay`. Stored as fresh with a far-off expiry, so the app never downloads a real one
 * while the test runs.
 */
async function seedForecast(org: Org, wetDay: string) {
  const [box] = await db`select min(lat) as la0, max(lat) as la1, min(lng) as lo0, max(lng) as lo1 from (
      select lat, lng from addresses where organization_id = ${org.id} and lat is not null and lng is not null
      union all select lat, lng from leads where organization_id = ${org.id} and lat is not null and lng is not null) p`;
  const start = Math.floor(Date.now() / HOUR) * HOUR - 2 * HOUR;
  const points = [];
  for (let t = start; t < start + 9 * 24 * HOUR; t += HOUR) {
    const { day, hour } = local(t, org.timezone);
    const wet = day === wetDay && hour >= 6 && hour < 20;
    points.push({ t: new Date(t).toISOString(), temp: 12, wind: 3, p1: wet ? 6 : 0, s1: wet ? "heavyrain" : "clearsky_day" });
  }
  const cells = new Map<string, { key: string; lat: number; lng: number }>();
  for (let la = cellOf(box.la0, 0).lat; la <= cellOf(box.la1, 0).lat + 0.01; la += 0.1)
    for (let lo = cellOf(0, box.lo0).lng; lo <= cellOf(0, box.lo1).lng + 0.01; lo += 0.1) {
      const c = cellOf(la, lo);
      cells.set(c.key, c);
    }
  if (cells.size > 100) throw new Error(`Ross' Washes has pins across ${cells.size} forecast cells; seed fewer`);
  for (const c of cells.values()) {
    await db`insert into weather_forecasts (cell, lat, lng, points, fetched_at, expires_at)
      values (${c.key}, ${c.lat}, ${c.lng}, ${db.json(points)}, now(), now() + interval '1 day')
      on conflict (cell) do update set points = excluded.points, fetched_at = now(), expires_at = excluded.expires_at, last_modified = null`;
  }
  seededCells = [...cells.keys()];
}

/** A Ross' Washes job at `time` (business time) on `day` for a new customer with a pinned address. Nobody is on it. */
async function bookedJob(org: Org, o: { name: string; phone: string | null; line1: string; lat: number; lng: number; day: string; time: string }) {
  const [first, last] = o.name.split(" ");
  const [c] = await db`
    insert into customers (organization_id, first_name, last_name, display_name, phone)
    values (${org.id}, ${first}, ${last}, ${o.name}, ${o.phone})
    returning id`;
  seededCustomers.push(c.id);
  const [a] = await db`
    insert into addresses (organization_id, customer_id, line1, city, province, lat, lng, is_primary)
    values (${org.id}, ${c.id}, ${o.line1}, 'Charlottetown', 'PE', ${o.lat}, ${o.lng}, true)
    returning id`;
  const [{ n }] = await db`
    insert into number_sequences (organization_id, key, next_value) values (${org.id}, 'job', 1002)
    on conflict (organization_id, key) do update set next_value = number_sequences.next_value + 1
    returning next_value - 1 as n`;
  const [j] = await db`
    insert into jobs (organization_id, number, customer_id, address_id, title, status, starts_at, ends_at, subtotal_cents, total_cents, confirmation_token)
    values (${org.id}, ${n}, ${c.id}, ${a.id}, 'House wash', 'scheduled',
      (${o.day}::date + ${o.time}::time) at time zone ${org.timezone}::text,
      (${o.day}::date + ${o.time}::time + interval '90 minutes') at time zone ${org.timezone}::text,
      30000, 30000, md5(random()::text))
    returning id, number, starts_at, ends_at`;
  return { id: j.id as string, number: Number(j.number), startsAt: j.starts_at as Date, endsAt: j.ends_at as Date };
}

const sentCounts = async () => {
  const [r] = await db`select
    (select count(*) from outbound_emails)::int as emails,
    (select count(*) from messages where direction = 'outbound')::int as texts,
    (select count(*) from automation_runs)::int as runs`;
  return { ...r };
};

test.afterAll(async () => {
  // Let the app go back to real forecasts, and take this test's customers and jobs off the books so a rerun starts clean.
  if (seededCells.length) await db`delete from weather_forecasts where cell in ${db(seededCells)}`;
  if (seededCustomers.length) {
    await db`update jobs set deleted_at = now() where customer_id in ${db(seededCustomers)}`;
    await db`update addresses set deleted_at = now() where customer_id in ${db(seededCustomers)}`;
    await db`update customers set deleted_at = now() where id in ${db(seededCustomers)}`;
  }
});

test("rain-day board: a rained-out job gets better times, moves without messaging anyone, and undo puts it back", async ({ page }) => {
  const [org] = await db<Org[]>`select id, timezone from organizations where name = 'Ross'' Washes'`;
  const today = local(Date.now(), org.timezone).day;
  const wetDay = shiftDay(today, 1);
  // Downtown Charlottetown: one job on the wet day, and a neighbour two days out that the planner can route past.
  const rainy = await bookedJob(org, { name: "Rhoda Rainey", phone: "902-555-0141", line1: "12 Weymouth St", lat: 46.2335, lng: -63.1236, day: wetDay, time: "10:00" });
  rainyId = rainy.id;
  await bookedJob(org, { name: "Dora Dryden", phone: null, line1: "30 Kent St", lat: 46.2341, lng: -63.1262, day: shiftDay(today, 2), time: "10:00" });
  await seedForecast(org, wetDay);
  const before = await sentCounts();

  await signIn(page, OWNER.email, PW);
  await page.goto("/dashboard");
  // The dashboard flags it and links to the board.
  await page.getByRole("link", { name: /in bad weather/ }).click();
  await expect(page).toHaveURL(/\/calendar\/weather$/);
  await expect(page.getByRole("heading", { name: "Weather", exact: true })).toBeVisible();

  const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: /Rhoda Rainey/ }) });
  // 6 mm an hour over a 90-minute visit.
  await expect(row.getByText("Heavy rain, 9 mm", { exact: true })).toBeVisible();
  const options = row.getByRole("radio");
  await expect(options.first()).toBeChecked();
  expect(await options.count()).toBeGreaterThan(1);
  // Pick the second time: the text and the button follow the pick.
  await row.locator("label").nth(1).click();
  await expect(options.nth(1)).toBeChecked();
  const start = (await options.nth(1).getAttribute("value"))!;
  expect(local(Date.parse(start), org.timezone).day).not.toBe(wetDay);

  await expect(row.getByRole("link", { name: "Call Rhoda Rainey" })).toHaveAttribute("href", "tel:+19025550141");
  const sms = decodeURIComponent((await row.getByRole("link", { name: "Text Rhoda Rainey" }).getAttribute("href"))!);
  expect(sms).toMatch(/^sms:\+19025550141\?&body=Hi Rhoda, it's Ross' Washes\. The forecast for tomorrow calls for heavy rain, so we'd like to move your visit\. Would .+ work instead\?$/);

  await row.getByRole("button", { name: /^Move to / }).click();
  await expect(page.getByText(new RegExp(`^Moved #${rainy.number} to `))).toBeVisible();
  // Only the time changed: same length, nobody added, and the board no longer lists it.
  const [moved] = await db`select starts_at, ends_at, status from jobs where id = ${rainy.id}`;
  expect((moved.starts_at as Date).toISOString()).toBe(new Date(start).toISOString());
  expect((moved.ends_at as Date).getTime() - (moved.starts_at as Date).getTime()).toBe(90 * 60_000);
  expect(moved.status).toBe("rescheduled");
  const [{ n: people }] = await db`select count(*)::int as n from job_assignments where job_id = ${rainy.id}`;
  expect(people).toBe(0);
  await expect(page.getByRole("link", { name: /Rhoda Rainey/ })).toHaveCount(0);

  // Undo puts it back where it was.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText(`#${rainy.number} is back at its old time`)).toBeVisible();
  const [back] = await db`select starts_at, ends_at from jobs where id = ${rainy.id}`;
  expect((back.starts_at as Date).toISOString()).toBe(rainy.startsAt.toISOString());
  expect((back.ends_at as Date).toISOString()).toBe(rainy.endsAt.toISOString());
  await expect(page.getByRole("link", { name: /Rhoda Rainey/ }).first()).toBeVisible();

  // The calendar warns about the wet day, marks the job with why, and links back to the board.
  await page.goto(`/calendar?view=day&date=${wetDay}`);
  const block = page.locator("div").filter({ has: page.getByRole("link", { name: /Rhoda Rainey/ }) }).last();
  await expect(block.getByText(/Probably not a good time to work outside: Heavy rain, 9 mm/)).toHaveCount(1);
  await page.getByRole("link", { name: /booked jobs? (is|are) in bad weather this day/ }).click();
  await expect(page).toHaveURL(/\/calendar\/weather$/);

  // The jobs list marks it too.
  await page.goto("/jobs?q=Rhoda");
  await expect(page.getByRole("row").filter({ hasText: "Rhoda Rainey" })).toContainText("Probably not a good time to work outside: Heavy rain, 9 mm");

  // The job page warns, and rebooking from there warns before saving and offers drier times near other jobs.
  await page.goto(`/jobs/${rainy.id}`);
  await expect(page.getByRole("alert").filter({ hasText: "Probably not a good time to work outside" })).toContainText("Heavy rain, 9 mm");
  await page.getByRole("button", { name: "Find a better time" }).click();
  const dialog = page.getByRole("dialog", { name: "Reschedule job" });
  const startField = dialog.getByLabel("Start");
  await expect(startField).toHaveValue(`${wetDay}T10:00`);
  const warning = dialog.getByRole("alert");
  await expect(warning).toContainText("Probably not a good time to work outside");
  await expect(warning).toContainText("Heavy rain, 9 mm");
  // Picking a suggested time fills in the start, and that time's forecast is fine.
  const suggestion = dialog.getByRole("region", { name: "Suggested times" }).getByRole("button").first();
  await suggestion.click();
  await expect(suggestion).toHaveAttribute("aria-pressed", "true");
  const picked = await startField.inputValue();
  expect(picked.slice(0, 10)).not.toBe(wetDay);
  await expect(dialog.getByText("Forecast for that time")).toBeVisible();
  await expect(warning).toHaveCount(0);
  // Tapping a day in the week strip keeps the time and moves the day, so the wet day warns again.
  const longDate = new Date(`${wetDay}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
  await dialog.getByRole("region", { name: "This week there" }).getByRole("button", { name: new RegExp(`^${longDate}\\.`) }).click();
  await expect(startField).toHaveValue(`${wetDay}T${picked.slice(11, 16)}`);
  await expect(warning).toContainText("Heavy rain");
  // Closing without saving leaves the job where it was.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  const [kept] = await db`select starts_at from jobs where id = ${rainy.id}`;
  expect((kept.starts_at as Date).toISOString()).toBe(rainy.startsAt.toISOString());

  // Nothing went to the customer at any point.
  expect(await sentCounts()).toEqual(before);
});

test("weather settings: the owner's limits decide what warns, and warnings can be turned off", async ({ page }) => {
  const [org] = await db`select id, settings->'weather' as weather from organizations where name = 'Ross'' Washes'`;
  const savedWeather = async () => (await db`select settings->'weather' as w from organizations where id = ${org.id}`)[0].w;
  const rainAlert = () => page.getByRole("alert").filter({ hasText: "Probably not a good time to work outside" });
  await signIn(page, OWNER.email, PW);
  try {
    // The board says what it warns at and links to the settings.
    await page.goto("/calendar/weather");
    await expect(page.getByText(/^Warns at 3 mm of rain, 35 km\/h wind, or below 0°\. Thunderstorms always warn\./)).toBeVisible();
    await page.getByRole("link", { name: "Change the limits" }).click();
    await expect(page).toHaveURL(/\/settings\/operations#weather$/);
    const card = page.locator("#weather");
    const rain = card.getByLabel("Rain or snow (mm)");
    // Ross' Washes does exterior cleaning and lighting, so it starts at the stricter of each trade's limits.
    await expect(rain).toHaveValue("3");
    await expect(card.getByLabel("Steady wind (km/h)")).toHaveValue("35");
    await expect(card.getByLabel("Colder than (°C)")).toHaveValue("0");
    await expect(card.getByRole("button", { name: "Use the default" })).toHaveCount(0);

    // Out-of-range limits are refused with the reason, and nothing is saved.
    await rain.fill("0.1");
    await card.getByRole("button", { name: "Save weather settings" }).click();
    await expect(card.getByText("At least 0.5 mm")).toBeVisible();
    expect(await savedWeather()).toEqual(org.weather);

    // A blank rain limit means rain never warns, so the 9 mm job no longer does.
    await rain.fill("");
    await card.getByRole("button", { name: "Save weather settings" }).click();
    await expect(page.getByText("Weather settings saved")).toBeVisible();
    expect(await savedWeather()).toEqual({ rainMm: null });
    await page.goto(`/jobs/${rainyId}`);
    await expect(page.getByText(/^Forecast\s/)).toBeVisible();
    await expect(rainAlert()).toHaveCount(0);
    await page.goto("/calendar/weather");
    await expect(page.getByText("Nothing rained out this week")).toBeVisible();

    // "Use the default" puts the trade's limit back, and a limit that matches it isn't stored, so it follows the trade.
    await page.goto("/settings/operations#weather");
    await card.getByRole("button", { name: "Use the default" }).click();
    await expect(rain).toHaveValue("3");
    await card.getByRole("button", { name: "Save weather settings" }).click();
    await expect(page.getByText("Weather settings saved")).toBeVisible();
    expect(await savedWeather()).toEqual({});
    await page.goto(`/jobs/${rainyId}`);
    await expect(rainAlert()).toContainText("Heavy rain, 9 mm");

    // Off: forecasts still show, but nothing warns, and the board says so.
    await page.goto("/settings/operations#weather");
    await card.getByRole("switch", { name: "Warn me about bad weather" }).click();
    await expect(card.getByText("Warnings are off.")).toBeVisible();
    await card.getByRole("button", { name: "Save weather settings" }).click();
    await expect(page.getByText("Weather settings saved")).toBeVisible();
    expect(await savedWeather()).toEqual({ off: true });
    await page.goto(`/jobs/${rainyId}`);
    await expect(page.getByText(/^Forecast\s/)).toBeVisible();
    await expect(rainAlert()).toHaveCount(0);
    await page.goto("/calendar/weather");
    await expect(page.getByText("Weather warnings are off")).toBeVisible();
  } finally {
    // Put back whatever the business had, so later tests see the usual warnings.
    if (org.weather == null) await db`update organizations set settings = settings - 'weather' where id = ${org.id}`;
    else await db`update organizations set settings = jsonb_set(settings, '{weather}', ${db.json(org.weather)}) where id = ${org.id}`;
  }
});
