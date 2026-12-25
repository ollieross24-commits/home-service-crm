import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { config } from "dotenv";
import { OWNER, db, signIn, signOut } from "./support";


test.describe.configure({ mode: "serial" });
const PW = "brand-new-password-1";
const TECH = { email: "keegan@rosswashes.test", password: "keegan-password-1" };
const env = config({ path: ".env.e2e", processEnv: {} }).parsed!;
const SECRET = env.QUO_WEBHOOK_SECRET ?? "ZTJlLW9ubHktcXVvLXNlY3JldA==";
const BIZ = "+19025550100";

function signed(body: object) {
  const raw = JSON.stringify(body);
  const ts = Date.now();
  const sig = createHmac("sha256", Buffer.from(SECRET, "base64")).update(`${ts}.${raw}`).digest("base64");
  return { raw, header: `hmac;1;${ts};${sig}` };
}

test("texting a customer is recorded honestly; replies arrive by signed webhook; STOP opts out", async ({ page, request }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/integrations");
  await expect(page.getByText("Texting (Quo)")).toBeVisible();
  await page.getByLabel("Quo phone number").fill("902-555-0100");
  await page.getByLabel("Label").fill("Main line");
  await page.getByRole("button", { name: "Add number" }).click();
  await expect(page.getByText("(902) 555-0100")).toBeVisible();

  const [cust] = await db`select id, phone from customers where display_name = 'Jane Smith'`;
  await page.goto(`/customers/${cust.id}`);
  await page.getByRole("link", { name: /^Text/ }).click();
  await page.waitForURL(/\/inbox\/new/);
  await page.getByLabel("Message").fill("Hi Jane, we're booked for Tuesday.");
  await page.getByRole("button", { name: "Send text" }).click();
  await page.waitForURL(/\/inbox\/[0-9a-f-]{36}/);
  // Quo isn't connected in this environment: the text is kept but clearly marked as not sent
  await expect(page.getByLabel("Messages").getByText("Hi Jane, we're booked for Tuesday.")).toBeVisible();
  await expect(page.getByLabel("Messages").getByText("Not sent")).toBeVisible();
  await expect(page.getByText(/Quo isn't connected/).first()).toBeVisible();
  const convUrl = page.url().split("?")[0];

  // bad signature is rejected
  const bad = await request.post("/api/webhooks/quo", { data: "{}", headers: { "content-type": "application/json", "openphone-signature": "hmac;1;1;nope" } });
  expect(bad.status()).toBe(400);

  const from = `+1${String(cust.phone).replace(/\D/g, "").slice(-10)}`;
  const send = async (id: string, text: string) => {
    const s = signed({ id: `EV${id}`, object: "event", type: "message.received", data: { object: { id: `AC${id}`, object: "message", from, to: [BIZ], direction: "incoming", text, createdAt: new Date().toISOString() } } });
    const r = await request.post("/api/webhooks/quo", { data: s.raw, headers: { "content-type": "application/json", "openphone-signature": s.header } });
    expect(r.ok()).toBe(true);
    return (await r.json()).result as string;
  };
  expect(await send("e2e1", "Great, see you then!")).toBe("received");
  expect(await send("e2e1", "Great, see you then!")).toBe("duplicate");

  await page.goto("/inbox?filter=unread");
  await expect(page.getByRole("link", { name: /Jane Smith/ })).toBeVisible();
  await page.getByRole("link", { name: /Jane Smith/ }).click();
  await expect(page.getByLabel("Messages").getByText("Great, see you then!")).toBeVisible();
  await page.goto("/inbox?filter=unread");
  await expect(page.getByText("No conversations")).toBeVisible(); // reading clears unread

  // saved reply
  await page.goto("/inbox/new?templates=1");
  await page.getByRole("textbox", { name: /^Name/ }).fill("On our way");
  await page.getByRole("textbox", { name: /^Text/ }).fill("We're on our way and will arrive in about 20 minutes.");
  await page.getByRole("button", { name: "Add saved reply" }).click();
  await expect(page.getByText("We're on our way and will arrive")).toBeVisible();
  await page.goto(convUrl);
  await page.getByLabel("Insert saved reply").selectOption({ label: "On our way" });
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue(/on our way/);

  expect(await send("e2e2", "STOP")).toBe("opted_out");
  await page.reload();
  await expect(page.getByText("They asked not to be texted. You can text them again once they text START.")).toBeVisible();
  await expect(page.getByLabel("Message", { exact: true })).toHaveCount(0);
  const [c] = await db`select sms_opt_in from customers where id = ${cust.id}`;
  expect(c.sms_opt_in).toBe(false);

  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  await page.goto("/inbox?filter=closed");
  await expect(page.getByRole("link", { name: /Jane Smith/ })).toBeVisible();
});

test("team chat: channel message with @mention notifies; direct messages", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/inbox/team");
  await expect(page.getByRole("heading", { name: "#general" })).toBeVisible();
  await page.getByLabel("Chat message", { exact: true }).fill("Rain tomorrow, @Keegan start at 10");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByLabel("Chat messages").getByText("Rain tomorrow, @Keegan start at 10")).toBeVisible();
  await signOut(page);

  await page.goto("/login");
  await page.getByLabel("Email").fill(TECH.email);
  await page.getByLabel("Password").fill(TECH.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/field/);
  await page.getByRole("button", { name: /Notifications/ }).click();
  await expect(page.getByText(/mentioned you in #general/)).toBeVisible();
  await page.goto("/inbox/team");
  await expect(page.getByLabel("Chat messages").getByText("Rain tomorrow, @Keegan start at 10")).toBeVisible();
  await page.getByRole("button", { name: `Message ${OWNER.name}` }).click();
  await page.waitForURL(/c=/);
  await page.getByLabel("Chat message", { exact: true }).fill("Got it 👍");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByLabel("Chat messages").getByText("Got it 👍")).toBeVisible();

  // notification settings
  await page.goto("/account");
  await expect(page.getByText("I'm assigned to a job")).toBeVisible();
  await expect(page.getByText("New lead")).toHaveCount(0); // technicians can't see leads, so it isn't offered
  await page.getByRole("switch", { name: "Direct messages and @mentions in team chat: in app" }).click();
  await page.getByRole("button", { name: "Save notification settings" }).click();
  await expect(page.getByText("Notification settings saved")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Direct messages and @mentions in team chat: in app" })).toHaveAttribute("aria-checked", "false");
});
