import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

const SECRET = Buffer.from("a secret only for this test 1234").toString("base64");
type Out = { to: string | string[]; subject: string; tags?: { name: string; value: string }[] };
const out: Out[] = [];
let hooks: { id: string; endpoint: string; events: string[] }[] = [];
let server: Server;

/** The stand-in for Resend says what happened to an email that went out. */
async function says(m: Out, type: string, bounce?: object) {
  const id = `ev_${Math.random().toString(36).slice(2)}`;
  const raw = JSON.stringify({ type, created_at: new Date().toISOString(), data: { email_id: "x", to: [m.to].flat(), tags: Object.fromEntries((m.tags ?? []).map((t) => [t.name, t.value])), ...(bounce ? { bounce } : {}) } });
  const at = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", Buffer.from(SECRET, "base64")).update(`${id}.${at}.${raw}`).digest("base64");
  const r = await fetch(hooks[0].endpoint, { method: "POST", body: raw, headers: { "svix-id": id, "svix-timestamp": String(at), "svix-signature": `v1,${sig}` } });
  return ((await r.json()) as { result?: string }).result;
}
const hard = { type: "Permanent", subType: "General", message: "x" };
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
        hooks.push({ id: `wh_${hooks.length}`, endpoint: body.endpoint, events: body.events });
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
      res.statusCode = 404;
      say({ name: "not_found", message: "Not found", statusCode: 404 });
    });
  }).listen(3199);
});
test.afterAll(async () => {
  await clean();
  server.close();
});

test("an address that doesn't work stops getting emails, and can be tried again", async ({ page }) => {
  test.setTimeout(200_000);
  const org = await signUpAgency(page, { name: "Bo Bounce", email: "bo@bounce.test", password: "bounce-pass-1234" }, "Bounce Agency");
  await db`update organizations set email = 'bo@agency.test' where id = ${org}`;
  await db`insert into integration_connections (organization_id, provider, meta) values (${org}, 'email_domain', ${db.json({ domain: "agency.test", domainId: "d2", local: "hi", status: "verified" })})`;
  const add = async (company: string, contact: string, email: string) => (await db`insert into outbound_prospects (organization_id, company, contact_name, email, region, consent_basis, consent_note, consent_at) values (${org}, ${company}, ${contact}, ${email}, 'PE', 'express', 'Said yes on a call', now()) returning id`)[0].id as string;
  const hana = await add("Harbour Roofing", "Hana Lee", "hana@harbour-roofing.test");
  await add("Tidewater Plumbing", "Tom Reid", "tom@tidewater.test");
  await add("Red Soil Landscaping", "Rae Doyle", "rae@redsoil.test");

  // Connecting Resend switches it on.
  await page.goto("/settings/platform");
  await page.getByLabel("Resend API key").fill("re_made_up");
  await page.getByLabel("Send from").fill("hello@squall.test");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByLabel("Receiving address")).toBeVisible();
  expect(hooks).toMatchObject([{ events: ["email.bounced", "email.complained", "email.suppressed"] }]);
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("button", { name: "Turn on", exact: true })).toBeVisible();
  expect(hooks).toHaveLength(0);
  await page.getByRole("button", { name: "Turn on", exact: true }).click();
  await expect(page.getByRole("button", { name: "Turn off" })).toBeVisible();
  expect(hooks).toHaveLength(1);
  await page.getByText("Emails that come back").first().scrollIntoViewIfNeeded();
  await shot(page, "bounce-settings");

  // The email below also counts as part of a bulk one, to see the results.
  await db`insert into outbound_campaigns (id, organization_id, name, channel, subject, body, send_at) values ('00000000-0000-4000-8000-000000000075', ${org}, 'Spring offer', 'email', 'Spring offer', 'Hi', now())`;
  await page.goto(`/outbound/prospects/${hana}`);
  const email = page.getByRole("button", { name: "Email", exact: true }).or(page.getByRole("radio", { name: "Email" })).or(page.getByRole("tab", { name: "Email" })).first();
  await email.click();
  await page.locator("#msg-subject").fill("Your website");
  await page.locator("#msg-body").fill("Hi {{first_name}}, can we talk about your website?");
  await page.getByRole("button", { name: "Send email" }).click();
  await expect.poll(() => out.at(-1)?.subject).toBe("Your website");
  await expect(page.locator("#msg-subject")).toHaveValue("");
  await db`update outbound_messages set campaign_id = '00000000-0000-4000-8000-000000000075' where prospect_id = ${hana}`;
  expect(await says(out.at(-1)!, "email.bounced", hard)).toBe("bounced");
  await page.reload();
  await email.click();
  await expect(page.getByText("come back", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("It came back. The address doesn't take email.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send email" })).toHaveCount(0);
  await page.getByRole("button", { name: "Try this address again" }).scrollIntoViewIfNeeded();
  await shot(page, "bounce-prospect");
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await expect(page.getByText("Your email to Harbour Roofing came back").first()).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/outbound/messages?open=00000000-0000-4000-8000-000000000075");
  await expect(page.getByText("1 came back")).toBeVisible();
  await shot(page, "bounce-results");
  await page.goto("/outbound/reports");
  await page.getByRole("columnheader", { name: "Came back" }).scrollIntoViewIfNeeded();
  await shot(page, "bounce-report");

  await page.goto(`/outbound/prospects/${hana}`);
  await email.click();
  await page.getByRole("button", { name: "Try this address again" }).click();
  await expect(page.locator("#msg-subject")).toBeVisible();
  await page.locator("#msg-subject").fill("Second try");
  await page.locator("#msg-body").fill("Hi again");
  await page.getByRole("button", { name: "Send email" }).click();
  await expect.poll(() => out.at(-1)?.subject).toBe("Second try");
  expect(await says(out.at(-1)!, "email.complained")).toBe("spam");
  await page.reload();
  await email.click();
  await expect(page.getByText("They marked an email from you as spam").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Try this address again" })).toHaveCount(0);
  await page.getByText("Squall won't email them again").scrollIntoViewIfNeeded();
  await shot(page, "bounce-spam");

  const [c] = await db`insert into customers (organization_id, display_name, type, email) values (${org}, 'Ada Gallant', 'residential', 'ada@gallant.test') returning id`;
  await db`insert into email_problems (organization_id, address, kind, reason, at) values (${org}, 'ada@gallant.test', 'bounced', 'The address doesn''t take email. It may be misspelled or closed.', now())`;
  await page.goto(`/customers/${c.id}`);
  await expect(page.getByRole("button", { name: "Try this address again" })).toBeVisible();
  await shot(page, "bounce-customer");
  await page.getByRole("button", { name: "Try this address again" }).click();
  await expect(page.getByRole("button", { name: "Try this address again" })).toHaveCount(0);
});
