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

test("email campaign: live audience count, draft, send (recorded as not sent), unsubscribe link works", async ({ page, request, browser }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/marketing");
  await page.getByRole("link", { name: "New campaign" }).click();
  await page.getByLabel("Name").fill("Spring windows");
  await page.getByLabel("Send by").selectOption("email");
  await expect(page.getByText(/opted in · \d+ customers from the last 2 years/)).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(/\/marketing\/[0-9a-f-]{36}$/);
  await page.getByRole("checkbox", { name: "I've checked the message and audience" }).click();
  await page.getByRole("button", { name: "Send now" }).click();
  await expect(page.getByText(/Sending started/)).toBeVisible();

  // the every-minute cron sends the batch
  const env = (await import("dotenv")).config({ path: ".env.e2e", processEnv: {} }).parsed!;
  const r = await request.get("/api/cron/events", { headers: { authorization: `Bearer ${env.CRON_SECRET}` } });
  expect(r.ok()).toBe(true);
  await page.reload();
  await expect(page.getByText(/not sent: [1-9]/)).toBeVisible();

  const [mail] = await db`select html from outbound_emails where category = 'campaign' order by created_at desc limit 1`;
  const path = String(mail.html).match(/\/u\/[A-Za-z0-9_.-]+/)![0];
  const ctx = await browser.newContext();
  const visitor = await ctx.newPage();
  await visitor.goto(path);
  await visitor.getByRole("button", { name: "Unsubscribe from emails" }).click();
  await expect(visitor.getByText("You're unsubscribed.")).toBeVisible();
  await ctx.close();
});

test("canvassing: log the door you're at, create a lead from it, see the leaderboard", async ({ browser }) => {
  const ctx = await browser.newContext({ geolocation: { latitude: 46.2382, longitude: -63.1311 }, permissions: ["geolocation"] });
  const page = await ctx.newPage();
  await signIn(page, OWNER.email, PW);
  await page.goto("/canvassing");
  await expect(page.getByRole("application", { name: "Canvassing map" })).toBeVisible();
  await page.getByRole("button", { name: "Door here" }).click();
  await expect(page.getByText("What happened? One tap saves it.")).toBeVisible();
  // The street address fills itself in; tap it to type your own.
  await expect(page.getByRole("button", { name: /^Address: \d+ Test Rd/ })).toBeVisible();
  await page.getByRole("button", { name: /^Address:/ }).click();
  await page.getByRole("textbox", { name: "Address" }).fill("10 Queen St");
  await page.getByRole("complementary").getByRole("button", { name: "Interested", exact: true }).click();
  await expect(page.getByText("Interested: 10 Queen St")).toBeVisible();
  const [pin] = await db`select id, lat, lng, address from canvass_pins where address = '10 Queen St'`;
  expect(Number(pin.lat)).toBeCloseTo(46.2382, 3);

  await page.reload();
  await page.getByTitle("10 Queen St: Interested").click();
  await expect(page.getByText("1 visit")).toBeVisible();
  await page.getByRole("button", { name: "Create lead" }).click();
  await page.getByLabel("First name").fill("Kim");
  await page.getByLabel("Phone").fill("902-555-0144");
  await page.getByRole("button", { name: "Save lead" }).click();
  await expect(page.getByRole("link", { name: "Open lead" })).toBeVisible();

  await page.getByRole("tab", { name: "Leaderboard" }).click();
  await expect(page.getByRole("cell", { name: OWNER.name })).toBeVisible();
  await ctx.close();
});

test("canvassing: tap the map, the pin snaps onto the house, one tap saves, Undo takes it back", async ({ browser }) => {
  const ctx = await browser.newContext({ geolocation: { latitude: 46.2382, longitude: -63.1311 }, permissions: ["geolocation"] });
  const page = await ctx.newPage();
  await signIn(page, OWNER.email, PW);
  await page.goto("/canvassing");
  const map = page.getByRole("application", { name: "Canvassing map" });
  await expect(map).toBeVisible();
  await page.getByRole("button", { name: "Me", exact: true }).click(); // zoomed right in, so a tap is a few metres off a house
  await map.click({ position: { x: 333, y: 377 } });
  const ghost = page.getByTitle("New door (drag to move)");
  await expect(ghost).toBeVisible();
  await expect(page.getByText("Pinned on the house. Drag the pin if it's off.")).toBeVisible();
  const address = (await page.getByRole("button", { name: /^Address:/ }).getAttribute("aria-label"))!.match(/^Address: (.+)\. Edit$/)![1];
  const [{ n: before }] = await db`select count(*)::int as n from canvass_pins`;

  // Nothing is saved until a status is tapped. Keyboard 1 = the first status (Not home).
  await page.keyboard.press("1");
  await expect(page.getByText(`Not home: ${address}`)).toBeVisible();
  await expect(ghost).toBeHidden();
  const [saved] = await db`select lat, lng from canvass_pins where address = ${address}`;
  // Snapped onto the fake geocoder's house grid (0.0001°).
  expect(Math.round(Number(saved.lat) * 10_000) / 10_000).toBeCloseTo(Number(saved.lat), 9);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Door removed")).toBeVisible();
  const [{ n: after }] = await db`select count(*)::int as n from canvass_pins`;
  expect(after).toBe(before);
  await ctx.close();
});

test("canvassing: a 'come back' door gets a date, a reminder ahead of time, and shows on My day", async ({ browser }) => {
  const ctx = await browser.newContext({ geolocation: { latitude: 46.2391, longitude: -63.1322 }, permissions: ["geolocation"] });
  const page = await ctx.newPage();
  await signIn(page, OWNER.email, PW);
  await page.goto("/canvassing");
  await page.getByRole("button", { name: "Door here" }).click();
  await page.getByRole("button", { name: /^Address:/ }).click();
  await page.getByRole("textbox", { name: "Address" }).fill("12 Oak St");
  await page.getByRole("complementary").getByRole("button", { name: "Come back", exact: true }).click();
  await expect(page.getByText("When should someone come back?")).toBeVisible();
  await page.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await page.getByLabel("Time").fill("17:00");
  await page.getByRole("radio", { name: "The day before" }).click();
  await page.getByRole("button", { name: "Save door" }).click();
  await expect(page.getByText(/Reminder goes out the day before/)).toBeVisible();

  const [pin] = await db`select p.id, p.revisit_at, p.revisit_by, p.revisit_remind, u.email from canvass_pins p join "user" u on u.id = p.revisit_by where p.address = '12 Oak St'`;
  expect(pin.email).toBe(OWNER.email);
  expect(pin.revisit_remind).toBe("day_before");
  expect(new Date(pin.revisit_at).getTime()).toBeGreaterThan(Date.now());

  // Tomorrow's come-back is inside the "day before" window, so the reminder goes out as soon as the map loads again.
  await page.goto("/canvassing");
  await expect.poll(async () => (await db`select title, link from notifications where type = 'canvass.revisit'`).map((n) => n.title)).toEqual(["Go back to 12 Oak St tomorrow"]);
  const [again] = await db`select revisit_reminded_at from canvass_pins where id = ${pin.id}`;
  expect(again.revisit_reminded_at).not.toBeNull();
  await page.goto("/canvassing"); // only once
  const [{ n }] = await db`select count(*)::int as n from notifications where type = 'canvass.revisit'`;
  expect(n).toBe(1);

  // The come-back list, the door banner, and My day
  await page.getByRole("button", { name: /12 Oak St/ }).click();
  await expect(page.getByText(/Come back tomorrow at/)).toBeVisible();
  await page.goto("/field");
  const doors = page.getByRole("region", { name: "Doors to go back to" });
  await expect(doors.getByText("12 Oak St")).toBeVisible();
  await doors.getByRole("link", { name: /12 Oak St/ }).click();
  await expect(page).toHaveURL(new RegExp(`door=${pin.id}`));
  await expect(page.getByText(/Come back tomorrow at/)).toBeVisible();

  // Knocking again settles it; clearing works without a knock too.
  await page.getByRole("button", { name: "Change" }).click();
  await page.getByRole("button", { name: "Next week" }).click();
  await page.getByRole("button", { name: "Save come-back" }).click();
  await expect(page.getByText(/Reminder goes out the day before/)).toBeVisible();
  const [moved] = await db`select revisit_at, revisit_reminded_at from canvass_pins where id = ${pin.id}`;
  expect(new Date(moved.revisit_at).getTime()).toBeGreaterThan(Date.now() + 5 * 86_400_000);
  expect(moved.revisit_reminded_at).toBeNull();
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.getByText("Come-back cleared")).toBeVisible();
  const [cleared] = await db`select revisit_at from canvass_pins where id = ${pin.id}`;
  expect(cleared.revisit_at).toBeNull();
  await ctx.close();
});

test("canvassing: draw and assign a territory, knock-timing colours, start and stop a knocking session, rep sees only their area", async ({ browser }) => {
  const ctx = await browser.newContext({ geolocation: { latitude: 46.2382, longitude: -63.1311 }, permissions: ["geolocation"] });
  const page = await ctx.newPage();
  await signIn(page, OWNER.email, PW);
  const [org] = await db`select o.id from organizations o join memberships m on m.organization_id = o.id join "user" u on u.id = m.user_id where u.email = ${OWNER.email} limit 1`;
  // An area knocked 100 days ago: almost ready.
  await db`insert into territories ${db({ organization_id: org.id, name: "Old town", color: "#475569", polygon: db.json([[46.30, -63.20], [46.30, -63.19], [46.29, -63.19]]), last_worked_at: new Date(Date.now() - 100 * 86_400_000) })}`;

  await page.goto("/canvassing");
  const map = page.getByRole("application", { name: "Canvassing map" });
  await page.getByRole("button", { name: "Me", exact: true }).click();
  await page.getByRole("button", { name: "Territory" }).click();
  for (const [x, y] of [[250, 150], [650, 150], [650, 500], [250, 500]]) await map.click({ position: { x, y } });
  await page.getByLabel("Territory name").fill("Queen block");
  await page.getByLabel("Assign to").selectOption({ label: "Keegan Woikin" });
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByText("Territory saved. The rep has been told.")).toBeVisible();
  const [t] = await db`select t.id, u.email from territories t join "user" u on u.id = t.assigned_to where t.name = 'Queen block'`;
  expect(t.email).toBe("keegan@rosswashes.test");
  await expect.poll(async () => (await db`select title from notifications where type = 'canvass.territory'`).length).toBe(1);

  await page.getByRole("tab", { name: "Territories" }).click();
  const list = page.getByRole("complementary");
  await expect(list.getByText("Old town")).toBeVisible();
  await expect(list.getByText("Almost ready")).toBeVisible();
  await expect(list.getByText("Good to knock")).toBeVisible(); // Queen block: never knocked

  // Start knocking inside the territory, log a door, the numbers count it, stop.
  await page.getByRole("button", { name: "Start knocking" }).click();
  await page.getByRole("radio", { name: "1 hr" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("button", { name: /Knocking session, 0 doors/ })).toBeVisible();
  const [open] = await db`select territory_id, planned_minutes, ended_at from knock_sessions where territory_id = ${t.id}`;
  expect(open.planned_minutes).toBe(60);
  expect(open.ended_at).toBeNull();
  await page.getByRole("button", { name: "Door here" }).click();
  await expect(page.getByText("What happened? One tap saves it.")).toBeVisible();
  await page.keyboard.press("1");
  await expect(page.getByRole("button", { name: /Knocking session, 1 doors/ })).toBeVisible();
  // The door just knocked now reads "Don't knock", and so does the area it's in.
  await page.getByRole("radio", { name: "Knock timing" }).click();
  await expect(page.getByRole("button", { name: /Don't knock \d/ })).toBeVisible();
  await page.getByRole("tab", { name: "Territories" }).click();
  await expect(list.getByText("Don't knock")).toBeVisible();

  await page.getByRole("button", { name: /Knocking session/ }).click();
  const dlg = page.getByRole("dialog", { name: "Knocking session" });
  await expect(dlg.getByText(/(hr|min) left/)).toBeVisible();
  await expect(dlg.getByText("In Queen block")).toBeVisible();
  await dlg.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText(/Session saved: 1 doors/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Start knocking" })).toBeVisible();
  const [closed] = await db`select ended_at from knock_sessions where territory_id = ${t.id}`;
  expect(closed.ended_at).not.toBeNull();
  await page.getByRole("tab", { name: "Sessions" }).click();
  await expect(list.getByText("Queen block")).toBeVisible();

  // Text an area: the audience is counted before anything is sent.
  await page.getByRole("tab", { name: "Territories" }).click();
  await list.getByRole("listitem").filter({ hasText: "Queen block" }).getByRole("button", { name: "Text area" }).click();
  await expect(page.getByText("Text everyone in Queen block")).toBeVisible();
  await expect(page.getByText(/can be texted/)).toBeVisible();

  // Keegan as a sales rep: sees Queen block, not Old town.
  const [rep] = await db`select m.id, m.role_id from memberships m join "user" u on u.id = m.user_id where u.email = 'keegan@rosswashes.test'`;
  const [sales] = await db`select id from roles where organization_id = ${org.id} and key = 'sales'`;
  await db`update memberships set role_id = ${sales.id} where id = ${rep.id}`;
  try {
    const rctx = await browser.newContext({ geolocation: { latitude: 46.2382, longitude: -63.1311 }, permissions: ["geolocation"] });
    const r = await rctx.newPage();
    await signIn(r, "keegan@rosswashes.test", "keegan-password-1");
    await r.goto("/canvassing?view=territories");
    const areas = r.getByRole("complementary");
    await expect(areas.getByText("Queen block")).toBeVisible();
    await expect(areas.getByText("Yours")).toBeVisible();
    await expect(areas.getByText("Old town")).toHaveCount(0);
    await expect(r.getByRole("button", { name: "Territory" })).toHaveCount(0);
    await rctx.close();
  } finally {
    await db`update memberships set role_id = ${rep.role_id} where id = ${rep.id}`;
  }
  await ctx.close();
});
