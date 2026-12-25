import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

const CSV = `Contact Id,First Name,Last Name,Business Name,Phone,Email,Created,Tags,Trucks on the road,DND
k1,Hana,Lee,Harbour Roofing,+1 902-555-0181,hana@import.test,2026-01-05,"hot, roofing",12,
k2,Moe,Haddad,Harbour Roofing,+1 902-555-0182,moe@import.test,2026-01-05,,12,
k3,Bea,Cole,Island HVAC,555-01,bea@import.test,2026-02-11,hvac,3,
k4,Sam,Reid,Known Plumbing,+1 902-555-0184,sam@import.test,2026-02-11,,1,
k5,Lou,Marchand,Québec Paysagement,+1 418-555-0185,lou@import.test,2026-02-12,landscaping,7,yes
`;

test("bring in a list, choose what the columns are, undo it, and find people from the top search", async ({ page }) => {
  test.setTimeout(150_000);
  const org = await signUpAgency(page, { name: "Ima Import", email: "ima@import.test", password: "import-pass-1234" }, "Import Agency");
  await db`insert into outbound_prospects (organization_id, company, phone) values (${org}, 'Known Plumbing', '9025550184')`;

  await page.goto("/outbound/prospects");
  await page.getByRole("link", { name: "Import a list" }).click();
  await expect(page.getByRole("heading", { name: "Import prospects" })).toBeVisible();
  await shot(page, "import-start");
  // Saved by Excel, which writes accents its own way.
  await page.locator('input[type=file][aria-label="Choose a CSV file"]').setInputFiles({ name: "GHL contacts.csv", mimeType: "text/csv", buffer: Buffer.from(CSV, "latin1") });
  await expect(page.getByText("GHL contacts.csv, 5 rows")).toBeVisible();
  await expect(page.getByLabel("What Business Name is")).toHaveValue("company");
  await expect(page.getByLabel("What Contact Id is")).toHaveValue("");
  await page.getByLabel("What DND is").selectOption({ label: "Do not call (yes or no)" });
  await page.getByLabel("What Trucks on the road is").selectOption({ label: "New field: Trucks on the road" });
  await shot(page, "import-columns");
  await page.getByLabel("Call list").selectOption({ label: "Make a new list" });
  await expect(page.getByLabel("Name of the new list")).toHaveValue("GHL contacts");
  await page.getByLabel("Tag everybody").fill("GHL");
  await page.getByText("Fill in what's missing, and change nothing else").click();
  await expect(page.getByText("1 business name is on more than one row.")).toBeVisible();
  await page.getByRole("button", { name: "Import 5 rows" }).scrollIntoViewIfNeeded();
  await shot(page, "import-options");
  // Two columns can't both be the phone.
  await page.getByLabel("What Created is").selectOption({ label: "Phone" });
  await expect(page.getByText("Two columns go to Phone.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import 5 rows" })).toBeDisabled();
  await page.getByLabel("What Created is").selectOption({ label: "Leave it out" });
  await page.getByRole("button", { name: "Import 5 rows" }).click();
  await expect(page.getByText("Import finished")).toBeVisible();
  for (const t of ["3 prospects added", "1 more person added to them", "1 already on file, blanks filled in"]) await expect(page.getByRole("listitem").filter({ hasText: new RegExp(`^${t}$`) })).toBeVisible();
  await expect(page.getByText(/Left out: 1 phone number wasn't a 10-digit one/)).toBeVisible();
  await page.evaluate(() => scrollTo(0, 0));
  await shot(page, "import-done");
  await expect(page.getByRole("link", { name: "See prospects" })).toHaveAttribute("href", /\?list=[0-9a-f-]{36}$/);
  const [quebec] = await db`select company, dnc, tags, custom from outbound_prospects where organization_id = ${org} and company like 'Qu%'`;
  expect(quebec).toMatchObject({ company: "Québec Paysagement", dnc: true, tags: ["GHL", "landscaping"], custom: { trucks_on_the_road: "7" } });

  // Moe is at Harbour Roofing.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Moe Had");
  await expect(page.getByText("Harbour Roofing").first()).toBeVisible();
  await shot(page, "import-search");
  await page.getByText("Harbour Roofing").first().click();
  await expect(page).toHaveURL(/\/outbound\/prospects\/[0-9a-f-]{36}/);

  await page.goto("/outbound/prospects/import");
  // Pasted straight from a spreadsheet.
  await page.getByLabel("Or paste rows from a spreadsheet").fill("Company\tPhone\nPasted Paving\t902-555-0190");
  await page.getByRole("button", { name: "Use these rows" }).click();
  await expect(page.getByText("Pasted list, 1 row")).toBeVisible();
  await expect(page.getByLabel("What Phone is")).toHaveValue("phone");
  await page.getByRole("button", { name: "Other file" }).click();
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Undo GHL contacts.csv" }).click();
  await expect(page.getByText("Undone. 3 removed").first()).toBeVisible();
  const left = await db`select company from outbound_prospects where organization_id = ${org}`;
  expect(left.map((r) => r.company)).toEqual(["Known Plumbing"]);
});
