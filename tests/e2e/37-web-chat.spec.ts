import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { devices, expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("switch the chat on, a visitor writes from the business's own website, and both sides talk", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const org = await signUpAgency(page, { name: "Wes Chat", email: "wes@chat.test", password: "chat-pass-1234" }, "Harbour Gutters");
  await db`update organizations set industries = '{exterior_cleaning}' where id = ${org}`;
  await page.goto("/settings/web-chat");
  await page.getByLabel("Title").fill("Ask Harbour Gutters");
  await page.getByLabel("Show the chat on my website").click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await shot(page, "chat-settings");
  const code = await page.getByRole("textbox", { name: "Code for your website" }).inputValue();
  expect(code).toContain("/chat.js");

  // The business's website, which has styles of its own that must not reach the chat.
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width"><style>button,iframe{display:none!important;background:red}body{font-family:Georgia;margin:40px;line-height:1.6}</style></head><body><h1>Harbour Gutters</h1><p>Gutters, downspouts and guards in Charlottetown.</p>${code}</body></html>`;
  // A real little web server: browsers don't let a made-up public address load anything from this machine.
  const server = createServer((_, res) => res.writeHead(200, { "content-type": "text/html" }).end(html)).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const SITE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const visit = async (opts: object) => {
    const ctx = await browser.newContext(opts);
    const p = await ctx.newPage();
    await p.goto(`${SITE}/gutters?ref=private`);
    return p;
  };
  const guest = await visit({});
  await guest.getByRole("button", { name: "Ask Harbour Gutters" }).click();
  const chat = guest.frameLocator("iframe");
  await expect(chat.getByRole("heading", { name: "Ask Harbour Gutters" })).toBeVisible();
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByText("Enter your name")).toBeVisible();
  await chat.getByLabel("Your name").fill("Gail Guest");
  await chat.getByLabel("Phone or email").fill("902 555 0147");
  await expect(chat.getByText("Enter your name")).toHaveCount(0);
  await chat.getByLabel(/Text me the answer/).click();
  await chat.getByRole("textbox", { name: "Message" }).fill("Can you clear a two-storey house this week?");
  await guest.screenshot({ path: `${process.env.SHOTS ?? "/tmp"}/chat-start.png` });
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByText(/answer will show up here/)).toBeVisible();

  await page.goto("/inbox");
  await page.getByRole("link", { name: /Gail Guest/ }).click();
  await expect(page.getByText("They have the chat open")).toBeVisible();
  await expect(page.getByText(/Writing from 127\.0\.0\.1:\d+\/gutters\. /)).toBeVisible();
  await page.getByLabel("Message", { exact: true }).fill("We can. Would Thursday morning suit?");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(chat.getByText("Would Thursday morning suit?")).toBeVisible();
  await chat.getByLabel("Your message").fill("Thursday is good");
  await chat.getByLabel("Your message").press("Enter");
  await expect(chat.getByText("Thursday is good")).toBeVisible();
  await guest.screenshot({ path: `${process.env.SHOTS ?? "/tmp"}/chat-talk.png` });

  // Closed, the bubble shows there's something new. On the next page the chat is still theirs.
  await guest.getByRole("button", { name: "Close chat" }).last().click();
  await page.getByLabel("Message", { exact: true }).fill("Booked for 9.");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(guest.getByRole("button", { name: /new message/ })).toBeVisible({ timeout: 30_000 });
  await guest.screenshot({ path: `${process.env.SHOTS ?? "/tmp"}/chat-badge.png` });
  await guest.goto(`${SITE}/contact`);
  await guest.getByRole("button", { name: /Ask Harbour Gutters/ }).click();
  await expect(chat.getByText("Booked for 9.")).toBeVisible();

  await db`update conversations set visitor_seen_at = now() - interval '10 minutes' where organization_id = ${org}`;
  await guest.close();
  await page.reload();
  await expect(page.getByText(/They've closed the chat/)).toBeVisible();
  await expect(page.getByLabel(/Also text it to/)).toBeChecked();
  await shot(page, "chat-inbox");

  const phone = await visit({ ...devices["Pixel 7"], defaultBrowserType: undefined, deviceScaleFactor: 1 });
  await phone.getByRole("button", { name: "Ask Harbour Gutters" }).click();
  await expect(phone.frameLocator("iframe").getByLabel("Your name")).toBeVisible();
  await phone.screenshot({ path: `${process.env.SHOTS ?? "/tmp"}/chat-phone.png` });
  await phone.frameLocator("iframe").getByRole("button", { name: "Close chat" }).click();
  await expect(phone.locator("iframe")).toBeHidden();
  await phone.close();
  server.close();
});
