import { createServer, type Server } from "node:http";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { POST } from "@/app/api/webhooks/twilio/[org]/route";
import { systemDb } from "@/server/db/client";
import { integrationConnections, memberships, outboundPeople } from "@/server/db/schema";
import { addProspect, savePerson, setProspectDnc } from "@/server/domain/outbound";
import { callPass } from "@/server/domain/outbound/calling";
import { checkOwnNumber, connectVoice, disconnectVoice, refreshVoiceNumbers, verifyTwilioSignature, voiceStatus } from "@/server/integrations/voice/twilio";
import { createAgency } from "../support/agency";

const SID = `AC${"a".repeat(32)}`;
const TOKEN = "b".repeat(32);
const asked: string[] = [];
let checked: { phone_number: string; friendly_name: string }[] = [];
let server: Server;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const path = req.url!.replace(`/2010-04-01/Accounts/${SID}`, "").split("?")[0];
      asked.push(`${req.method} ${path} ${decodeURIComponent(body)}`.trim());
      const send = (code: number, v: unknown) => res.writeHead(code, { "Content-Type": "application/json" }).end(code === 204 ? undefined : JSON.stringify(v));
      if (req.headers.authorization !== `Basic ${Buffer.from(`${SID}:${TOKEN}`).toString("base64")}`) return send(401, { message: "Authenticate" });
      if (req.method === "DELETE") return send(204, null);
      if (path === "/Keys.json") return send(201, { sid: "SK1", secret: "key-secret" });
      if (path === "/Applications.json") return send(201, { sid: "AP1" });
      if (path === "/OutgoingCallerIds.json" && req.method === "POST") return send(200, { validation_code: "482913" });
      if (path === "/OutgoingCallerIds.json") return send(200, { outgoing_caller_ids: checked });
      send(200, { incoming_phone_numbers: [{ phone_number: "+19025550100", friendly_name: "(902) 555-0100", capabilities: { voice: true } }, { phone_number: "+447700900123" }, { phone_number: "+19025550101", capabilities: { voice: false } }] });
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  process.env.TWILIO_API_URL = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  delete process.env.TWILIO_API_URL;
  server.close();
});
beforeEach(() => {
  asked.length = 0;
  checked = [];
});

async function setup() {
  const a = await createAgency(`Calls ${Math.random()}`);
  const url = `https://squall.test/api/webhooks/twilio/${a.organizationId}`;
  await connectVoice(a.organizationId, a.owner.id, { accountSid: SID, authToken: TOKEN }, url);
  const { id } = await addProspect.orThrow(a.actor, { company: "Harbour & Sons", phone: "902-555-0181" } as never);
  const ring = async (params: Record<string, string>, o: { token?: string; org?: string } = {}) => {
    const p: Record<string, string> = { AccountSid: SID, From: `client:${a.owner.id.replaceAll("-", "")}`, prospectId: id, personId: "", callFrom: "+19025550100", ...params };
    const sig = createHmac("sha1", o.token ?? TOKEN).update(Object.keys(p).sort().reduce((s, k) => s + k + p[k], url)).digest("base64");
    const org = o.org ?? a.organizationId;
    const res = await POST(new Request(url, { method: "POST", body: new URLSearchParams(p), headers: { "x-twilio-signature": sig } }), { params: Promise.resolve({ org }) });
    return { status: res.status, body: await res.text() };
  };
  return { ...a, prospectId: id, ring };
}

describe("calls inside Squall", () => {
  it("checks a signature the way Twilio's own library does", () => {
    // The example from Twilio's security guide.
    const p = { CallSid: "CA1234567890ABCDE", Caller: "+14158675309", Digits: "1234", From: "+14158675309", To: "+18005551212" };
    const url = "https://mycompany.com/myapp.php?foo=1&bar=2";
    expect(verifyTwilioSignature(url, p, "RSOYDt4T1cUTdK1PDd93/VVr8B8=", "12345")).toBe(true);
    expect(verifyTwilioSignature(url, { ...p, To: "+18005551213" }, "RSOYDt4T1cUTdK1PDd93/VVr8B8=", "12345")).toBe(false);
    expect(verifyTwilioSignature(url, p, null, "12345")).toBe(false);
  });

  it("brings in the numbers and keeps the keys out of sight", async () => {
    const s = await setup();
    expect(await voiceStatus(s.organizationId)).toEqual({ connected: true, numbers: [{ e164: "+19025550100", name: null, own: false }] });
    const [row] = await systemDb().select().from(integrationConnections).where(eq(integrationConnections.organizationId, s.organizationId));
    expect(JSON.stringify(row)).not.toMatch(new RegExp(`${TOKEN}|key-secret`));

    expect(await checkOwnNumber(s.organizationId, "(902) 555-0177")).toEqual({ e164: "+19025550177", code: "482913" });
    await expect(checkOwnNumber(s.organizationId, "12")).rejects.toThrow(/10-digit/);
    // It counts only once Twilio says so.
    expect(await refreshVoiceNumbers(s.organizationId, null)).toHaveLength(1);
    checked = [{ phone_number: "+19025550177", friendly_name: "Squall" }];
    expect(await refreshVoiceNumbers(s.organizationId, null)).toContainEqual({ e164: "+19025550177", name: null, own: true });

    asked.length = 0;
    await disconnectVoice(s.organizationId);
    expect(asked).toEqual(["DELETE /Applications/AP1.json", "DELETE /Keys/SK1.json"]);
    expect(await voiceStatus(s.organizationId)).toEqual({ connected: false, numbers: [] });
    await expect(callPass(s.actor)).rejects.toThrow(/Connect Twilio/);
  });

  it("says what's wrong with a key, and saves nothing", async () => {
    const a = await createAgency("Wrong key");
    await expect(connectVoice(a.organizationId, null, { accountSid: "nope", authToken: TOKEN }, "https://x.test")).rejects.toThrow(/starts with AC/);
    await expect(connectVoice(a.organizationId, null, { accountSid: SID, authToken: "c".repeat(32) }, "https://x.test")).rejects.toThrow(/didn't accept/);
    expect((await voiceStatus(a.organizationId)).connected).toBe(false);
  });

  it("hands out a pass that only starts calls", async () => {
    const s = await setup();
    const [head, body, sig] = (await callPass(s.actor)).split(".");
    const read = (x: string) => JSON.parse(Buffer.from(x, "base64url").toString());
    expect(read(head)).toEqual({ alg: "HS256", typ: "JWT", cty: "twilio-fpa;v=1" });
    const p = read(body);
    expect(p).toMatchObject({ iss: "SK1", sub: SID, grants: { identity: s.owner.id.replaceAll("-", ""), voice: { outgoing: { application_sid: "AP1" } } } });
    expect(p.grants.voice.incoming).toBeUndefined();
    expect(p.exp - p.iat).toBe(3600);
    expect(sig).toBe(createHmac("sha256", "key-secret").update(`${head}.${body}`).digest("base64url"));
    await expect(callPass({ ...s.actor, permissions: ["leads.view"] } as never)).rejects.toThrow(/permission/);
  });

  it("rings the prospect's own number, whatever the browser says", async () => {
    const s = await setup();
    const r = await s.ring({ To: "+19005551234" });
    expect(r.body).toContain(`callerId="+19025550100"><Number>+19025550181</Number>`);
    // A number that isn't theirs is never shown.
    expect((await s.ring({ callFrom: "+19025559999" })).body).toContain(`callerId="+19025550100"`);
    const moe = await savePerson.orThrow(s.actor, { prospectId: s.prospectId, name: "Moe", phone: "902-555-0182" } as never);
    expect((await s.ring({ personId: moe.id })).body).toContain("<Number>+19025550182</Number>");
    await systemDb().update(outboundPeople).set({ dnc: true }).where(eq(outboundPeople.id, moe.id));
    expect((await s.ring({ personId: moe.id })).body).toMatch(/asked not to be called.*<Hangup/);
  });

  it("refuses everybody and everything else", async () => {
    const s = await setup();
    const other = await setup();
    expect((await s.ring({}, { token: "c".repeat(32) })).status).toBe(403);
    expect((await s.ring({ AccountSid: `AC${"d".repeat(32)}` })).status).toBe(403);
    expect((await s.ring({}, { org: "11111111-1111-4111-8111-111111111111" })).status).toBe(404);
    const none = async (p: Record<string, string>) => expect((await s.ring(p)).body).not.toContain("<Dial");
    await none({ From: "+19025550999" });
    await none({ prospectId: other.prospectId });
    await none({ From: `client:${other.owner.id.replaceAll("-", "")}` });
    await setProspectDnc.orThrow(s.actor, { id: s.prospectId, dnc: true });
    await none({});
    await setProspectDnc.orThrow(s.actor, { id: s.prospectId, dnc: false });
    expect((await s.ring({})).body).toContain("<Dial");
    // Somebody who left still has a pass in their browser for up to an hour.
    await systemDb().update(memberships).set({ status: "deactivated" }).where(and(eq(memberships.userId, s.owner.id), eq(memberships.organizationId, s.organizationId)));
    await none({});
  });
});
