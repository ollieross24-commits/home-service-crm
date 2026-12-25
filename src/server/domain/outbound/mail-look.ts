import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { eq, sql } from "drizzle-orm";
import { organizations, user } from "@/server/db/schema";
import { systemDb, type Tx } from "@/server/db/client";
import { sendEmail } from "@/server/integrations/email";
import { rateLimit } from "@/server/security/rate-limit";
import { appUrl } from "@/lib/app-url";
import { EMAIL_LOOKS, type EmailLook } from "@/lib/outbound-email";
import { fillMessage, plainWords } from "@/lib/outbound-messages";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { forbidden, precondition } from "../_core/errors";
import { fieldsIn } from "./contacts";
import { agencyQuery, assertAgency, type Prospect } from "./gate";
import { emailCopies } from "./pictures";
import { checkWords, emailFace, emailHtml, lookOf, orgOf, varsFor } from "./messages";

/** How emails to prospects look: the choice itself, a preview while writing, and a test to yourself. */

const look = z.enum(Object.keys(EMAIL_LOOKS) as [EmailLook, ...EmailLook[]]);

export const setEmailLook = defineCommand({
  name: "outbound.setEmailLook",
  permission: "leads.edit",
  input: z.object({ look }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    await tx.update(organizations).set({ branding: sql`${organizations.branding} || ${JSON.stringify({ emailLook: v.look })}::jsonb` }).where(eq(organizations.id, actor.organizationId));
  },
});

export const emailLook = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const org = await orgOf(tx, actor.organizationId);
    return { look: lookOf(org, true), hasLogo: !!emailFace(org).logoUrl };
  });

const sampleInput = z.object({
  subject: z.string().trim().max(200).default(""),
  body: z.string().trim().max(10_000),
  /** Bulk and workflow emails follow the business's look. One a person writes doesn't. */
  auto: z.boolean(),
  /** To try a look before choosing it. */
  look: look.optional(),
});

/** The email as a made-up prospect would get it. Nobody's record is read or changed. */
async function sample(tx: Tx, actor: Actor, v: z.output<typeof sampleInput>) {
  const org = await orgOf(tx, actor.organizationId);
  const someone = { id: randomUUID(), organizationId: org.id, contactName: "Dana Smith", company: "Northside Heating", city: "Halifax", niche: "HVAC", email: null, phone: null, website: null, custom: {}, portalKey: 1, portalOff: false, unchecked: [] } as unknown as Prospect;
  const words = `${v.subject}\n${v.body}`;
  const known = await varsFor(tx, org, someone, actor.userId, "preview", words);
  const fields = await fieldsIn(tx, org.id);
  const vars = { ...known, website_report: `${appUrl()}/p/report/their-own-report`, payment_link: `${appUrl()}/p/pay/their-own-request`, proposal_link: `${appUrl()}/p/proposal/their-own-proposal`, portal_link: `${appUrl()}/client/their-own-page`, ...Object.fromEntries(fields.map((f) => [`custom.${f.key}`, `(${f.label})`])) };
  const body = fillMessage(v.body, vars);
  const subject = fillMessage(v.subject, vars);
  const pictures = await emailCopies(tx, org.id, v.body);
  const html = (href: (url: string) => string) => emailHtml(org, { look: v.look ?? lookOf(org, v.auto), body: body.text, pictures, href, ask: true, stop: null });
  return { subject: subject.text.replace(/\s+/g, " ").trim(), text: plainWords(body.text), html, missing: [...new Set([...subject.missing, ...body.missing])] };
}

export type EmailPreview = { subject: string; html: string; missing: string[] };
/** Links go nowhere in a preview, so reading it can't open anything. */
export const previewEmail = (actor: Actor, raw: z.input<typeof sampleInput>): Promise<EmailPreview> =>
  agencyQuery(actor, "leads.edit", async (tx) => {
    const { subject, html, missing } = await sample(tx, actor, sampleInput.parse(raw));
    return { subject, html: html(() => "#"), missing };
  });

/** The same email to the person writing it, from the business's own address, so it also shows whether sending works. */
export async function sendTestEmail(actor: Actor, raw: z.input<typeof sampleInput>) {
  if (!actor.userId) throw forbidden();
  const v = sampleInput.parse(raw);
  const mail = await agencyQuery(actor, "leads.edit", async (tx) => {
    await checkWords(tx, actor.organizationId, { channel: "email", subject: v.subject, body: v.body });
    return sample(tx, actor, v);
  });
  const [me] = await systemDb().select({ email: user.email }).from(user).where(eq(user.id, actor.userId));
  if (!me) throw forbidden();
  if (!(await rateLimit(`test-mail:${actor.organizationId}:${actor.userId}`, 10, 3600))) throw precondition("You've sent yourself 10 tests this hour. Try again later.");
  const r = await sendEmail({ organizationId: actor.organizationId, to: me.email, subject: `Test: ${mail.subject}`, category: "outbound", html: mail.html((u) => u), text: mail.text });
  if (r.status !== "sent") throw precondition(`The test didn't go out. ${r.error ?? "Check that email is connected in Settings."}`);
  return { to: me.email };
}
