import "server-only";
import { and, eq } from "drizzle-orm";
import { outboundPeople } from "@/server/db/schema";
import { tokenFor, voiceStatus, type VoiceNumber } from "@/server/integrations/voice/twilio";
import { normalizePhone, toE164 } from "@/lib/phone";
import type { Actor } from "../_core/actor";
import { notFound, precondition } from "../_core/errors";
import { agencyQuery, getProspect } from "./gate";

/** A pass for this person's browser to call from Squall. Good for an hour; each call is checked again when it starts. */
export async function callPass(actor: Actor): Promise<string> {
  await agencyQuery(actor, "leads.edit", async () => null);
  return tokenFor(actor.organizationId, actor.userId!);
}

export type CallRequest = { prospectId: string; personId: string | null; from: string };

/**
 * Who a call goes to and which number it shows. The browser only says which prospect; the number is looked up here,
 * so nobody can use the business's account to call anywhere else.
 */
export async function callTarget(actor: Actor, req: CallRequest, numbers: VoiceNumber[]): Promise<{ to: string; from: string }> {
  const from = numbers.find((n) => n.e164 === req.from) ?? numbers[0];
  if (!from) throw precondition("There is no number to call from.");
  const phone = await agencyQuery(actor, "leads.edit", async (tx) => {
    const p = await getProspect(tx, actor, req.prospectId);
    if (p.dnc) throw precondition("This prospect is marked do not call.");
    if (!req.personId) return p.phone;
    const [person] = await tx.select().from(outboundPeople).where(and(eq(outboundPeople.id, req.personId), eq(outboundPeople.prospectId, p.id), eq(outboundPeople.organizationId, actor.organizationId)));
    if (!person) throw notFound("Person");
    if (person.dnc) throw precondition("This person asked not to be called.");
    return person.phone;
  });
  // Stored without the country code. Anything longer isn't a number in Canada or the US.
  const to = phone && phone.length <= 11 && normalizePhone(phone) ? toE164(phone) : null;
  if (!to) throw precondition("There is no phone number we can call here.");
  return { to, from: from.e164 };
}

/** The numbers for the dialer. Settings say more. */
export const callingNumbers = async (actor: Actor) => (await voiceStatus(actor.organizationId)).numbers;
