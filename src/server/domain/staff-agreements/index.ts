import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { format, parseISO } from "date-fns";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { systemDb, type Tx } from "@/server/db/client";
import {
  agreementTemplates,
  employeeProfiles,
  memberships,
  organizations,
  outboundEmails,
  signatures,
  staffAgreements,
  user,
} from "@/server/db/schema";
import { PDFDocument } from "pdf-lib";
import { generateToken } from "@/server/auth/tokens";
import { sniffType, storage } from "@/server/integrations/storage";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";
import { appUrl } from "@/lib/app-url";
import { COUNTRIES, isCountry, type CountryCode } from "@/lib/regions";
import { defineCommand, query, type CommandContext } from "../_core/command";
import { systemActor, type Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { MAX_UPLOAD_BYTES } from "../files";
import { renderAgreement } from "../plans";
import { buildAgreementPdf } from "../plans/agreement-pdf";
import {
  STAFF_AGREEMENT_KINDS,
  buildStaffAgreement,
  isStaffKind,
  minorClause,
  staffAgreementName,
} from "./library";

type Org = typeof organizations.$inferSelect;

export const staffAgreementUrl = (token: string) => `${appUrl()}/p/staff/${token}`;

/**
 * Adds the ready-made employee agreements for the business's country, once. A flag on the business records that
 * it happened, so a template the owner deletes does not come back.
 */
export async function ensureStaffTemplates(tx: Tx, organizationId: string) {
  const [org] = await tx
    .select({ country: organizations.country, industries: organizations.industries, settings: organizations.settings })
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  if (!org || org.settings.staffAgreementsSeeded) return;
  const country: CountryCode = isCountry(org.country) ? org.country : "CA";
  // The text is written for window and exterior cleaning crews: other trades add their own.
  if (org.industries.includes("exterior_cleaning"))
    await tx.insert(agreementTemplates).values(
      STAFF_AGREEMENT_KINDS.map((k) => ({
        organizationId,
        name: staffAgreementName(k.kind, country),
        body: buildStaffAgreement(k.kind, country),
        kind: k.kind,
      })),
    );
  await tx
    .update(organizations)
    .set({ settings: sql`${organizations.settings} || ${JSON.stringify({ staffAgreementsSeeded: country })}::jsonb` })
    .where(eq(organizations.id, organizationId));
}

const PAY_WORDS: Record<string, string> = {
  weekly: "weekly",
  biweekly: "every two weeks",
  semimonthly: "twice a month",
  monthly: "monthly",
};

export const prepareInput = z.object({
  userId: z.uuid(),
  templateId: z.uuid("Choose an agreement"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the start date"),
  supervisor: z.string().trim().min(2, "Who does this person report to?").max(120),
  employmentType: z.enum(["full_time", "part_time"]).default("full_time"),
  pay: z.enum(["hourly", "salaried"]).default("hourly"),
  hoursPerWeek: z.string().trim().max(20).default("30"),
  wage: z.string().trim().min(2, "Enter the pay, like $18.00 per hour").max(120),
  payFrequency: z.enum(["weekly", "biweekly", "semimonthly", "monthly"]).default("biweekly"),
  payDay: z.string().trim().max(40).default("Friday"),
  payMethod: z.enum(["direct deposit", "cheque"]).default("direct deposit"),
  commissionOneTime: z.string().trim().max(120).default(""),
  commissionPlan: z.string().trim().max(120).default(""),
  bonus: z.string().trim().max(240).default(""),
  territory: z.string().trim().max(160).default("neighbourhoods Company assigns"),
  disputeResolution: z.string().trim().max(200).default(""),
  isMinor: z.boolean().default(false),
  guardianName: z.string().trim().max(120).default(""),
  guardianEmail: z.union([z.email(), z.literal("")]).default(""),
});

function mergeStaff(org: Org, employeeName: string, f: z.output<typeof prepareInput>) {
  const country: CountryCode = isCountry(org.country) ? org.country : "CA";
  const jurisdiction = COUNTRIES[country].regions.find((r) => r[0] === org.province)?.[1] ?? org.province;
  const commission = [
    f.commissionOneTime && `- One-time job: ${f.commissionOneTime}, earned when the job is completed and the customer has paid.`,
    f.commissionPlan && `- Service plan (recurring): ${f.commissionPlan}, earned when the first service is completed and paid.`,
    f.bonus && `- Bonus: ${f.bonus}`,
  ].filter(Boolean);
  return {
    company_legal_name: org.legalName || org.name,
    business_name: org.name,
    employee_name: employeeName,
    start_date: format(parseISO(f.startDate), "MMMM d, yyyy"),
    supervisor: f.supervisor,
    employment_type: `a ${f.employmentType === "full_time" ? "full-time" : "part-time"} ${f.pay === "hourly" ? "hourly" : "salaried"} employee`,
    hours_per_week: f.hoursPerWeek || "30",
    wage_line: f.pay === "hourly" ? `a wage of ${f.wage}` : `a salary of ${f.wage}`,
    pay_schedule: `${PAY_WORDS[f.payFrequency]}, on ${f.payDay || "Friday"}, by ${f.payMethod}.`,
    commission_terms: commission.length ? commission.join("\n") : "- Commission: as Company sets in writing.",
    territory: f.territory || "neighbourhoods Company assigns",
    jurisdiction,
    dispute_resolution: f.disputeResolution || `mediation, then the courts of ${jurisdiction}`,
    company_address:
      [org.addressLine1, org.addressLine2, org.city, org.province, org.postalCode].filter(Boolean).join(", ") || org.name,
    minor_clause: f.isMinor ? minorClause() : "",
  };
}

/** Freezes an employee agreement with the blanks filled in, ready to send or sign in person. */
export const prepareStaffAgreement = defineCommand({
  name: "staff_agreements.prepare",
  permission: "team.manage",
  input: prepareInput,
  run: async ({ tx, actor, emit }, input) => {
    await ensureStaffTemplates(tx, actor.organizationId);
    const [m] = await tx
      .select({ name: user.name, email: user.email })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.userId, input.userId)));
    if (!m) throw notFound("Team member");
    const [t] = await tx
      .select()
      .from(agreementTemplates)
      .where(and(eq(agreementTemplates.id, input.templateId), eq(agreementTemplates.organizationId, actor.organizationId)));
    if (!t || !isStaffKind(t.kind)) throw notFound("Agreement template");
    if (input.isMinor && input.guardianName.length < 2)
      throw precondition("Enter the parent or guardian's name for a minor.");
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, actor.organizationId));
    const body = renderAgreement(t.body, mergeStaff(org, m.name, input));
    const left = /\{\{\s*[a-z_]+\s*\}\}|\[[A-Z][A-Z /$-]{2,}\]/.exec(body);
    if (left)
      throw precondition(
        `This agreement still has a blank (${left[0]}). Edit the template so every blank is a merge field, then try again.`,
      );
    // a newer agreement of the same kind replaces one still waiting for a signature
    await tx
      .update(staffAgreements)
      .set({ status: "void" })
      .where(
        and(
          eq(staffAgreements.organizationId, actor.organizationId),
          eq(staffAgreements.userId, input.userId),
          eq(staffAgreements.templateId, t.id),
          eq(staffAgreements.status, "pending"),
        ),
      );
    const [a] = await tx
      .insert(staffAgreements)
      .values({
        organizationId: actor.organizationId,
        userId: input.userId,
        templateId: t.id,
        templateVersion: t.version,
        title: t.name.replace(/\s*\((USA|Canada)\)$/, ""),
        renderedBody: body,
        bodyHash: createHash("sha256").update(body).digest("hex"),
        publicToken: generateToken(24),
        fields: input as unknown as Record<string, string>,
        isMinor: input.isMinor,
        guardianName: input.isMinor ? input.guardianName : null,
        guardianEmail: input.isMinor && input.guardianEmail ? input.guardianEmail : null,
        createdBy: actor.userId,
      })
      .returning({ id: staffAgreements.id, token: staffAgreements.publicToken });
    await emit({
      type: "staff_agreement.prepared",
      entityType: "staff_agreement",
      entityId: a.id,
      payload: { userId: input.userId },
    });
    return { id: a.id, url: staffAgreementUrl(a.token) };
  },
});

export const voidStaffAgreement = defineCommand({
  name: "staff_agreements.void",
  permission: "team.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const res = await tx
      .update(staffAgreements)
      .set({ status: "void" })
      .where(
        and(
          eq(staffAgreements.id, input.id),
          eq(staffAgreements.organizationId, actor.organizationId),
          eq(staffAgreements.status, "pending"),
        ),
      )
      .returning({ id: staffAgreements.id });
    if (!res.length) throw precondition("Only an agreement waiting for a signature can be withdrawn.");
  },
});

/** Emails the employee a link to read and sign. Only runs when the owner asks. */
export async function emailStaffAgreement(actor: Actor, id: string) {
  const row = await getStaffAgreement(actor, id);
  if (!row || row.agreement.status !== "pending") return { ok: false as const, message: "Nothing to send." };
  if (!row.employee.email) return { ok: false as const, message: "This person has no email. Share the link or sign in person." };
  const url = staffAgreementUrl(row.agreement.publicToken);
  const mail = await sendEmail({
    organizationId: actor.organizationId,
    to: row.employee.email,
    subject: `${row.agreement.title} from ${actor.organizationName}`,
    category: "team.agreement",
    entityType: "staff_agreement",
    entityId: id,
    html: emailLayout({
      businessName: actor.organizationName,
      heading: "Review and sign your agreement",
      bodyHtml: `<p>Hi ${escapeHtml(row.employee.name.split(" ")[0])},</p><p>${escapeHtml(actor.organizationName)} has sent you the <strong>${escapeHtml(row.agreement.title)}</strong> to read and sign online.${row.agreement.isMinor ? " Because you're under the age of majority, a parent or guardian signs it too." : ""} You'll get a PDF copy once it's signed.</p>`,
      action: { label: "Review & sign", url },
    }),
  });
  if (mail.status !== "sent")
    return {
      ok: false as const,
      message:
        mail.status === "not_sent"
          ? "Email isn't connected, so nothing was sent. Copy the link and send it yourself."
          : `The email failed: ${mail.error}`,
    };
  await systemDb().update(staffAgreements).set({ sentAt: new Date() }).where(eq(staffAgreements.id, id));
  return { ok: true as const, message: "Agreement emailed" };
}

export async function getStaffAgreement(actor: Actor, id: string) {
  return query(actor, null, async (tx) => {
    const [r] = await tx
      .select({ agreement: staffAgreements, employee: { name: user.name, email: user.email } })
      .from(staffAgreements)
      .innerJoin(user, eq(user.id, staffAgreements.userId))
      .where(and(eq(staffAgreements.id, id), eq(staffAgreements.organizationId, actor.organizationId)));
    return r ?? null;
  });
}

/** An employee's agreements, newest first. The person themself and managers can read them. */
export async function listStaffAgreements(actor: Actor, userId: string) {
  return query(actor, null, (tx) =>
    tx
      .select({
        id: staffAgreements.id,
        title: staffAgreements.title,
        status: staffAgreements.status,
        isMinor: staffAgreements.isMinor,
        signedVia: staffAgreements.signedVia,
        signedAt: staffAgreements.signedAt,
        sentAt: staffAgreements.sentAt,
        createdAt: staffAgreements.createdAt,
        publicToken: staffAgreements.publicToken,
      })
      .from(staffAgreements)
      .where(and(eq(staffAgreements.organizationId, actor.organizationId), eq(staffAgreements.userId, userId)))
      .orderBy(desc(staffAgreements.createdAt)),
  );
}

/** What the prepare form starts with: the person's usual details, and whether they look like a minor. */
export async function staffAgreementDefaults(actor: Actor, userId: string) {
  return query(actor, null, async (tx) => {
    const [p] = await tx
      .select({ birthDate: employeeProfiles.birthDate, hireDate: employeeProfiles.hireDate })
      .from(employeeProfiles)
      .where(and(eq(employeeProfiles.organizationId, actor.organizationId), eq(employeeProfiles.userId, userId)));
    const age = p?.birthDate ? (Date.now() - parseISO(p.birthDate).getTime()) / (365.25 * 86400_000) : null;
    return { startDate: p?.hireDate ?? null, likelyMinor: age !== null && age < 18 };
  });
}

export async function getPublicStaffAgreement(token: string) {
  const db = systemDb();
  const [r] = await db
    .select({ agreement: staffAgreements, org: organizations, employee: { name: user.name, email: user.email } })
    .from(staffAgreements)
    .innerJoin(organizations, eq(organizations.id, staffAgreements.organizationId))
    .innerJoin(user, eq(user.id, staffAgreements.userId))
    .where(eq(staffAgreements.publicToken, token));
  return r ?? null;
}

const png = z
  .string()
  .max(200_000)
  .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, "Draw your signature");

/**
 * Staff sign by typing their full name, which is kept as their signature along with when, where from and the document's
 * fingerprint. A drawn signature is still accepted. `ids` signs several of the person's waiting agreements in one go.
 */
export const signStaffInput = z.object({
  token: z.string().min(10),
  signerName: z.string().trim().min(2, "Type your full name").max(120),
  signatureImage: png.optional(),
  guardianName: z.string().trim().max(120).optional(),
  guardianSignature: png.optional(),
  ids: z.array(z.uuid()).max(30).optional(),
  agree: z.literal(true, { error: "Please agree to the terms" }),
});

type Via = "link" | "in_person";

async function completeSigning(
  ctx: CommandContext,
  agreementId: string,
  input: z.output<typeof signStaffInput>,
  via: Via,
  meta: { ip: string | null; userAgent: string | null },
) {
  const { tx, actor, emit } = ctx;
  const [lock] = await tx.execute<{ id: string }>(
    sql`select id from staff_agreements where id = ${agreementId} and organization_id = ${actor.organizationId} for update`,
  );
  if (!lock) throw notFound("Agreement");
  const [a] = await tx.select().from(staffAgreements).where(eq(staffAgreements.id, agreementId));
  if (a.status === "signed") return { alreadySigned: true };
  if (a.status !== "pending") throw precondition("This agreement can no longer be signed. Please contact your employer.");
  if (a.isMinor && (input.guardianName ?? "").trim().length < 2)
    throw precondition("A parent or guardian must sign too: type their full name.");
  const [emp] = await tx.select({ email: user.email }).from(user).where(eq(user.id, a.userId));
  const base = { organizationId: a.organizationId, entityType: "staff_agreement", entityId: a.id, documentHash: a.bodyHash, ip: meta.ip, userAgent: via === "in_person" ? "in person" : meta.userAgent };
  const [s] = await tx
    .insert(signatures)
    .values({ ...base, signerName: input.signerName, signerEmail: emp?.email ?? null, imageData: input.signatureImage ?? null })
    .returning({ id: signatures.id });
  let gid: string | null = null;
  if (a.isMinor) {
    const [g] = await tx
      .insert(signatures)
      .values({ ...base, signerName: input.guardianName!.trim(), signerEmail: a.guardianEmail, imageData: input.guardianSignature ?? null })
      .returning({ id: signatures.id });
    gid = g.id;
  }
  await tx
    .update(staffAgreements)
    .set({ status: "signed", signatureId: s.id, guardianSignatureId: gid, signedVia: via, signedAt: new Date(), guardianName: a.isMinor ? input.guardianName!.trim() : a.guardianName })
    .where(eq(staffAgreements.id, a.id));
  await emit({
    type: "staff_agreement.signed",
    entityType: "staff_agreement",
    entityId: a.id,
    payload: { userId: a.userId, via },
  });
  return { alreadySigned: false };
}

/** The employee (and a parent or guardian, for a minor) signs from the emailed link. */
export async function signStaffAgreement(
  raw: z.input<typeof signStaffInput>,
  meta: { ip: string | null; userAgent: string | null },
) {
  const input = signStaffInput.parse(raw);
  const pub = await getPublicStaffAgreement(input.token);
  if (!pub) throw notFound("Agreement");
  // Everything still waiting for this same person is signed together, so one person can sign several agreements in one go.
  const waiting = await pendingFor(pub.agreement.organizationId, pub.agreement.userId);
  const want = input.ids ? waiting.filter((w) => input.ids!.includes(w.id)) : waiting;
  if (pub.agreement.status === "void") throw precondition("This agreement can no longer be signed. Please contact your employer.");
  const order = want;
  if (!order.length) return { alreadySigned: true, signed: 0 };
  const cmd = defineCommand({
    name: "staff_agreements.signPublic",
    permission: null,
    input: z.object({}),
    run: async (ctx) => {
      let signed = 0;
      for (const w of order) if (!(await completeSigning(ctx, w.id, input, "link", meta)).alreadySigned) signed++;
      return { alreadySigned: signed === 0, signed };
    },
  });
  return cmd.orThrow(systemActor(pub.org), {});
}

/** The employee signs on the owner's phone or tablet, in person. */
export const signStaffInPerson = defineCommand({
  name: "staff_agreements.signInPerson",
  permission: "team.manage",
  input: signStaffInput.omit({ token: true }).extend({ id: z.uuid() }),
  run: async (ctx, input) => {
    const [a] = await ctx.tx
      .select({ token: staffAgreements.publicToken, userId: staffAgreements.userId })
      .from(staffAgreements)
      .where(and(eq(staffAgreements.id, input.id), eq(staffAgreements.organizationId, ctx.actor.organizationId)));
    if (!a) throw notFound("Agreement");
    const extra = (input.ids ?? []).filter((x) => x !== input.id);
    const ok = extra.length
      ? await ctx.tx
          .select({ id: staffAgreements.id })
          .from(staffAgreements)
          .where(and(eq(staffAgreements.organizationId, ctx.actor.organizationId), eq(staffAgreements.userId, a.userId), eq(staffAgreements.status, "pending"), inArray(staffAgreements.id, extra)))
      : [];
    let signed = 0;
    for (const id of [input.id, ...ok.map((x) => x.id)]) {
      const r = await completeSigning(ctx, id, { ...input, token: a.token }, "in_person", { ip: null, userAgent: null });
      if (!r.alreadySigned) signed++;
    }
    return { alreadySigned: signed === 0, signed };
  },
});

/** The signed agreement as a PDF, with every signature on it. */
export async function buildStaffAgreementPdf(agreementId: string) {
  const db = systemDb();
  const [r] = await db
    .select({ a: staffAgreements, org: organizations, employee: { name: user.name } })
    .from(staffAgreements)
    .innerJoin(organizations, eq(organizations.id, staffAgreements.organizationId))
    .innerJoin(user, eq(user.id, staffAgreements.userId))
    .where(eq(staffAgreements.id, agreementId));
  if (!r || r.a.status !== "signed") return null;
  const sigs = async (id: string | null) => {
    if (!id) return null;
    const [s] = await db.select().from(signatures).where(eq(signatures.id, id));
    return s ?? null;
  };
  const [s, g] = await Promise.all([sigs(r.a.signatureId), sigs(r.a.guardianSignatureId)]);
  const toPng = (d: string | null | undefined) =>
    d?.startsWith("data:image/png;base64,") ? Uint8Array.from(Buffer.from(d.slice(22), "base64")) : null;
  const bytes = await buildAgreementPdf({
    companyName: r.org.name,
    customerName: r.employee.name,
    title: r.a.title,
    body: r.a.renderedBody,
    signerName: s?.signerName ?? r.employee.name,
    signedAt: r.a.signedAt ?? s?.signedAt ?? new Date(),
    timezone: r.org.timezone,
    ip: s?.ip ?? null,
    documentHash: r.a.bodyHash,
    signaturePng: toPng(s?.imageData),
    typedSignature: !toPng(s?.imageData),
    offline: false,
    signedNote: r.a.signedVia === "in_person" ? "Signed in person on the employer's device" : "Signed electronically",
    cosigner: g
      ? { label: "Parent or guardian co-signer", name: g.signerName, png: toPng(g.imageData), signedAt: g.signedAt, typed: !toPng(g.imageData) }
      : undefined,
  });
  let out: Uint8Array = bytes;
  if (r.a.source === "upload" && r.a.fileKey) {
    // The business's own PDF comes first, untouched, then the signature page.
    const original = await storage().get(r.a.fileKey);
    if (original) {
      const merged = await PDFDocument.create();
      for (const src of [await PDFDocument.load(original, { ignoreEncryption: true }), await PDFDocument.load(bytes)]) {
        for (const page of await merged.copyPages(src, src.getPageIndices())) merged.addPage(page);
      }
      merged.setTitle(r.a.title);
      out = await merged.save();
    }
  }
  const filename = `${r.a.title} - ${r.employee.name}.pdf`.replace(/[^\w.\- ]+/g, "_");
  return { bytes: out, filename, organizationId: r.a.organizationId, userId: r.a.userId };
}

/** After signing: email the signer (and the guardian, if they gave an email) their PDF copy. Safe to retry. */
export async function emailSignedStaffCopy(agreementId: string) {
  const pdf = await buildStaffAgreementPdf(agreementId);
  if (!pdf) return "skipped" as const;
  const db = systemDb();
  const [r] = await db
    .select({ a: staffAgreements, org: organizations, employee: { name: user.name, email: user.email } })
    .from(staffAgreements)
    .innerJoin(organizations, eq(organizations.id, staffAgreements.organizationId))
    .innerJoin(user, eq(user.id, staffAgreements.userId))
    .where(eq(staffAgreements.id, agreementId));
  const to = [r.employee.email, r.a.guardianEmail].filter((x): x is string => Boolean(x));
  for (const addr of [...new Set(to)]) {
    const [already] = await db
      .select({ id: outboundEmails.id })
      .from(outboundEmails)
      .where(
        and(
          eq(outboundEmails.entityId, r.a.id),
          eq(outboundEmails.category, "team.agreement_copy"),
          eq(outboundEmails.toAddress, addr),
          eq(outboundEmails.status, "sent"),
        ),
      );
    if (already) continue;
    await sendEmail({
      organizationId: r.org.id,
      to: addr,
      subject: `Your signed copy: ${r.a.title}`,
      category: "team.agreement_copy",
      entityType: "staff_agreement",
      entityId: r.a.id,
      html: emailLayout({
        businessName: r.org.name,
        heading: "Your signed agreement",
        bodyHtml: `<p>Thanks for signing. Your copy of the <strong>${escapeHtml(r.a.title)}</strong> is attached as a PDF. Keep it for your records.</p>`,
      }),
      attachments: [{ filename: pdf.filename, content: Buffer.from(pdf.bytes), contentType: "application/pdf" }],
    });
  }
  return undefined;
}

// ---------- Other documents waiting, and the business's own PDFs ----------

/** Agreements still waiting for a signature from this person, oldest first. */
async function pendingFor(organizationId: string, userId: string) {
  return systemDb()
    .select({ id: staffAgreements.id, title: staffAgreements.title })
    .from(staffAgreements)
    .where(and(eq(staffAgreements.organizationId, organizationId), eq(staffAgreements.userId, userId), eq(staffAgreements.status, "pending")))
    .orderBy(staffAgreements.createdAt);
}

/** What the signer's page shows: this agreement and every other one waiting for the same person. */
export async function getPublicStaffPacket(token: string) {
  const d = await getPublicStaffAgreement(token);
  if (!d) return null;
  const rows = await systemDb()
    .select({ id: staffAgreements.id, title: staffAgreements.title, body: staffAgreements.renderedBody, source: staffAgreements.source, isMinor: staffAgreements.isMinor, guardianName: staffAgreements.guardianName, publicToken: staffAgreements.publicToken })
    .from(staffAgreements)
    .where(and(eq(staffAgreements.organizationId, d.agreement.organizationId), eq(staffAgreements.userId, d.agreement.userId), eq(staffAgreements.status, "pending")))
    .orderBy(staffAgreements.createdAt);
  return { ...d, waiting: rows };
}

/** Everything waiting for the person an agreement belongs to, for signing in person. */
export async function waitingForPerson(actor: Actor, userId: string) {
  return query(actor, null, (tx) =>
    tx
      .select({ id: staffAgreements.id, title: staffAgreements.title, body: staffAgreements.renderedBody, source: staffAgreements.source, isMinor: staffAgreements.isMinor, guardianName: staffAgreements.guardianName })
      .from(staffAgreements)
      .where(and(eq(staffAgreements.organizationId, actor.organizationId), eq(staffAgreements.userId, userId), eq(staffAgreements.status, "pending")))
      .orderBy(staffAgreements.createdAt),
  );
}

const recordUpload = defineCommand({
  name: "staff_agreements.upload",
  permission: "team.manage",
  input: z.object({
    userId: z.uuid(),
    title: z.string().trim().min(2, "Give the document a name").max(120),
    fileKey: z.string().min(5).max(300),
    fileName: z.string().max(200),
    hash: z.string().length(64),
    isMinor: z.boolean().default(false),
    guardianName: z.string().trim().max(120).default(""),
    guardianEmail: z.union([z.email(), z.literal("")]).default(""),
  }),
  run: async ({ tx, actor, emit }, input) => {
    const [m] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.userId, input.userId)));
    if (!m) throw notFound("Team member");
    if (input.isMinor && input.guardianName.length < 2) throw precondition("Enter the parent or guardian's name for a minor.");
    const body = `${input.title}\n\nThis is the business's own document, uploaded as a PDF (${input.fileName}). The signature page is added to the end of that PDF.`;
    const [a] = await tx
      .insert(staffAgreements)
      .values({
        organizationId: actor.organizationId,
        userId: input.userId,
        title: input.title,
        renderedBody: body,
        bodyHash: input.hash,
        publicToken: generateToken(24),
        source: "upload",
        fileKey: input.fileKey,
        fileName: input.fileName,
        isMinor: input.isMinor,
        guardianName: input.isMinor ? input.guardianName : null,
        guardianEmail: input.isMinor && input.guardianEmail ? input.guardianEmail : null,
        createdBy: actor.userId,
      })
      .returning({ id: staffAgreements.id, token: staffAgreements.publicToken });
    await emit({ type: "staff_agreement.prepared", entityType: "staff_agreement", entityId: a.id, payload: { userId: input.userId, upload: true } });
    return { id: a.id, url: staffAgreementUrl(a.token) };
  },
});

/** Prepares the business's own PDF (a contract, an onboarding form) for the employee to sign. The PDF is kept as uploaded. */
export async function uploadStaffAgreement(
  actor: Actor,
  f: { userId: string; title: string; fileName: string; bytes: Uint8Array; isMinor?: boolean; guardianName?: string; guardianEmail?: string },
) {
  if (f.bytes.byteLength === 0) throw invalid("Choose a PDF to upload.");
  if (f.bytes.byteLength > MAX_UPLOAD_BYTES) throw invalid("PDFs can be up to 10 MB.");
  if (sniffType(f.bytes) !== "application/pdf") throw invalid("That file isn't a PDF.");
  try {
    const doc = await PDFDocument.load(f.bytes, { ignoreEncryption: true });
    if (doc.getPageCount() > 300) throw invalid("That PDF has too many pages.");
  } catch (e) {
    if (e instanceof Error && e.name === "ValidationError") throw e;
    throw invalid("Couldn't read that PDF. Save it again as a PDF and retry.");
  }
  const key = `${actor.organizationId}/staff-agreements/${crypto.randomUUID()}.pdf`;
  await storage().put(key, f.bytes, "application/pdf");
  const hash = createHash("sha256").update(f.bytes).digest("hex");
  const res = await recordUpload(actor, {
    userId: f.userId,
    title: f.title,
    fileKey: key,
    fileName: f.fileName.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "document.pdf",
    hash,
    isMinor: f.isMinor ?? false,
    guardianName: f.guardianName ?? "",
    guardianEmail: f.guardianEmail ?? "",
  });
  if (!res.ok) await storage().remove(key);
  return res;
}

/** The uploaded PDF for an agreement, as it was uploaded (before signing). */
export async function readStaffAgreementFile(agreementId: string) {
  const [a] = await systemDb()
    .select({ fileKey: staffAgreements.fileKey, fileName: staffAgreements.fileName, status: staffAgreements.status })
    .from(staffAgreements)
    .where(eq(staffAgreements.id, agreementId));
  if (!a?.fileKey || a.status === "void") return null;
  const bytes = await storage().get(a.fileKey);
  return bytes ? { bytes, name: a.fileName ?? "document.pdf" } : null;
}
