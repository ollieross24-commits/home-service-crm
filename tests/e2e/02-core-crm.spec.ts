import { expect, test, type Page } from "@playwright/test";
import { OWNER, db, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });

const PW = "brand-new-password-1"; // set by 01-foundation's password reset test
const TECH = { name: "Keegan Woikin", email: "keegan@rosswashes.test", password: "keegan-password-1" };

async function owner(page: Page) {
  await signIn(page, OWNER.email, PW);
}

test("owner invites a technician who joins", async ({ page }) => {
  await owner(page);
  await page.goto("/team");
  await page.getByRole("button", { name: "Invite" }).click();
  await page.getByRole("dialog").getByLabel("Email").fill(TECH.email);
  await page.getByRole("dialog").getByLabel("Name").fill(TECH.name);
  await page.getByRole("combobox", { name: "Role" }).selectOption({ label: "Technician" });
  await page.getByRole("button", { name: "Send invitation" }).click();
  const link = await page.getByLabel("Invitation link").inputValue();
  await page.getByRole("button", { name: "Done" }).click();
  await signOut(page);
  await page.goto(link.replace(/^https?:\/\/[^/]+/, ""));
  await page.getByLabel("Choose a password").fill(TECH.password);
  await page.getByRole("button", { name: "Create account & join" }).click();
  await page.waitForURL(/\/field/);
  await expect(page.getByText("Nothing booked for you yet")).toBeVisible();
});

test("lead → estimate → customer accepts online with signature and books a time", async ({ page, browser }) => {
  await owner(page);
  // create lead
  await page.goto("/leads?new=1");
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("First name").fill("Jane");
  await dlg.getByLabel("Last name").fill("Smith");
  await dlg.getByLabel("Phone").fill("902-555-0142");
  await dlg.getByLabel("Email").fill("jane@customer.test");
  // Address search: pick the suggestion and city, postal code and map point fill in.
  await dlg.getByRole("combobox", { name: "Address" }).fill("44 Queen St");
  await dlg.getByRole("option", { name: /44 Queen St, Charlottetown/ }).click();
  await expect(dlg.getByText("On the map ✓")).toBeVisible();
  await expect(dlg.getByText("Charlottetown, PE, C1A 1A1 · Edit")).toBeVisible();
  await dlg.getByLabel("Source").selectOption({ label: "Door Knock" });
  await dlg.getByLabel("Window Cleaning").check();
  await dlg.getByRole("button", { name: "Add lead" }).click();
  await expect(page.getByText("Lead added")).toBeVisible();
  await page.getByRole("link", { name: "Jane Smith" }).first().click();
  await page.waitForURL(/\/leads\/[0-9a-f-]+$/);
  // The new lead shows up on the door-knocking map by itself.
  await expect
    .poll(async () => (await db`select p.address from canvass_pins p join leads l on l.id = p.lead_id where l.email = 'jane@customer.test'`).map((r) => r.address))
    .toEqual(["44 Queen St, Charlottetown"]);

  // estimate from lead
  await page.getByRole("link", { name: "Create estimate" }).click();
  await page.waitForURL(/\/estimates\/new\?lead=/);
  await page.getByLabel("Title").fill("Spring clean");
  await page.getByRole("combobox", { name: "Add a service from the price book" }).selectOption({ label: "Window Cleaning · $250.00" });
  await page.getByRole("button", { name: "Custom item" }).click();
  await page.getByLabel("Item 2 name").fill("Gutter flush");
  await page.getByLabel("Item 2 price").fill("120");
  await page.getByText("Optional add-on (customer chooses)").nth(1).click();
  await expect(page.getByText("$287.50").first()).toBeVisible(); // 250 + 15% HST, add-on excluded
  await page.getByRole("button", { name: "Save estimate" }).click();
  await page.waitForURL(/\/estimates\/[0-9a-f-]+$/);
  await expect(page.getByRole("heading", { name: /Estimate #\d+/ })).toBeVisible();

  // No email domain: Squall doesn't send it; the business emails it from Gmail and the estimate counts as sent
  await expect(page.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  await page.context().route("https://mail.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: "Gmail" }));
  const gmail = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByRole("menuitem", { name: "Email from Gmail" }).click();
  const tab = await gmail;
  await expect(page.getByText("Estimate marked as sent")).toBeVisible();
  await expect.poll(() => tab.url()).toContain("mail.google.com/mail/?view=cm");
  expect(decodeURIComponent(tab.url())).toContain("/p/estimate/");
  await tab.close();
  const [row] = await db`select public_token from estimates order by created_at desc limit 1`;

  // customer opens link in a fresh browser
  const ctx = await browser.newContext();
  const cust = await ctx.newPage();
  await cust.goto(`/p/estimate/${row.public_token}`);
  await expect(cust.getByText("Prepared for")).toBeVisible();
  await cust.getByLabel("Add Gutter flush").click();
  await expect(cust.getByText("$425.50").first()).toBeVisible(); // (250+120)*1.15
  // pick the first available day/time
  await cust.locator("button", { hasText: /AM|PM/ }).first().click();
  const canvas = cust.getByLabel("Draw your signature");
  const box = (await canvas.boundingBox())!;
  await cust.mouse.move(box.x + 20, box.y + 40);
  await cust.mouse.down();
  await cust.mouse.move(box.x + 120, box.y + 80, { steps: 8 });
  await cust.mouse.move(box.x + 200, box.y + 30, { steps: 8 });
  await cust.mouse.up();
  await cust.getByText("I accept this estimate").click();
  await cust.getByRole("button", { name: "Accept & request this time" }).click();
  await expect(cust.getByText("Thank you — this estimate is accepted.")).toBeVisible();
  // Asking for a time isn't booking it: they're told the company will reach out.
  await expect(cust.getByText(/will reach out to confirm that time/)).toBeVisible();
  await ctx.close();

  // staff side: estimate accepted, the time is a request waiting on the business, lead converted
  await page.reload();
  await expect(page.getByText(/Accepted and signed by Jane Smith/)).toBeVisible();
  await page.getByRole("link", { name: "Open the job" }).click();
  await expect(page.getByText("Online booking request")).toBeVisible();
  await page.getByRole("button", { name: "Confirm this time" }).click();
  await expect(page.getByText("Nothing is sent for you.")).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Online booking request")).toHaveCount(0);
  await expect(page.getByText("Scheduled").first()).toBeVisible();
  await expect(page.getByText("Gutter flush")).toBeVisible();
  await expect(page.getByText("$425.50")).toBeVisible();
  const [lead] = await db`select customer_id from leads where display_name = 'Jane Smith'`;
  expect(lead.customer_id).toBeTruthy();
});

test("office assigns the technician; tech completes the job from My day", async ({ page, browser }) => {
  await owner(page);
  await page.goto("/jobs");
  await page.getByRole("link", { name: "Jane Smith" }).first().click();
  await page.getByRole("button", { name: "Reschedule" }).click();
  await page.getByRole("dialog").getByText(TECH.name).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Scheduled", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(TECH.name).first()).toBeVisible();

  const ctx = await browser.newContext({ permissions: [] });
  const tech = await ctx.newPage();
  await tech.goto("/login");
  await tech.getByLabel("Email").fill(TECH.email);
  await tech.getByLabel("Password").fill(TECH.password);
  await tech.getByRole("button", { name: "Sign in" }).click();
  await tech.waitForURL(/\/field/);
  // the job may be later this week rather than today
  const [job] = await db`select id from jobs order by created_at desc limit 1`;
  await tech.goto(`/jobs/${job.id}`);
  await tech.getByRole("button", { name: "Start job" }).click();
  await expect(tech.getByText("Job started")).toBeVisible();
  await tech.getByRole("button", { name: "Complete job" }).click();
  await expect(tech.getByText("Job completed")).toBeVisible();
  // technicians can't see the internal settings
  await tech.goto("/settings");
  await expect(tech).toHaveURL(/no-access/);
  await ctx.close();

  // revenue shows on the dashboard and customer profile
  await page.goto("/dashboard?period=month");
  await expect(page.getByText("Completed revenue").first()).toBeVisible();
  await expect(page.getByText("$370.00").first()).toBeVisible(); // pre-tax
});

test("calendar shows jobs and the customer list exports CSV", async ({ page }) => {
  await owner(page);
  await page.goto("/calendar?view=month");
  await expect(page.getByRole("link", { name: /Jane Smith/ }).first()).toBeVisible();
  await page.goto("/customers");
  await expect(page.getByRole("link", { name: "Jane Smith" })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSV" }).click();
  const file = await download;
  const text = await (await file.createReadStream()).toArray();
  expect(Buffer.concat(text).toString()).toContain("Jane Smith");
});

test("new job for a brand-new customer in one go, and a short new customer form", async ({ page }) => {
  await owner(page);
  await page.goto("/jobs/new");
  await page.getByRole("button", { name: "New customer" }).click();
  await page.getByPlaceholder("First and last name").fill("Pat Doyle");
  await page.getByLabel(/^Phone/).fill("902-555-0199");
  await page.getByRole("combobox", { name: "Address" }).fill("8 Elm Ave");
  await page.getByRole("option", { name: /8 Elm Ave/ }).click();
  await page.getByRole("combobox", { name: "Add a service from the price book" }).selectOption({ label: "Window Cleaning · $250.00" });
  // Notes, title and costs stay tucked away until wanted.
  await expect(page.getByLabel("Instructions for the crew")).toBeHidden();
  await page.getByRole("button", { name: "Create job" }).click();
  await page.waitForURL(/\/jobs\/[0-9a-f-]+$/);
  await expect(page.getByText("Pat Doyle").first()).toBeVisible();
  const [c] = await db`select a.line1, a.city, a.lat from customers c join addresses a on a.customer_id = c.id where c.display_name = 'Pat Doyle'`;
  expect(c).toMatchObject({ line1: "8 Elm Ave", city: "Charlottetown", lat: 46.2382 });

  // New customer: name, phone, email and address up front; the rest under "More details".
  await page.goto("/customers");
  await page.getByRole("button", { name: "New customer" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByLabel("Other phone")).toBeHidden();
  await dlg.getByLabel("First name").fill("Lee");
  await dlg.getByLabel("Last name").fill("Arsenault");
  await dlg.getByRole("button", { name: "Pick on map" }).click();
  const picker = page.getByRole("dialog", { name: "Pick the spot on the map" });
  await expect(picker.getByRole("button", { name: "Zoom in" })).toBeVisible(); // map loaded
  await picker.getByRole("application").click({ position: { x: 120, y: 120 } });
  await expect(picker.getByText(/Test Rd, Charlottetown/)).toBeVisible();
  await picker.getByRole("button", { name: "Use this spot" }).click();
  await expect(dlg.getByRole("combobox", { name: "Street address" })).toHaveValue(/Test Rd$/);
  await dlg.getByRole("button", { name: "Create customer" }).click();
  await page.waitForURL(/\/customers\/[0-9a-f-]+$/);
  const [a] = await db`select a.line1, a.lat from customers c join addresses a on a.customer_id = c.id where c.display_name = 'Lee Arsenault'`;
  expect(a.line1).toMatch(/Test Rd$/);
  expect(a.lat).not.toBeNull();
});
