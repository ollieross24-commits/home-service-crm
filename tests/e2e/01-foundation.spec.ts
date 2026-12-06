import { expect, test } from "@playwright/test";
import { OWNER, db, extractLink, lastEmailTo, signIn, signOut, fillAddress } from "./support";

test.describe.configure({ mode: "serial" });

const TECH = { name: "Cohen Stewart", email: "cohen@rosswashes.test", password: "tech-password-123" };

test("first run: owner creates account and business", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/setup");
  // One question per screen; tapping a single answer moves on by itself. Trades are pick-all-that-apply.
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Pick at least one. You can add more later.")).toBeVisible();
  await page.getByRole("checkbox", { name: /Exterior cleaning/ }).check();
  await page.getByRole("checkbox", { name: /Holiday & permanent lighting/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "What do you offer?" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Holiday & permanent lighting" })).toBeVisible(); // grouped by trade
  await page.getByRole("checkbox", { name: "Soft Wash" }).uncheck();
  await page.getByRole("checkbox", { name: "Christmas Light Takedown" }).uncheck();
  await expect(page.getByRole("checkbox", { name: "Christmas Lights" })).toBeChecked();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "A little about how you work" })).toBeVisible();
  await page.getByRole("radio", { name: "Both" }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: "2 to 5 people" }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: /Winning more work/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "What's your business called?" })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Enter your business name.")).toBeVisible();
  await page.getByLabel("Business name").fill("Ross' Washes");
  await page.getByLabel("Business name").press("Enter");

  await expect(page.getByRole("heading", { name: "Where are you based?" })).toBeVisible();
  // The address follows the country: the US shows states and ZIP codes.
  await page.getByLabel("Country").selectOption("US");
  await expect(page.getByLabel("State")).toBeVisible();
  await expect(page.getByLabel("ZIP code")).toBeVisible();
  await page.getByLabel("Country").selectOption("CA");
  await expect(page.getByLabel("Province or territory")).toHaveValue("PE");
  await fillAddress(page, { postal: "12345" });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(/Enter a valid postal code/)).toBeVisible();
  await page.getByLabel("Postal code").fill("c1a4a2");
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Ross' Washes is ready to go" })).toBeVisible();
  await expect(page.getByText("4 services in your price book")).toBeVisible();
  await expect(page.getByText("Roofline measuring on the satellite map and light mockups")).toBeVisible();
  await expect(page.getByText("Sales tax for Prince Edward Island")).toBeVisible();
  await page.getByRole("button", { name: "Save my setup" }).click();
  // The login comes last.
  await page.getByLabel("Your name").fill(OWNER.name);
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password").fill(OWNER.password);
  await page.getByRole("button", { name: "Create account" }).click();

  // The guided setup starts on the dashboard and walks page by page. The very first business is the platform owner's,
  // so it ends without a trial or plans.
  await page.waitForURL(/\/dashboard\?guide=1/);
  await expect(page.getByRole("heading", { name: "Your setup checklist" })).toBeVisible();
  const guide = page.getByRole("dialog", { name: "Your setup checklist" });
  await expect(guide.getByText(/Setup 1 of \d+/)).toBeVisible();
  await guide.getByRole("button", { name: "Next" }).click();
  await page.waitForURL(/\/settings\/pricebook/);
  await expect(page.getByRole("heading", { name: "Set your prices" })).toBeVisible();
  await page.getByRole("dialog", { name: "Set your prices" }).getByRole("button", { name: "Back" }).click();
  await page.waitForURL(/\/dashboard/);
  await page.getByRole("button", { name: "End the guide" }).click();
  await page.waitForURL(/\/welcome\?plans=1/);
  await expect(page.getByRole("heading", { name: "You're all set" })).toBeVisible();
  await page.getByRole("link", { name: "Open Squall" }).click();

  await page.waitForURL(/\/dashboard/);
  await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening), Ollie/ })).toBeVisible();
  // The checklist follows the goal they picked: prices first, then a customer and a quote.
  await expect(page.getByRole("heading", { name: "Your first week" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open price book" })).toHaveCount(0); // window cleaning already has a price
  // Lighting puts its own first steps in front of the goal's.
  await expect(page.getByRole("link", { name: "Lighting prices" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Add your first customer/ })).toBeVisible();
});

test("sign-up stays open for new businesses (from the login page)", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page.getByRole("heading", { name: "What kind of business do you run?" })).toBeVisible();
  await ctx.close();
});

test("owner edits company settings, hours and the tax switch", async ({ page }) => {
  await signIn(page, OWNER.email, OWNER.password);
  await page.goto("/settings");
  await page.getByLabel("Phone").fill("902-555-0100");
  await page.getByLabel("Street address").fill("12 Harbour St");
  await page.getByLabel("City or town").fill("Charlottetown");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Company details saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("City or town")).toHaveValue("Charlottetown");

  // Validation error is shown, nothing saved
  await page.getByLabel("Website").fill("not a url");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Please check the highlighted fields.").first()).toBeVisible();

  await page.goto("/settings/taxes");
  await expect(page.getByRole("switch", { name: "Add 15% tax to new estimates and invoices" })).toHaveAttribute("aria-checked", "true");

  await page.goto("/settings/hours");
  await expect(page.getByText("Islander Day").first()).toBeVisible();
  await page.getByLabel("Sunday open").click();
  await page.getByRole("button", { name: "Save hours" }).click();
  await expect(page.getByText("Business hours saved")).toBeVisible();

  await page.goto("/settings/audit");
  await expect(page.getByText("Company").first()).toBeVisible();
});

test("owner invites a technician; email isn't connected so the link is shown", async ({ page }) => {
  await signIn(page, OWNER.email, OWNER.password);
  await page.goto("/team");
  await page.getByRole("button", { name: "Invite" }).click();
  await page.getByRole("dialog").getByLabel("Email").fill(TECH.email);
  await page.getByRole("dialog").getByLabel("Name").fill(TECH.name);
  await page.getByRole("combobox", { name: "Role" }).selectOption({ label: "Technician" });
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(/Email isn't connected/)).toBeVisible();
  const link = await page.getByLabel("Invitation link").inputValue();
  expect(link).toContain("/invite/");

  const mail = await lastEmailTo(TECH.email);
  expect(mail?.status).toBe("not_sent");
  await page.getByRole("button", { name: "Done" }).click();
  await signOut(page);

  // Technician accepts
  await page.goto(link.replace(/^https?:\/\/[^/]+/, ""));
  await expect(page.getByRole("heading", { name: "Join Ross' Washes" })).toBeVisible();
  await page.getByLabel("Choose a password").fill(TECH.password);
  await expect(page.getByLabel("Province you work in")).toHaveValue("PE");
  await page.getByRole("button", { name: "Create account & join" }).click();
  await page.waitForURL(/\/field/);
  const [prof] = await db`select p.province from employee_profiles p join "user" u on u.id = p.user_id where u.email = ${TECH.email}`;
  expect(prof.province).toBe("PE");

  // Technicians don't have dashboard.view → sent to no-access with permission reason; nav is limited
  await page.goto("/team");
  await expect(page).toHaveURL(/no-access/);
  await page.goto("/payroll");
  await expect(page.getByRole("heading", { name: "My pay" })).toBeVisible();
  await expect(page.getByText("No pay stubs yet")).toBeVisible();
  await page.goto("/inbox");
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await page.getByRole("button", { name: "Work" }).click();
  await expect(page.getByRole("link", { name: /^Time clock/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Availability/ })).toBeVisible();
  await page.keyboard.press("Escape");

  // Invitation can't be reused
  await signOut(page);
  await page.goto(link.replace(/^https?:\/\/[^/]+/, ""));
  await expect(page.getByText("This invitation was already used.")).toBeVisible();
});

test("owner gets notified, then deactivates the technician who loses access", async ({ page, browser }) => {
  await signIn(page, OWNER.email, OWNER.password);
  // event processed after the accept; notification should exist
  await page.getByRole("button", { name: /Notifications/ }).click();
  await expect(page.getByText("Cohen Stewart joined the team")).toBeVisible();
  await page.keyboard.press("Escape");

  // Tech signs in in a separate browser
  const techCtx = await browser.newContext();
  const tech = await techCtx.newPage();
  await tech.goto("/login");
  await tech.getByLabel("Email").fill(TECH.email);
  await tech.getByLabel("Password").fill(TECH.password);
  await tech.getByRole("button", { name: "Sign in" }).click();
  await tech.waitForURL(/\/field/);
  // My day is in the technician's menu, and not in the owner's.
  await expect(tech.getByRole("link", { name: "My day", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "My day", exact: true })).toHaveCount(0);

  await page.goto("/team");
  await page.getByRole("button", { name: "Actions for Cohen Stewart" }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("menuitem", { name: "Deactivate" }).click();
  await expect(page.getByText("Deactivated and signed out")).toBeVisible();

  await tech.goto("/field");
  await expect(tech).toHaveURL(/\/login/);
  await techCtx.close();
});

test("password reset via emailed link", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
  const mail = await lastEmailTo(OWNER.email);
  const link = extractLink(mail!.html, "reset-password");
  expect(link).toBeTruthy();
  await page.goto(link!);
  await page.waitForURL(/reset-password\?token=/);
  await page.getByLabel("New password").fill("brand-new-password-1");
  await page.getByLabel("Confirm password").fill("brand-new-password-1");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByText("Your password was changed")).toBeVisible();
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password").fill("brand-new-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/dashboard/);
  OWNER.password = "brand-new-password-1";
});

test("wrong password is rejected", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password").fill("definitely-wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("command palette finds pages and people", async ({ page }) => {
  await signIn(page, OWNER.email, "brand-new-password-1");
  await page.keyboard.press("Control+k");
  await page.getByRole("textbox", { name: "Search" }).fill("cohen");
  await expect(page.getByRole("option", { name: /Cohen Stewart/ })).toBeVisible();
  await page.getByRole("textbox", { name: "Search" }).fill("tax");
  await page.keyboard.press("Escape");
});
