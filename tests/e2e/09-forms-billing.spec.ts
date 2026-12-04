import path from "node:path";
import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });
// Chrome blocks a page from loading scripts from "localhost" (local network access). Real websites load the
// embed script from the app's public address, so the check is turned off for this local test only.
test.use({ launchOptions: { executablePath: "/opt/pw-browsers/chromium", args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests"] } });
const PW = "brand-new-password-1";

test("build a website form, embed it on another site, and submissions become leads", async ({ page, browser, request, baseURL }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/forms");
  await page.getByRole("button", { name: "New form" }).click();
  await page.waitForURL(/\/settings\/forms\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Add question" }).click();
  const last = page.getByRole("textbox", { name: /Question \d+ label/ }).last();
  await last.fill("How did you hear about us?");
  await page.getByRole("button", { name: "Save form" }).click();
  await expect(page.getByText("Form saved")).toBeVisible();
  const [f] = await db`select public_id from web_forms order by created_at desc limit 1`;
  const builderUrl = page.url();

  // an outside website using the one-line embed
  const ctx = await browser.newContext();
  const site = await ctx.newPage();
  await site.route("http://127.0.0.1:3100/__outside-site", (r) => r.fulfill({ contentType: "text/html", body: `<html><body><h1>Ross' Washes site</h1><div data-crm-form="${f.public_id}"></div><script src="${baseURL}/embed.js" async></script></body></html>` }));
  await site.goto("http://127.0.0.1:3100/__outside-site");
  // drawn right in the page (no iframe), so the visitor never leaves the site
  await expect(site.locator("iframe")).toHaveCount(0);
  const form = site.locator("[data-crm-form]");
  await form.getByRole("button", { name: "Request my quote" }).click();
  await expect(form.getByText("Please fill this in.").first()).toBeVisible();
  await form.getByLabel("Your name").fill("Embed Visitor");
  await form.getByLabel("Phone").fill("902-555-0177");
  await form.getByLabel("How did you hear about us?").fill("Saw your truck");
  // photos are shrunk in the browser, shown as thumbnails and can be removed before sending
  const photo = path.join(__dirname, "house.png"); // 2400×1800, arrives as a smaller JPEG
  await form.getByLabel("Photos of the job (optional)").setInputFiles([photo, photo]);
  await expect(form.getByRole("img", { name: /Photo \d/ })).toHaveCount(2);
  await form.getByRole("button", { name: "Remove photo 2" }).click();
  await expect(form.getByRole("img", { name: /Photo \d/ })).toHaveCount(1);
  await expect(form.getByText("1 of 6")).toBeVisible();
  await form.getByRole("button", { name: "Request my quote" }).click();
  await expect(form.getByText(/Thanks!/)).toBeVisible();
  expect(site.url()).toBe("http://127.0.0.1:3100/__outside-site");
  await ctx.close();
  const [lead] = await db`select message, utm_source from leads where display_name = 'Embed Visitor'`;
  expect(lead.message).toContain("How did you hear about us?: Saw your truck");
  const pics = await db`select f.content_type, f.kind, f.size_bytes from files f join leads l on l.id = f.entity_id where f.entity_type = 'lead' and l.display_name = 'Embed Visitor'`;
  expect(pics).toHaveLength(1);
  expect(pics[0].content_type).toBe("image/jpeg");
  expect(pics[0].size_bytes).toBeLessThan(400_000);

  // the hosted form page takes photos too, and they show on the lead
  const hosted = await browser.newPage();
  await hosted.goto(`${baseURL}/f/${f.public_id}`);
  await hosted.getByLabel("Your name").fill("Hosted Photos");
  await hosted.getByLabel("Phone").fill("902-555-0178");
  await hosted.getByLabel(/Photos of the job/).setInputFiles(photo);
  await expect(hosted.getByRole("img", { name: "Photo 1" })).toBeVisible();
  await hosted.getByRole("button", { name: "Request my quote" }).click();
  await expect(hosted.getByText(/Thanks!/)).toBeVisible();
  await hosted.close();
  const [hp] = await db`select id from leads where display_name = 'Hosted Photos'`;
  await page.goto(`/leads/${hp.id}`);
  await expect(page.getByText("Photos · 1")).toBeVisible();
  const src = await page.getByRole("img", { name: "Photo 1 from Hosted Photos" }).getAttribute("src");
  expect((await page.request.get(src!)).headers()["content-type"]).toBe("image/jpeg");

  // only image bytes are kept, whatever the file claims to be
  const fake = await request.post(`/api/forms/${f.public_id}`, { headers: { accept: "application/json" }, multipart: { name: "Fake Photo", phone: "902-555-0179", photos: { name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not an image") } } });
  expect(fake.status()).toBe(422);
  await page.goto(builderUrl);
  // someone's own HTML form posting directly
  const r = await request.post(`/api/forms/${f.public_id}`, { form: { name: "Plain Html", email: "plain@example.com" }, maxRedirects: 0 });
  expect(r.status()).toBe(303);
  expect(r.headers().location).toMatch(/\/f\/.+\?sent=1$/);
  const [plain] = await db`select id from leads where display_name = 'Plain Html'`;
  expect(plain).toBeTruthy();

  await page.reload();
  await expect(page.getByRole("link", { name: "Plain Html" })).toBeVisible();

  // the app itself refuses to be framed; forms allow it
  const app = await request.get("/login");
  expect(app.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
  const pub = await request.get(`/f/${f.public_id}`);
  expect(pub.headers()["content-security-policy"]).toContain("frame-ancestors *");
});

test("plan settings: the platform owner's business isn't charged, and every plan is listed", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/plan");
  await expect(page.getByText("This business isn't charged for Squall.")).toBeVisible();
  await expect(page.getByText("No charge")).toBeVisible();
  await expect(page.getByText("Service · Crew")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Plans" })).toBeVisible();
  const [vendor] = await db`select billing_status, trial_ends_at from organizations where name = 'Island Vending'`;
  expect(vendor.billing_status).toBe("trialing");
  expect(vendor.trial_ends_at).not.toBeNull();
});

// ---- Phone screenshots of every screen (only with SHOTS=1) ----

const SHOT_DIR = "/home/user/home-service-crm/screenshots";

async function login(page: import("@playwright/test").Page, email: string, pw: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(pw);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/(dashboard|field)/);
}

test("screens", async ({ browser }) => {
  test.skip(!process.env.SHOTS, "only when taking screenshots");
  test.setTimeout(600_000);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on("console", (m) => {
    if (m.type() === "error" && /Hydration/.test(m.text())) console.log(`HYDRATION-ERROR on ${page.url()}: ${m.text().slice(0, 400)}`);
  });
  let n = 0;
  const shot = async (name: string, url?: string) => {
    if (url) await page.goto(url);
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(400);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (wide > 2) console.log(`OVERFLOW ${name} +${wide}px`);
    await page.screenshot({ path: `${SHOT_DIR}/${String(++n).padStart(2, "0")}-${name}.png` });
  };
  await shot("login", "/login");
  await shot("signup", "/signup");
  await login(page, "owner@rosswashes.test", "brand-new-password-1");
  const id = async (q: string) => ((await db.unsafe(q))[0] as unknown as { id: string })?.id;
  await shot("dashboard", "/dashboard");
  await page.getByRole("button", { name: "Expand menu" }).click();
  await shot("menu");
  await page.keyboard.press("Escape");
  await shot("my-day", "/field");
  await shot("calendar", "/calendar");
  await shot("inbox", "/inbox");
  const conv = await id("select id from conversations limit 1");
  if (conv) await shot("conversation", `/inbox/${conv}`);
  await shot("team-chat", "/inbox/team");
  await shot("leads", "/leads");
  const lead = await id("select id from leads order by created_at desc limit 1");
  await shot("lead", `/leads/${lead}`);
  await shot("customers", "/customers");
  await shot("customer", `/customers/${await id("select id from customers where display_name = 'Jane Smith'")}`);
  await shot("estimates", "/estimates");
  await shot("estimate", `/estimates/${await id("select id from estimates order by created_at limit 1")}`);
  await shot("new-estimate", "/estimates/new");
  await page.mouse.wheel(0, 700);
  await shot("new-estimate-tax-switch");
  await shot("jobs", "/jobs");
  await shot("job", `/jobs/${await id("select id from jobs order by created_at limit 1")}`);
  await shot("service-plans", "/service-plans");
  await shot("service-plan", `/service-plans/${await id("select id from service_plans limit 1")}`);
  await shot("canvassing", "/canvassing");
  await shot("marketing", "/marketing");
  await shot("automations", "/automations");
  await shot("invoices", "/invoices");
  const inv = await id("select id from invoices order by created_at limit 1");
  await shot("invoice", `/invoices/${inv}`);
  const tok = ((await db.unsafe("select public_token from invoices order by created_at limit 1"))[0] as unknown as { public_token: string }).public_token;
  await shot("customer-invoice-page", `/p/invoice/${tok}`);
  await shot("payments", "/payments");
  await shot("expenses", "/expenses");
  await shot("profit", "/profit");
  await shot("reports", "/reports");
  await shot("team", "/team");
  await shot("time-clock", "/time");
  await shot("payroll", "/payroll");
  await shot("settings-company", "/settings");
  await shot("settings-tax", "/settings/taxes");
  await shot("settings-website-forms", "/settings/forms");
  await shot("form-builder", `/settings/forms/${await id("select id from web_forms limit 1")}`);
  await shot("settings-card-payments", "/settings/billing");
  await shot("settings-plan", "/settings/plan");
  await shot("settings-integrations", "/settings/integrations");
  const pub = ((await db.unsafe("select public_id from web_forms limit 1"))[0] as unknown as { public_id: string }).public_id;
  await shot("public-website-form", `/f/${pub}`);
  // business switcher (Ross' Washes + Ross Vending)
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Expand menu" }).click();
  await page.getByRole("button", { name: /Switch business/ }).first().click();
  await shot("business-switcher");
  await page.getByRole("menuitem", { name: /Ross Vending/ }).click();
  await page.waitForURL(/\/vending$/);
  await shot("vending-business-home");
  await page.getByRole("button", { name: "Expand menu" }).click();
  await shot("vending-business-menu");
  await page.keyboard.press("Escape");
  await page.context().clearCookies();
  await login(page, "vera@islandvending.test", "vending-password-1");
  await shot("vending-restock-board", "/vending");
  await shot("vending-machines", "/vending/machines");
  await shot("vending-machine", `/vending/machines/${await id("select id from vending_machines limit 1")}`);
  await shot("vending-locations", "/vending/locations");
  await shot("vending-products", "/vending/products");
  await shot("vending-routes", "/vending/routes");
  await shot("vending-payouts", "/vending/payouts");
  await shot("vending-profit", "/vending/profit");
  const tokm = ((await db.unsafe("select public_token from vending_machines limit 1"))[0] as unknown as { public_token: string }).public_token;
  await shot("vending-qr-report-page", `/m/${tokm}`);
  await ctx.close();
});
