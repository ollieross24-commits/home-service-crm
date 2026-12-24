import postgres from "postgres";
import { config } from "dotenv";
import type { Page } from "@playwright/test";

const env = config({ path: ".env.e2e", processEnv: {} }).parsed!;
export const db = postgres(env.DATABASE_URL, { max: 2, onnotice: () => {} });

export const OWNER = { name: "Ollie Ross", email: "owner@rosswashes.test", password: "correct-horse-battery" };

/** The latest email body sent to an address (emails are recorded even when the provider isn't connected). */
export async function lastEmailTo(address: string) {
  const rows = await db`select subject, html, status from outbound_emails where to_address = ${address.toLowerCase()} order by created_at desc limit 1`;
  return rows[0] as { subject: string; html: string; status: string } | undefined;
}

export function extractLink(html: string, pathPart: string) {
  const m = html.match(new RegExp(`href="([^"]*${pathPart}[^"]*)"`));
  return m ? m[1].replaceAll("&amp;", "&") : null;
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/dashboard/);
}

export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL(/\/login/);
}

/** Fills the business address (defaults to a PEI address). */
export async function fillAddress(page: import("@playwright/test").Page, a: { street?: string; city?: string; postal?: string } = {}) {
  await page.getByLabel("Street address").fill(a.street ?? "12 Queen St");
  await page.getByLabel("City or town").fill(a.city ?? "Charlottetown");
  await page.getByLabel("Postal code").fill(a.postal ?? "C1A 4A2");
}

/** Signs up a business and turns it into the owner-only outbound agency. */
export async function signUpAgency(page: Page, who: { name: string; email: string; password: string }, business: string) {
  await page.goto("/signup");
  await page.getByRole("checkbox", { name: /Vending/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: "Just me" }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Business name").fill(business);
  await page.getByRole("button", { name: "Continue" }).click();
  await fillAddress(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Save my setup" }).click();
  await page.getByLabel("Your name").fill(who.name);
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Password").fill(who.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/guide=1/);
  await page.getByRole("button", { name: "End the guide" }).click();
  await page.waitForURL(/\/welcome\?plans=1|\/vending$/);
  await db`insert into platform_staff (user_id, role) select id, 'owner' from "user" where email = ${who.email} on conflict do nothing`;
  // By who signed up: two tests in one run can use the same business name.
  const [org] = await db`update organizations set industries = '{agency}', billing_status = 'exempt' where id = (select m.organization_id from memberships m join "user" u on u.id = m.user_id where u.email = ${who.email}) returning id`;
  return org.id as string;
}

/** Saves a picture when SHOTS names a folder, so a run can also be looked at. */
export async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}-phone.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
}
