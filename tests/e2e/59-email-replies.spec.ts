import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

const SECRET = Buffer.from("a secret only for this test 1234").toString("base64");
type Out = { to: string | string[]; subject: string; reply_to?: string | string[]; headers?: Record<string, string> };
const out: Out[] = [];
const box = new Map<string, Record<string, unknown>>();
let hooks: { id: string; endpoint: string }[] = [];
let server: Server;

/** An email reaches the stand-in for Resend, which tells Squall the way Resend does. */
async function arrives(to: string, v: Record<string, unknown> = {}) {
  const id = `in_${Math.random().toString(36).slice(2)}`;
  box.set(id, { id, object: "email", to: [to], from: "x@x.test", subject: "Squall reply test", text: "Hi", html: null, headers: {}, message_id: `<${id}@replies.test>`, attachments: [], ...v });
  const raw = JSON.stringify({ type: "email.received", created_at: new Date().toISOString(), data: { email_id: id, to: [to], cc: [], received_for: [to] } });
  const at = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", Buffer.from(SECRET, "base64")).update(`${id}.${at}.${raw}`).digest("base64");
  const r = await fetch(hooks[0].endpoint, { method: "POST", body: raw, headers: { "svix-id": id, "svix-timestamp": String(at), "svix-signature": `v1,${sig}` } });
  return ((await r.json()) as { result?: string }).result;
}

const clean = () => db`delete from platform_settings where key in ('email', 'email_replies', 'email_hook')`;

test.beforeAll(async () => {
  await clean();
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0];
      const say = (b: unknown) => (res.setHeader("content-type", "application/json"), res.end(JSON.stringify(b)));
      const body = raw ? JSON.parse(raw) : {};
      if (path === "/domains") return say({ object: "list", data: [{ id: "d1", name: "squall.test", status: "verified" }] });
      if (path === "/webhooks" && req.method === "POST") {
        hooks.push({ id: `wh_${hooks.length}`, endpoint: body.endpoint });
        return say({ object: "webhook", id: hooks.at(-1)!.id, signing_secret: `whsec_${SECRET}` });
      }
      if (path === "/webhooks") return say({ object: "list", data: hooks });
      if (path.startsWith("/webhooks/")) {
        hooks = hooks.filter((h) => !path.endsWith(h.id));
        return say({ deleted: true });
      }
      if (path === "/emails") {
        out.push(body);
        return say({ id: `out_${out.length}` });
      }
      const got = box.get(path.replace("/emails/receiving/", ""));
      if (!got) res.statusCode = 404;
      say(got ?? { name: "not_found", message: "Email not found", statusCode: 404 });
    });
  }).listen(3199);
});
test.afterAll(async () => {
  await clean();
  server.close();
});

test("an answer to an email lands on the prospect's page by itself", async ({ page }) => {
  test.setTimeout(180_000);
  const org = await signUpAgency(page, { name: "Remy Replies", email: "remy@replies.test", password: "replies-pass-1234" }, "Replies Agency");
  await db`update organizations set email = 'remy@agency.test' where id = ${org}`;
  await db`insert into integration_connections (organization_id, provider, meta) values (${org}, 'email_domain', ${db.json({ domain: "agency.test", domainId: "d2", local: "hi", status: "verified" })})`;
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, title, email, region, consent_basis, consent_note, consent_at) values (${org}, 'Harbour Roofing', 'Hana Lee', 'Owner', 'hana@replies.test', 'PE', 'express', 'Said yes on a call', now()) returning id`;

  await page.goto("/settings/platform");
  await expect(page.getByText("Connect Resend above first.").first()).toBeVisible();
  await page.getByLabel("Resend API key").fill("re_made_up");
  await page.getByLabel("Send from").fill("hello@squall.test");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByLabel("Receiving address")).toBeVisible();
  await page.getByLabel("Receiving address").scrollIntoViewIfNeeded();
  await shot(page, "replies-off");
  await page.getByLabel("Receiving address").fill("not an address");
  await page.getByRole("button", { name: "Turn on replies" }).click();
  await expect(page.getByText("Paste the receiving address from Resend.").first()).toBeVisible();
  await page.getByLabel("Receiving address").fill("anything@abc123.resend.app");
  await page.getByRole("button", { name: "Turn on replies" }).click();
  await expect(page.getByText("Waiting for the test")).toBeVisible();
  await page.getByText("Waiting for the test").scrollIntoViewIfNeeded();
  await shot(page, "replies-waiting");
  const check = String(out.at(-1)!.to);
  expect(check).toMatch(/^check-/);
  expect(await arrives(check)).toBe("test");
  // The page looks by itself.
  await expect(page.getByText("as a second reply address, after your own")).toBeVisible({ timeout: 20_000 });
  await shot(page, "replies-on");

  await page.goto(`/outbound/prospects/${p.id}`);
  await page.getByRole("button", { name: "Email", exact: true }).or(page.getByRole("radio", { name: "Email" })).or(page.getByRole("tab", { name: "Email" })).first().click();
  await page.locator("#msg-subject").fill("Your website");
  await page.locator("#msg-body").fill("Hi {{first_name}}, can we talk about your website?");
  await page.getByRole("button", { name: "Send email" }).click();
  await expect.poll(() => out.at(-1)!.subject).toBe("Your website");
  const replyTo = [out.at(-1)!.reply_to].flat() as string[];
  expect(replyTo).toEqual(["remy@agency.test", expect.stringMatching(/^reply-[a-z0-9]{16}@abc123\.resend\.app$/)]);

  expect(await arrives(replyTo[1], { from: "Hana Lee <hana@replies.test>", subject: "Re: Your website", text: "Sure, call me Tuesday after 2.\n\nHana\n\nOn Thu, Dec 24, 2026 at 9:14 AM Remy <hi@agency.test> wrote:\n> Hi Hana, can we talk about your website?", attachments: [{ id: "a1", filename: "old-site.pdf", content_type: "application/pdf", content_disposition: "attachment", size: 10 }] })).toBe("received");
  expect(await arrives(replyTo[1], { from: "hana@replies.test", subject: "Automatic reply: Your website", text: "I'm away until Monday." })).toBe("automatic");
  await page.reload();
  await expect(page.getByText("Sure, call me Tuesday after 2.").first()).toBeVisible();
  await expect(page.getByText("wrote:")).toHaveCount(0);
  await expect(page.getByText("automatic reply", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Answer", exact: true }).scrollIntoViewIfNeeded();
  await shot(page, "replies-thread");
  await page.getByRole("button", { name: "Answer", exact: true }).click();
  await expect(page.locator("#msg-subject")).toHaveValue("Re: Your website");
  await expect(page.locator("#msg-body")).toBeFocused();
  await page.locator("#msg-body").fill("Tuesday it is.");
  await page.getByRole("button", { name: "Send email" }).click();
  await expect.poll(() => out.at(-1)!.subject).toBe("Re: Your website");
  expect(out.at(-1)!.headers).toMatchObject({ "In-Reply-To": expect.stringMatching(/^<in_.*@replies\.test>$/) });

  await page.getByRole("button", { name: "Add their email reply" }).click();
  await expect(page.getByText("show up by themselves")).toBeVisible();
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await expect(page.getByText("Hana Lee at Harbour Roofing answered your email").first()).toBeVisible();

  await page.keyboard.press("Escape");
  await page.goto("/outbound/reports");
  await expect(page.getByRole("columnheader", { name: "Answered" })).toBeVisible();
  await page.getByRole("columnheader", { name: "Answered" }).scrollIntoViewIfNeeded();
  await shot(page, "replies-report");

  await page.goto("/settings/platform");
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByLabel("Receiving address")).toBeVisible();
  // It still hears about emails that come back.
  expect(hooks).toHaveLength(1);
});
