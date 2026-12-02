import { expect, test } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { db, OWNER, signIn } from "./support";

test.describe.configure({ mode: "serial" });
const PW = "brand-new-password-1"; // set by 01-foundation's password reset test

// A small made-up export in RevDek's layout.
const zip = Buffer.from(
  zipSync({
    "oldcrm-export/revdek-customers-2026-12-01.csv": strToU8(
      `"id","first_name","last_name","email","phone","address","notes","service_plan","lat","lng","created_at"\n` +
        `"c-100","Imogen","Port","imogen@import.test","+19025550901","7 Harbour Rd, Montague, PE C0A 1R0, Canada","Dog in yard","Biannual Plan","46.16","-62.65","2026-01-02"\n` +
        `"c-101","Ira","Stone","","+19025550902","8 Hill St","","None (N/A)","",""`,
    ),
    "oldcrm-export/revdek-jobs-2026-12-01.csv": strToU8(
      `"id","customer_id","date","time","address","service_type","price","role_assignments_Rep","role_assignments_Tech","notes","completed"\n` +
        `"j-100","c-100","2026-05-04","10:00:00","7 Harbour Rd","[""Window Cleaning""]","300","Sam","Kim","","true"\n` +
        `"j-101","c-101","2027-02-10","13:30:00","8 Hill St","[""Pressure Washing""]","180","","","","false"`,
    ),
    "oldcrm-export/revdek-invoices-2026-12-01.csv": strToU8(`"id","customer_id","invoice_number","date","due_date","amount","status"\n"i-100","c-100","INV-OLD-1","2026-05-04","2026-05-18","300","Paid"`),
    "oldcrm-export/revdek-expenses-2026-12-01.csv": strToU8(`"id","vendor","amount","date","notes","category_name"\n"e-100","Ladder Depot","120.50","2026-05-01","New ladder","Imported equipment"`),
    "oldcrm-export/revdek-map_pins-2026-12-01.csv": strToU8(
      `"id","lat","lng","pin_type","pin_name","customer_id","customer_address"\n"p-100","46.17","-62.66","no_answer","9 Harbour Rd","",""\n"p-101","46.16","-62.65","check","7 Harbour Rd","c-100","7 Harbour Rd"`,
    ),
    "oldcrm-export/revdek-leads-2026-12-01.csv": strToU8(`"notice"\n"Nothing to export"`),
    "oldcrm-export/revdek-crew-2026-12-01.csv": strToU8(`"id","name","role","email","phone"\n"u-1","Kim Tran","Tech","kim@import.test",""`),
  }),
);

test("bring customers, jobs, invoices, expenses and map pins over from another CRM's zip", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/import");
  await page.getByLabel("Export file").setInputFiles({ name: "revdek-export-2026-12-01.zip", mimeType: "application/zip", buffer: zip });

  await expect(page.getByRole("heading", { name: "From RevDek" })).toBeVisible();
  await expect(page.getByText("1 finished, 1 still to do")).toBeVisible();
  await expect(page.getByText(/1 team member/)).toBeVisible();
  await page.getByRole("button", { name: "Import 8 records" }).click();
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("8 added.")).toBeVisible();

  const [c] = await db`select c.id, c.tags, a.city, a.province, a.postal_code, a.lat from customers c join addresses a on a.customer_id = c.id where c.email = 'imogen@import.test'`;
  expect(c).toMatchObject({ city: "Montague", province: "PE", postal_code: "C0A 1R0", lat: 46.16 });
  expect(c.tags).toEqual(["biannual plan"]);
  const [note] = await db`select body from notes where entity_id = ${c.id}`;
  expect(note.body).toBe("Dog in yard");

  const js = await db`select status, total_cents, internal_notes, completed_at from jobs where customer_id = ${c.id}`;
  expect(js).toHaveLength(1);
  expect(js[0].status).toBe("completed");
  expect(Number(js[0].total_cents)).toBe(30000);
  expect(js[0].internal_notes).toContain("Tech: Kim");

  // the paid invoice is in the books on the day it happened, and attached to its job
  const [inv] = await db`select id, status, job_id, total_cents from invoices where customer_id = ${c.id}`;
  expect(inv.status).toBe("paid");
  expect(inv.job_id).not.toBeNull();
  const entries = await db`select entry_date::text as d from journal_entries where source_id = ${inv.id}`;
  expect(entries.map((e) => e.d)).toEqual(["2026-05-04"]);
  const [exp] = await db`select e.total_cents, e.incurred_on::text as d, c.name from expenses e join expense_categories c on c.id = e.category_id where e.vendor = 'Ladder Depot'`;
  expect(exp).toMatchObject({ d: "2026-05-01", name: "Imported equipment" });
  expect(Number(exp.total_cents)).toBe(12050);

  const pins = await db`select p.customer_id, s.key from canvass_pins p join canvass_statuses s on s.id = p.status_id where p.lat in (46.17, 46.16) and p.lng in (-62.66, -62.65)`;
  expect(pins.map((p) => p.key).sort()).toEqual(["not_home", "sold"]);
  expect(pins.find((p) => p.key === "sold")?.customer_id).toBe(c.id);

  // old jobs aren't offered for billing again
  await page.goto("/invoices/batch");
  await expect(page.getByText("Imogen Port")).toHaveCount(0);

  // running the same file again adds nothing
  await page.goto("/settings/import");
  await expect(page.getByText(/From RevDek: .*2 customers/)).toBeVisible();
  await page.getByLabel("Export file").setInputFiles({ name: "revdek-export-2026-12-01.zip", mimeType: "application/zip", buffer: zip });
  await page.getByRole("button", { name: "Import 8 records" }).click();
  await expect(page.getByText("0 added, 8 already here.")).toBeVisible({ timeout: 60_000 });
  const [{ n }] = await db`select count(*)::int as n from customers where email = 'imogen@import.test'`;
  expect(n).toBe(1);
});

test("a plain spreadsheet of clients works too, and a file with nothing usable says so", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/import");
  await page.getByLabel("Export file").setInputFiles({ name: "clients.csv", mimeType: "text/csv", buffer: Buffer.from("Client name,E-mail,Phone number,Street 1,City,Province,Postal code\nOtto Gray,otto@import.test,902 555 0903,3 Bay Ave,Souris,PE,C0A 2B0\n") });
  await expect(page.getByRole("heading", { name: "From your file" })).toBeVisible();
  await page.getByRole("button", { name: "Import 1 record" }).click();
  await expect(page.getByText("1 added.")).toBeVisible({ timeout: 60_000 });
  const [o] = await db`select c.first_name, c.last_name, a.line1 from customers c join addresses a on a.customer_id = c.id where c.email = 'otto@import.test'`;
  expect(o).toMatchObject({ first_name: "Otto", last_name: "Gray", line1: "3 Bay Ave" });

  await page.getByRole("button", { name: "Import another file" }).click();
  await page.getByLabel("Export file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.getByText(/couldn't find any CSV files/)).toBeVisible();
});

test("drop a logo file on company settings and it shows on the public quote form", async ({ page, request }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings");
  // 2x2 red PNG
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8DwnwEJMBIWAH5/Bf2yB7aKAAAAAElFTkSuQmCC", "base64");
  await page.getByLabel("Logo file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await expect(page.getByText("Logo saved")).toBeVisible();
  await expect(page.getByRole("img", { name: "Your logo" })).toBeVisible();
  const [o] = await db`select id, slug, logo_url, logo_type from organizations where logo_data is not null limit 1`;
  expect(o.logo_type).toBe("image/png");
  const res = await request.get(new URL(o.logo_url).pathname + new URL(o.logo_url).search);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/png");
  await page.goto(`/q/${o.slug}`);
  await expect(page.locator(`img[src="${o.logo_url}"]`)).toBeVisible();
});
