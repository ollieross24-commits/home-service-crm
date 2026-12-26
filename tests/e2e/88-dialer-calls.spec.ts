import { createServer, type Server } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

// Twilio's stand-in listens where the server is told to look (TWILIO_API_URL in playwright.config.ts).
const SID = `AC${"a".repeat(32)}`;
let twilio: Server;
let checked: { phone_number: string; friendly_name: string }[] = [];

test.beforeAll(async () => {
  twilio = createServer((req, res) => {
    const path = req.url!.split("?")[0];
    const send = (v: unknown) => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(v));
    if (path.endsWith("/Keys.json")) return send({ sid: "SK1", secret: "key-secret" });
    if (path.endsWith("/Applications.json")) return send({ sid: "AP1" });
    if (path.endsWith("/OutgoingCallerIds.json")) return send(req.method === "POST" ? { validation_code: "482913" } : { outgoing_caller_ids: checked });
    send({ incoming_phone_numbers: [] });
  });
  await new Promise<void>((r) => twilio.listen(3196, r));
});
test.afterAll(() => void twilio.close());

test.use({
  actionTimeout: 15_000,
  permissions: ["microphone"],
  launchOptions: async ({ launchOptions }, provide) => provide({ ...launchOptions, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] }),
});

/** The other end of the line: speaks Twilio's side of the call, with a real audio connection from a second page. */
async function otherEnd(page: Page) {
  const far = await page.context().newPage();
  await far.goto("about:blank");
  const said: { type: string; payload?: Record<string, unknown> }[] = [];
  let send: (type: string, payload: object) => void = () => {};
  await page.routeWebSocket(/twilio\.com\/signal/, (ws) => {
    send = (type, payload) => ws.send(JSON.stringify({ type, version: "1.6", payload }));
    // Twilio sends an empty line every few seconds. Without it the phone takes the line for dead after 15.
    const beat = setInterval(() => ws.send("\n"), 5000);
    ws.onClose(() => clearInterval(beat));
    ws.onMessage(async (raw) => {
      if (!String(raw).startsWith("{")) return;
      const m = JSON.parse(String(raw)) as (typeof said)[number];
      said.push(m);
      if (m.type === "listen") {
        send("connected", { region: "us1", connectionId: "c1" });
        send("ready", {});
      }
      if (m.type === "invite") send("ringing", { callsid: "CA1" });
    });
  });
  return {
    said,
    pickUp: async () => {
      const invite = said.find((m) => m.type === "invite")!;
      const sdp = await far.evaluate(async (offer) => {
        const pc = new RTCPeerConnection();
        (window as unknown as { pc: RTCPeerConnection }).pc = pc;
        const mic = await navigator.mediaDevices?.getUserMedia({ audio: true }).catch(() => null);
        mic?.getTracks().forEach((t) => pc.addTrack(t, mic));
        await pc.setRemoteDescription({ type: "offer", sdp: offer });
        await pc.setLocalDescription(await pc.createAnswer());
        await new Promise<void>((r) => (pc.iceGatheringState === "complete" ? r() : (pc.onicegatheringstatechange = () => pc.iceGatheringState === "complete" && r())));
        return pc.localDescription!.sdp;
      }, invite.payload!.sdp as string);
      send("answer", { callsid: "CA1", sdp });
    },
    hangUp: () => send("hangup", { callsid: "CA1" }),
  };
}

const agency = async (page: Page, email: string) => {
  const org = await signUpAgency(page, { name: "Cal Caller", email, password: "calls-pass-1234" }, "Calls Agency");
  for (const [company, phone] of [["Harbour Roofing", "9025550181"], ["Island Plumbing", "9025550182"]])
    await db`insert into outbound_prospects (organization_id, company, contact_name, phone, region) values (${org}, ${company}, 'Hana Lee', ${phone}, 'PE')`;
  return org;
};
const companyIn = (p: Page) => p.getByRole("heading", { name: /Harbour Roofing|Island Plumbing/ }).innerText();

test("calling with your own phone keeps Squall on top", async ({ page, context }) => {
  test.setTimeout(150_000);
  const org = await agency(page, "mac@calls.test");
  await page.goto("/outbound/dialer");
  await expect(page.getByRole("link", { name: "Import your numbers" })).toBeVisible();
  await expect(page.getByText("Call with", { exact: true })).toHaveCount(0);
  await shot(page, "dialer-own-phone");
  const first = await companyIn(page);

  const opened = context.waitForEvent("page");
  await page.getByRole("link", { name: `Call ${first}` }).click();
  const float = await opened;
  await expect(float.getByRole("heading", { name: first })).toBeVisible();
  // What's typed in one place is in the other.
  await float.getByLabel("Call note").fill("Ask for Hana");
  await expect(page.getByLabel("Call note")).toHaveValue("Ask for Hana");
  if (process.env.SHOTS) await float.screenshot({ path: `${process.env.SHOTS}/dialer-window.png` });
  // The message that matters shows in the window, not only on the page behind it.
  await float.getByRole("button", { name: /Call back|Callback/ }).click();
  await float.getByRole("button", { name: /^Save:/ }).click();
  await expect(float.getByRole("alert")).toHaveText("Pick when to call back.");
  await float.getByRole("button", { name: /No answer/ }).click();
  await expect(float.getByRole("heading", { name: first })).toHaveCount(0);
  const second = await companyIn(float);
  expect(await companyIn(page)).toBe(second);
  await expect(float.getByLabel("Call note")).toHaveValue("");
  expect((await db`select note from outbound_calls where organization_id = ${org}`).map((r) => r.note)).toEqual(["Ask for Hana"]);
  // Calling from the window doesn't close it.
  await float.getByRole("button", { name: `Call ${second}` }).click();
  await page.waitForTimeout(500);
  expect(float.isClosed()).toBe(false);
  await float.getByRole("button", { name: /Left voicemail/ }).click();
  await expect(float.getByText("Nobody left to call")).toBeVisible();

  // Leaving the dialer closes it. Pressed from inside, because the browser's own "Open your phone app?" covers the page.
  await page.getByRole("link", { name: "Add prospects" }).evaluate((a: HTMLElement) => a.click());
  await expect.poll(() => float.isClosed()).toBe(true);
});

test("import a number, then talk inside Squall", async ({ page }) => {
  test.setTimeout(180_000);
  await agency(page, "squall@calls.test");
  await page.goto("/settings/integrations");
  await page.getByRole("button", { name: "Connect Twilio" }).click();
  await page.getByLabel("Account SID").fill(SID);
  await page.getByLabel("Auth Token").fill("b".repeat(32));
  await shot(page, "calls-connect");
  await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
  await page.getByRole("button", { name: "Add your own number" }).click();
  await page.getByLabel("Phone number").last().fill("902-555-0177");
  await page.getByRole("button", { name: "Call it now" }).click();
  await expect(page.getByText("482913")).toBeVisible();
  await page.getByRole("button", { name: "I typed the code" }).click();
  await expect(page.getByText("hasn't confirmed that number yet")).toBeVisible();
  await shot(page, "calls-code");
  checked = [{ phone_number: "+19025550177", friendly_name: "Squall" }];
  await page.getByRole("button", { name: "I typed the code" }).click();
  await expect(page.getByText("Your own number", { exact: true })).toBeVisible();
  await page.locator("#calls").scrollIntoViewIfNeeded();
  await shot(page, "calls-connected");

  const line = await otherEnd(page);
  await page.goto("/outbound/dialer");
  // With a number in, a computer calls from Squall unless they choose otherwise.
  await expect(page.getByRole("button", { name: "Squall", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("They see (902) 555-0177")).toBeVisible();
  const first = await companyIn(page);
  await page.getByRole("link", { name: `Call ${first}` }).click();
  const bar = page.getByRole("region", { name: "Call", exact: true });
  await expect(bar.getByText(/Ringing/)).toBeVisible();
  await line.pickUp();
  await expect(bar.getByText("On the call")).toBeVisible();
  await expect(bar.getByText("0:01")).toBeVisible();
  const params = new URLSearchParams(String((line.said.find((m) => m.type === "invite")!.payload!.twilio as { params: string }).params));
  expect(params.get("callFrom")).toBe("+19025550177");
  expect(params.get("prospectId")).toMatch(/^[0-9a-f-]{36}$/);

  await bar.getByRole("button", { name: "Mute" }).click();
  await expect(bar.getByRole("button", { name: "Unmute" })).toHaveAttribute("aria-pressed", "true");
  await bar.getByRole("button", { name: "Keypad" }).click();
  await bar.getByRole("button", { name: "5", exact: true }).click();
  await shot(page, "dialer-on-a-call");
  await bar.getByRole("button", { name: "Keypad" }).click();
  // Another page doesn't end the call.
  await page.getByRole("link", { name: "Open record" }).click();
  await page.waitForURL(/\/outbound\/prospects\//);
  await expect(bar.getByText("On the call")).toBeVisible();
  line.hangUp();
  await expect(bar.getByText("Call ended")).toBeVisible();
  await expect(bar).toHaveCount(0);

  await page.goto("/outbound/dialer");
  await page.getByRole("button", { name: /^My / }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: /^My / })).toHaveAttribute("aria-pressed", "true");
});

test("a refused microphone says what to do", async ({ page }) => {
  test.setTimeout(120_000);
  const org = await agency(page, "mic@calls.test");
  await page.goto("/settings/integrations");
  checked = [{ phone_number: "+19025550177", friendly_name: "Squall" }];
  await page.getByRole("button", { name: "Connect Twilio" }).click();
  await page.getByLabel("Account SID").fill(SID);
  await page.getByLabel("Auth Token").fill("b".repeat(32));
  await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
  await expect(page.getByText("Your own number", { exact: true })).toBeVisible();
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  await page.goto("/outbound/dialer");
  await page.getByRole("link", { name: /^Call (Harbour|Island)/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Allow it for this site" })).toBeVisible();
  expect(await db`select id from outbound_calls where organization_id = ${org}`).toHaveLength(0);
});
