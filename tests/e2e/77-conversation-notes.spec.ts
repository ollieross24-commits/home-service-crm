import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("a note in a conversation stays with the team and alerts who it mentions", async ({ page }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Nora Notes", email: "nora@notes.test", password: "noting-pass-1234" }, "Noting Agency");
  const ids: Record<string, string> = {};
  for (const name of ["Rae Okafor", "Abe Chen", "Rosa Diaz"]) {
    const [u] = await db`insert into "user" (name, email, email_verified) values (${name}, ${`${name.split(" ")[0].toLowerCase()}@notes.test`}, true) returning id`;
    await db`insert into memberships (organization_id, user_id, role_id, status) select ${org}, ${u.id}, id, 'active' from roles where organization_id = ${org} and key = 'sales'`;
    ids[name] = u.id;
  }
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, phone) values (${org}, 'Harbour Roofing', 'Hana Lee', '9025550144') returning id`;
  const [c] = await db`insert into conversations (organization_id, contact_phone, contact_name, prospect_id, last_message_at, last_message_preview) values (${org}, '+19025550144', 'Hana Lee', ${p.id}, now(), 'Can you do Thursday?') returning id`;
  await db`insert into messages (organization_id, conversation_id, direction, body, status, created_at) values (${org}, ${c.id}, 'inbound', 'Hi, is the price for the whole site?', 'received', now() - interval '2 hours'), (${org}, ${c.id}, 'outbound', 'Yes, that covers all five pages.', 'delivered', now() - interval '1 hour'), (${org}, ${c.id}, 'inbound', 'Can you do Thursday?', 'received', now() - interval '5 minutes')`;

  await page.goto(`/inbox/${c.id}`);
  await page.getByLabel("Message", { exact: true }).fill("Half a reply");
  await page.getByRole("button", { name: "Note", exact: true }).click();
  const box = page.getByRole("textbox", { name: "Note", exact: true });
  await box.pressSequentially("Thursday is full. @r");
  const list = page.getByRole("listbox", { name: "Teammates" });
  await expect(list.getByRole("option")).toHaveCount(2);
  await shot(page, "notes-typing");
  await box.press("ArrowDown");
  await expect(list.getByRole("option", { name: "Rosa Diaz" })).toHaveAttribute("aria-selected", "true");
  await box.press("ArrowUp");
  await box.press("Enter");
  await expect(box).toHaveValue("Thursday is full. @Rae Okafor ");
  await expect(list).toHaveCount(0);
  await box.pressSequentially("can you take Friday?");
  await page.getByRole("button", { name: "Add note" }).click();
  const talk = page.getByLabel("Messages", { exact: true });
  await expect(talk.getByText("Thursday is full. @Rae Okafor can you take Friday?")).toBeVisible();
  await expect(talk.getByText(/Note from Nora Notes/)).toBeVisible();
  await expect(box).toHaveValue("");
  await expect.poll(async () => (await db`select title, link from notifications where user_id = ${ids["Rae Okafor"]}`)[0]).toMatchObject({ title: "Nora Notes mentioned you in a note about Harbour Roofing", link: `/inbox/${c.id}` });
  await shot(page, "notes-saved");
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Half a reply");
  expect((await db`select count(*)::int as n from messages where conversation_id = ${c.id}`)[0].n).toBe(3);

  // Their page tells the same story, and has a box of its own.
  await page.goto(`/outbound/prospects/${p.id}`);
  await expect(page.getByRole("link", { name: "Note in the inbox" })).toBeVisible();
  const note = page.getByLabel("Write a note");
  await note.pressSequentially("Ask @ab");
  await list.getByRole("option", { name: "Abe Chen" }).click();
  await expect(note).toHaveValue("Ask @Abe Chen ");
  await note.pressSequentially("about the photos @");
  await note.scrollIntoViewIfNeeded();
  await shot(page, "notes-prospect");
  await note.press("Escape");
  await expect(list).toHaveCount(0);
  await page.getByRole("button", { name: "Add note" }).click();
  await expect.poll(async () => (await db`select count(*)::int as n from notifications where user_id = ${ids["Abe Chen"]}`)[0].n).toBe(1);

  await page.goto(`/inbox/${c.id}`);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete this note" }).click();
  await expect(page.getByText(/Note from Nora Notes/)).toHaveCount(0);
});
