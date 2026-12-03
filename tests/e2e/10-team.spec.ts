import { expect, test, type Page } from "@playwright/test";
import { OWNER, db, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });
const PW = "brand-new-password-1";
const TECH = { email: "keegan@rosswashes.test", password: "keegan-password-1", name: "Keegan Woikin" };

/** Technicians land on My day, not the dashboard. */
async function techSignIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(TECH.email);
  await page.getByLabel("Password").fill(TECH.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/field/);
}

test("team chat: share a customer card, start a group, the crew opens the card", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const [cust] = await db`select display_name from customers c join memberships m on m.organization_id = c.organization_id join "user" u on u.id = m.user_id where u.email = ${OWNER.email} and c.deleted_at is null order by c.updated_at desc limit 1`;
  await signIn(page, OWNER.email, PW);
  await page.goto("/inbox/team");
  await expect(page.getByRole("heading", { name: "#general" })).toBeVisible();

  await page.getByRole("button", { name: "Share a customer, job or lead" }).click();
  await page.getByLabel("Search records").fill(cust.display_name);
  await page.getByRole("list", { name: "Records to share" }).getByRole("button", { name: new RegExp(cust.display_name) }).first().click();
  await page.getByLabel("Chat message", { exact: true }).fill("Can someone swing by this week?");
  await page.getByRole("button", { name: "Send message" }).click();
  const thread = page.getByLabel("Chat messages");
  await expect(thread.getByRole("link", { name: `Open customer ${cust.display_name}` })).toBeVisible();
  const [msg] = await db`select card from chat_messages where body = 'Can someone swing by this week?'`;
  expect(msg.card).toMatchObject({ kind: "customer", title: cust.display_name });

  await page.getByRole("button", { name: "New group" }).click();
  await page.getByLabel("Group name").fill("Weekend crew");
  await page.getByRole("checkbox", { name: TECH.name }).click();
  await page.getByRole("button", { name: "Create group" }).click();
  await page.waitForURL(/c=/);
  await expect(page.getByRole("heading", { name: "Weekend crew" })).toBeVisible();
  await page.getByLabel("Chat message", { exact: true }).fill("Who's free Saturday?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(thread.getByText("Who's free Saturday?")).toBeVisible();
  await signOut(page);

  const members = await db`select u.email from chat_members m join chat_channels c on c.id = m.channel_id join "user" u on u.id = m.user_id where c.kind = 'group' and c.name = 'Weekend crew' order by u.email`;
  expect(members.map((m) => m.email)).toEqual([TECH.email, OWNER.email].sort());

  // (Keegan turned chat notifications off in the inbox test, so check the page rather than the bell.)
  await techSignIn(page);
  await page.goto("/inbox/team");
  await expect(page.getByRole("navigation", { name: "Channels" }).getByText("Weekend crew")).toBeVisible();
  await page.getByRole("link", { name: `Open customer ${cust.display_name}` }).click();
  await page.waitForURL(/\/customers\/[0-9a-f-]+$/);
  await signOut(page);
});

test("availability: a tech adds days they can work and asks for one off; the owner sees the week", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const next = new Date();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const monthName = next.toLocaleDateString("en-CA", { month: "long", timeZone: "UTC" });
  const iso = (d: number) => `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

  await techSignIn(page);
  await page.goto("/availability");
  await expect(page.getByRole("heading", { name: "When I can work" })).toBeVisible();
  await page.getByRole("link", { name: "Next month" }).click();
  await page.getByRole("gridcell", { name: new RegExp(`${monthName} 10\\b`) }).click();
  await page.getByRole("gridcell", { name: new RegExp(`${monthName} 11\\b`) }).click();
  await expect(page.getByText("2 days picked")).toBeVisible();
  await page.getByRole("checkbox", { name: "Any time that day" }).click();
  await page.getByLabel("From", { exact: true }).fill("09:00");
  await page.getByLabel("Until", { exact: true }).fill("15:00");
  await page.getByRole("button", { name: "I can work these days" }).click();
  await expect(page.getByText("Saved 2 days")).toBeVisible();
  await expect(page.getByRole("gridcell", { name: new RegExp(`${monthName} 10, can work 9–3p`) })).toBeVisible();
  const rows = await db`select day::text, start_time::text from work_days w join "user" u on u.id = w.user_id where u.email = ${TECH.email} order by day`;
  expect(rows.map((r) => [r.day, r.start_time])).toEqual([
    [iso(10), "09:00:00"],
    [iso(11), "09:00:00"],
  ]);

  await page.getByRole("gridcell", { name: new RegExp(`${monthName} 12\\b`) }).click();
  await page.getByRole("button", { name: "Ask for time off" }).click();
  await expect(page.getByText("Time off requested")).toBeVisible();
  const [off] = await db`select t.starts_on::text, t.status from time_off t join "user" u on u.id = t.user_id where u.email = ${TECH.email} order by t.created_at desc limit 1`;
  expect(off).toMatchObject({ starts_on: iso(12), status: "requested" });
  await signOut(page);

  await signIn(page, OWNER.email, PW);
  await page.getByRole("button", { name: /Notifications/ }).click();
  await expect(page.getByText(`${TECH.name} can work 2 more days`)).toBeVisible();
  await page.goto(`/availability?view=team&week=${iso(10)}`);
  const row = page.getByRole("table", { name: "Who can work" }).getByRole("row").filter({ hasText: TECH.name });
  await expect(row.getByText("9–3p")).toHaveCount(2);
  await expect(row.getByText("Off?")).toBeVisible();
});
