import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("ask a client for files, and get them from their page", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Fern Files", email: "fern@clientfiles.test", password: "clientfiles-pass-123" }, "Harbour Growth");
  await db`update organizations set phone = '9025550192', email = 'hello@clientfiles.test', address_line1 = '1 Water St', city = 'Summerside' where id = ${org}`;
  const [{ id: owner }] = await db`select id from "user" where email = 'fern@clientfiles.test'`;
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, email, city, stage, owner_id, consent_basis, consent_note, consent_at) values (${org}, 'Gallant Roofing', 'Marie Gallant', 'marie@gallant9.test', 'Summerside', 'won', ${owner}, 'customer', 'Client', now()) returning id`;

  // Ask, and be offered to tell them.
  await page.goto(`/outbound/prospects/${p.id}`);
  await page.getByRole("button", { name: "Ask for files" }).click();
  const ask = page.getByRole("dialog");
  await ask.getByRole("button", { name: "Put it on their page" }).click();
  await expect(ask.getByText("Say what you need")).toBeVisible();
  await ask.getByLabel(/What do you need/).fill("- Your logo, as large as you have it\n- Photos of your team\n- The signed ad account form");
  await shot(page, "cf-ask");
  await ask.getByRole("button", { name: "Put it on their page" }).click();
  await expect(page.getByRole("dialog").getByLabel("Message", { exact: true })).toHaveValue(/The list is on your page/);
  await shot(page, "cf-tell");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Files they still have to send")).toBeVisible();
  await page.getByRole("button", { name: "Stop asking for The signed ad account form" }).click();
  await expect(page.getByText("The signed ad account form", { exact: true })).toHaveCount(0);

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy link", exact: true }).click();
  await expect(page.getByText("Link copied")).toBeVisible();
  const link = new URL(await page.evaluate(() => navigator.clipboard.readText())).pathname;
  const ctx = await browser.newContext({ timezoneId: "America/Halifax" });
  const g = await ctx.newPage();
  const errors: string[] = [];
  g.on("pageerror", (e) => errors.push(e.message));
  await g.goto(link);
  const wait = g.getByRole("region", { name: "Waiting for you" });
  await expect(wait.getByRole("listitem")).toHaveCount(2);
  await shot(g, "cf-page");

  // One that isn't what it says, and one that is.
  const photos = wait.getByLabel("Choose files: Photos of your team").first();
  await photos.setInputFiles([{ name: "macro.pdf", mimeType: "application/pdf", buffer: Buffer.from("MZ not a pdf") }, { name: "Équipe 2026.png", mimeType: "image/png", buffer: PNG }]);
  await expect(g.getByRole("status")).toContainText("Harbour Growth has Équipe 2026.png now.");
  await expect(wait.getByRole("listitem")).toHaveCount(1);
  const sent = g.getByRole("region", { name: "Files you sent" });
  await expect(sent.getByRole("listitem")).toHaveCount(1);
  await expect(sent).toContainText("Photos of your team, sent");

  // Something nobody asked for.
  await sent.getByLabel("Choose files").first().setInputFiles([{ name: "big.pdf", mimeType: "application/pdf", buffer: Buffer.concat([PDF, Buffer.alloc(4.3 * 1024 * 1024)]) }, { name: "Old brochure.pdf", mimeType: "application/pdf", buffer: PDF }, { name: "Price list.pdf", mimeType: "application/pdf", buffer: PDF }]);
  await expect(g.getByRole("status")).toContainText("Harbour Growth has your 2 files now.");
  await expect(sent.getByRole("alert")).toContainText("big.pdf is over 4 MB");
  await expect(sent.getByRole("listitem")).toHaveCount(3);
  await shot(g, "cf-sent");

  // The team sees them, with what they were for, and hears about each batch once.
  await page.reload();
  await expect(page.getByText("From them", { exact: true })).toHaveCount(3);
  await expect(page.getByText(/^1 KB, .* for: Photos of your team$/)).toBeVisible();
  await expect(page.getByText("Files they still have to send")).toBeVisible();
  const href = await page.getByRole("link", { name: "Équipe 2026.png" }).getAttribute("href");
  const got = await page.request.get(href!);
  expect([got.status(), got.headers()["content-type"]]).toEqual([200, "image/png"]);
  await page.getByRole("link", { name: "Équipe 2026.png" }).scrollIntoViewIfNeeded();
  await shot(page, "cf-team");
  await expect.poll(async () => (await db`select title from notifications where organization_id = ${org} and type = 'outbound.file' order by created_at`).map((n) => n.title)).toEqual(["Gallant Roofing sent you files", "Gallant Roofing sent you files"]);

  // The step in a workflow.
  await page.goto("/outbound/workflows");
  await page.getByRole("link", { name: "Collect files from a new client" }).click();
  await expect(page.getByText("Before you turn it on")).toHaveCount(0);
  await page.getByRole("button", { name: /^Ask for: Your logo/ }).click();
  await page.getByLabel(/What you need, one thing a line/).fill("Your logo\nYour opening hours");
  await shot(page, "cf-workflow");
  await page.getByRole("button", { name: "Ask for files", exact: true }).click();
  await expect(page.getByRole("button", { name: "Ask for: Your logo, Your opening hours" })).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();
});
