import { loadActor } from "@/server/auth/context";
import { callTarget } from "@/server/domain/outbound/calling";
import { DomainError } from "@/server/domain/_core/errors";
import { nameToId, verifyTwilioSignature, voiceConnection } from "@/server/integrations/voice/twilio";

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const twiml = (inner: string) => new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`, { headers: { "Content-Type": "text/xml" } });
const refuse = (why: string) => twiml(`<Say>${xml(why)}</Say><Hangup/>`);
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Two hours, so a call somebody forgot about doesn't run up a bill. */
const LONGEST = 7200;

/** Twilio asks this when somebody starts a call in Squall: who should it ring? */
export async function POST(req: Request, { params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  if (!ID.test(org)) return new Response("Not found", { status: 404 });
  const c = await voiceConnection(org).catch(() => null);
  if (!c?.secret) return new Response("Not found", { status: 404 });
  const p = Object.fromEntries(new URLSearchParams(await req.text()));
  if (!verifyTwilioSignature(c.meta.voiceUrl, p, req.headers.get("x-twilio-signature"), c.secret.authToken) || p.AccountSid !== c.meta.accountSid) return new Response("Invalid signature", { status: 403 });
  // Only calls started in a browser. A bought number that rings Squall by mistake has nobody here to answer.
  const userId = nameToId(p.From ?? "");
  if (!userId || !ID.test(p.prospectId ?? "")) return refuse("Sorry, this number doesn't take calls.");
  try {
    // Who they are and what they may do is read again now: the pass in their browser may be an hour old.
    const actor = await loadActor(userId, org);
    if (!actor || actor.organizationId !== org) return refuse("You no longer have access to this business.");
    const t = await callTarget(actor, { prospectId: p.prospectId, personId: ID.test(p.personId ?? "") ? p.personId : null, from: p.callFrom ?? "" }, c.meta.numbers);
    return twiml(`<Dial answerOnBridge="true" timeLimit="${LONGEST}" callerId="${xml(t.from)}"><Number>${xml(t.to)}</Number></Dial>`);
  } catch (e) {
    if (e instanceof DomainError) return refuse(e.message);
    console.error("twilio call failed", e);
    return refuse("Something went wrong in Squall. Try the call again.");
  }
}
