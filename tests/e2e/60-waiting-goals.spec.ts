import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("the outbound home shows who is waiting for an answer and how the team is doing", async ({ page }) => {
  test.setTimeout(150_000);
  const org = await signUpAgency(page, { name: "Willa Waits", email: "willa@waiting.test", password: "waiting-pass-1234" }, "Waiting Agency");
  const [{ id: me }] = await db`select id from "user" where email = 'willa@waiting.test'`;
  const [{ id: rae }] = await db`insert into "user" (name, email, email_verified) values ('Rae Okafor', 'rae@waiting.test', true) returning id`;
  await db`insert into memberships (organization_id, user_id, role_id, status) select ${org}, ${rae}, id, 'active' from roles where organization_id = ${org} and key = 'sales'`;
  await page.goto("/outbound");
  await expect(page.getByText("No calls yet this week.")).toBeVisible();
  await expect(page.getByText("Waiting for an answer")).toHaveCount(0);

  const add = async (company: string, who: string, hours: number) => {
    const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, phone, email, region, owner_id, consent_basis, consent_note, consent_at, waiting_since) values (${org}, ${company}, ${who}, ${`902${String(Math.floor(2e6 + Math.random() * 7e6))}`}, ${`${who.split(" ")[0].toLowerCase()}@waiting.test`}, 'PE', ${me}, 'express', 'Said yes', now(), now() - make_interval(hours => ${hours})) returning id, phone`;
    return p as unknown as { id: string; phone: string };
  };
  const says = async (p: { id: string; phone: string }, channel: string, who: string, body: string, hours: number) => {
    const [c] = await db`insert into conversations (organization_id, prospect_id, channel, contact_phone, contact_name, last_message_at) values (${org}, ${p.id}, ${channel}, ${channel === "web" ? `web:${p.id}` : `+1${p.phone}`}, ${who}, now()) returning id`;
    await db`insert into messages (organization_id, conversation_id, direction, body, status, provider, created_at) values (${org}, ${c.id}, 'inbound', ${body}, 'received', 'quo', now() - make_interval(hours => ${hours}))`;
    return c.id as string;
  };
  const roof = await add("Harbour Roofing", "Hana Lee", 27);
  await says(roof, "sms", "Hana Lee", "That works for us. Can you send over what's included in the monthly price, and whether we can stop after three months?", 27);
  const hvac = await add("Tidewater Heating and Cooling Specialists of Charlottetown", "Moe Haddad", 3);
  await db`insert into outbound_replies (organization_id, prospect_id, from_name, body, created_at) values (${org}, ${hvac.id}, 'Moe Haddad', 'Can we talk Thursday instead?', now() - interval '3 hours')`;
  const pave = await add("Northside Paving", "Gail Guest", 1);
  const chat = await says(pave, "web", "Gail Guest", "Do you also do Google Ads?", 1);
  for (const [user, outcome, n] of [[me, "voicemail", 6], [me, "callback", 2], [rae, "no_answer", 31], [rae, "not_interested", 5], [rae, "meeting", 2]] as const)
    for (let i = 0; i < n; i++) await db`insert into outbound_calls (organization_id, prospect_id, user_id, outcome) values (${org}, ${i % 2 ? roof.id : pave.id}, ${user}, ${outcome})`;

  await page.reload();
  const card = page.getByRole("listitem");
  await expect(card.filter({ hasText: "Harbour Roofing" }).first()).toContainText("Can you send over what's included");
  await expect(page.getByRole("link", { name: /^Answer / })).toHaveCount(3);
  await expect(page.getByRole("link", { name: /^Answer / }).first()).toHaveAccessibleName("Answer Harbour Roofing");
  await expect(page.getByRole("link", { name: "Answer Northside Paving" })).toHaveAttribute("href", `/inbox/${chat}`);

  await page.getByRole("button", { name: "Set goals" }).click();
  await page.getByLabel("Dials a week, Rae Okafor").fill("50");
  await page.getByLabel("Meetings a week, Rae Okafor").fill("2");
  await page.getByLabel("New revenue a month, Rae Okafor").fill("2,500");
  await page.getByLabel("Dials a week, Willa Waits").fill("lots");
  await shot(page, "goals-dialog");
  await page.getByRole("button", { name: "Save goals" }).click();
  await expect(page.getByText("Use a whole number up to 10,000")).toBeVisible();
  await page.getByLabel("Dials a week, Willa Waits").fill("40");
  await page.getByRole("button", { name: "Save goals" }).click();
  await expect(page.getByText("Goals saved")).toBeVisible();
  const rep = card.filter({ hasText: "Rae Okafor" });
  await expect(rep).toContainText("38of 50");
  await expect(rep.getByLabel("Goal reached")).toHaveCount(1);
  await expect(rep).toContainText("of $2,500");
  await shot(page, "outbound-home");
  await page.setViewportSize({ width: 390, height: 844 });
  await rep.getByText("New revenue").scrollIntoViewIfNeeded();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/team-phone.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  await rep.getByText("New revenue").scrollIntoViewIfNeeded();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/team.png` });

  await page.getByRole("button", { name: "Nothing to answer for Northside Paving" }).click();
  await expect(page.getByRole("link", { name: /^Answer / })).toHaveCount(2);
  await page.getByRole("link", { name: "Answer Harbour Roofing" }).click();
  await expect(page.getByText(/They've been waiting for an answer since/)).toBeVisible();
  await shot(page, "waiting-prospect");
  await page.setViewportSize({ width: 390, height: 844 });
  const box = await page.locator("#messages").boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "Nothing to answer" }).click();
  await expect(page.getByText(/They've been waiting for an answer since/)).toHaveCount(0);

  // A reply that was already answered from their own mailbox doesn't bring them back.
  await page.getByRole("button", { name: "Add their email reply" }).click();
  await page.getByLabel("What they wrote back").fill("Thanks, all clear");
  await page.getByLabel("I already answered them").check();
  await shot(page, "waiting-add-reply");
  await page.getByRole("button", { name: "Add reply" }).click();
  await expect(page.getByText("Reply added")).toBeVisible();
  await page.goto("/outbound");
  await expect(page.getByRole("link", { name: /^Answer / })).toHaveCount(1);
  expect(await db`select count(*)::int as n from outbound_prospects where organization_id = ${org} and waiting_since is not null`).toEqual([{ n: 1 }]);
});
