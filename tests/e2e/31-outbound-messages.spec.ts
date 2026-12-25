import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("write to a prospect, schedule one, send to many and see a tap", async ({ page }) => {
  test.setTimeout(150_000);
  const org = await signUpAgency(page, { name: "Mel Messages", email: "mel@messages.test", password: "message-pass-123" }, "Message Agency");
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, email, phone, region, city, consent_basis, consent_note, consent_at) values (${org}, 'Harbour Roofing', 'Hana Lee', 'hana@harbour.test', '9025550181', 'NS', 'Halifax', 'express', 'Said yes on the call', now()) returning id`;
  await db`insert into outbound_prospects (organization_id, company, contact_name, email, phone) values (${org}, 'No Yes Yet Ltd', 'Noel', 'noel@nyy.test', '9025550182')`;
  await db`insert into outbound_scripts (organization_id, kind, title, body) values (${org}, 'email', 'A quick idea for {{company}}', 'Hi {{first_name}},\n\nI looked at your site and had one idea for getting more roof quotes in {{city}}. Worth ten minutes?\n\n{{my_name}}')`;

  await page.goto(`/outbound/prospects/${p.id}`);
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Start from a message").selectOption({ label: "A quick idea for {{company}}" });
  await expect(page.getByLabel("Subject")).toHaveValue("A quick idea for {{company}}");
  await page.getByLabel("Insert a detail").selectOption({ label: "Their city" });
  await shot(page, "messages-compose");
  await page.getByRole("button", { name: "Send later" }).click();
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await expect(page.getByText(/^Email for /)).toBeVisible();
  // Nothing is connected here, so a text is kept and shown as not sent.
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await page.getByLabel("Message", { exact: true }).fill("Hi {{first_name}}, it's Mel. Did the idea land?");
  await page.getByRole("button", { name: "Send text" }).click();
  await expect(page.getByText(/Quo isn't connected/).first()).toBeVisible();
  await page.reload();
  await shot(page, "messages-prospect");

  await page.goto("/outbound/messages");
  await expect(page.getByText("Nothing sent yet")).toBeVisible();
  await page.getByRole("button", { name: "New link" }).click();
  await page.getByLabel("Name").fill("Price list");
  await page.getByLabel("Where it goes").fill("example.com/prices");
  await page.getByLabel("Tag whoever taps it").fill("warm");
  await page.getByRole("button", { name: "Save link" }).click();
  await expect(page.getByText("example.com/prices")).toBeVisible();

  await page.goto("/outbound/prospects");
  await page.getByLabel("Select this page").click();
  await page.getByLabel("What to change").selectOption({ label: "Send an email or text" });
  await expect(page.getByText("1 will get it, 1 won't")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("January roofers");
  await page.getByLabel("Subject").fill("Our price list");
  await page.getByLabel("Message", { exact: true }).fill("Hi {{first_name}}, here it is: {{link.price_list}}");
  await shot(page, "messages-bulk");
  await page.getByRole("button", { name: "Send to 1" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await db`update outbound_messages set status = 'sent', sent_at = now(), error = null where organization_id = ${org} and source = 'bulk' and status in ('failed', 'scheduled', 'sending')`;
  const [m] = await db`select m.id, l.code from outbound_messages m join outbound_links l on l.organization_id = m.organization_id where m.organization_id = ${org} and m.source = 'bulk' and m.status = 'sent'`;
  const short = Buffer.from((m.id as string).replaceAll("-", ""), "hex").toString("base64url");
  const tap = await page.request.get(`/go/${m.code}?m=${short}`, { maxRedirects: 0, headers: { "user-agent": "Mozilla/5.0" } });
  expect(tap.status()).toBe(302);
  expect(tap.headers().location).toBe("https://example.com/prices");
  await page.goto("/outbound/messages");
  await page.getByRole("link", { name: /January roofers/ }).click();
  await expect(page.getByText("Tapped", { exact: true })).toBeVisible();
  await shot(page, "messages-list");
});
