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
