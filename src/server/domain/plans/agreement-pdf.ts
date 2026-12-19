import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { and, desc, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import {
  agreements,
  customers,
  files,
  organizations,
  outboundEmails,
  servicePlans,
  signatures,
} from "@/server/db/schema";
import { systemActor } from "../_core/actor";
import { uploadFile } from "../files";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";

/** Standard PDF fonts only cover Latin-1; swap the usual typographic characters and drop anything else. */
function latin(s: string) {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/•/g, "-")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "");
}

function wrap(text: string, font: PDFFont, size: number, width: number) {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    if (!para.trim()) {
      out.push("");
      continue;
    }
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

export type AgreementPdfInput = {
  companyName: string;
  customerName: string;
  title: string;
  body: string;
  signerName: string | null;
  signedAt: Date;
  timezone: string;
  ip: string | null;
  documentHash: string;
  signaturePng: Uint8Array | null;
  /** The signer typed their name as their signature instead of drawing one: it is set in a signature face. */
  typedSignature?: boolean;
  offline: boolean;
  /** How it was signed, when that isn't plain "electronically" (for example, in person on the owner's device). */
  signedNote?: string;
  /** A parent or guardian who co-signed for a minor. */
  cosigner?: { label: string; name: string; png: Uint8Array | null; signedAt: Date; typed?: boolean };
};

/** A plain, printable copy of exactly what the customer signed, with the signature and an audit footer. */
export async function buildAgreementPdf(a: AgreementPdfInput) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(latin(a.title));
  pdf.setAuthor(latin(a.companyName));
  pdf.setSubject(`Signed by ${latin(a.signerName ?? a.customerName)}`);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const script = await pdf.embedFont(StandardFonts.TimesRomanItalic);
  const W = 612;
  const H = 792;
  const M = 56;
  let page = pdf.addPage([W, H]);
  let y = H - M;
  const ink = rgb(0.12, 0.13, 0.16);
  const grey = rgb(0.42, 0.44, 0.48);
  const ensure = (h: number) => {
    if (y - h < M) {
      page = pdf.addPage([W, H]);
      y = H - M;
    }
  };
  const write = (
    text: string,
    f: PDFFont,
    size: number,
    color = ink,
    gap = 4,
  ) => {
    for (const line of wrap(latin(text), f, size, W - M * 2)) {
      ensure(size + gap);
      page.drawText(line, { x: M, y: y - size, size, font: f, color });
      y -= size + gap;
    }
  };

  write(a.companyName, bold, 11, grey);
  y -= 6;
  for (const raw of a.body.split("\n")) {
    const h = /^(#{1,3})\s+(.*)$/.exec(raw);
    if (h) {
      y -= 6;
      write(h[2], bold, h[1].length === 1 ? 17 : 13, ink, 6);
    } else {
      write(
        raw.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^[-*]\s+/, "- "),
        font,
        10.5,
      );
    }
  }

  ensure(150);
  y -= 24;
  page.drawLine({
    start: { x: M, y },
    end: { x: W - M, y },
    thickness: 0.6,
    color: grey,
  });
  y -= 18;
  write(
    a.offline
      ? "Signed on paper and recorded by the office"
      : (a.signedNote ?? "Signed electronically"),
    bold,
    11,
  );
  const embed = (bytes: Uint8Array | null) => (bytes ? pdf.embedPng(bytes).catch(() => null) : Promise.resolve(null));
  const sigImg = await embed(a.signaturePng);
  if (sigImg) {
    const img = sigImg;
    const scale = Math.min(220 / img.width, 70 / img.height, 1);
    ensure(img.height * scale + 8);
    page.drawImage(img, {
      x: M,
      y: y - img.height * scale,
      width: img.width * scale,
      height: img.height * scale,
    });
    y -= img.height * scale + 8;
  }
  if (!sigImg && a.typedSignature && a.signerName) {
    ensure(34);
    page.drawText(latin(a.signerName), { x: M, y: y - 22, size: 22, font: script, color: rgb(0.08, 0.1, 0.3) });
    y -= 32;
  }
  const when = a.signedAt.toLocaleString("en-CA", {
    timeZone: a.timezone,
    dateStyle: "long",
    timeStyle: "short",
  });
  write(`${a.signerName ?? a.customerName}, ${when}`, font, 10.5);
  if (a.cosigner) {
    y -= 10;
    write(a.cosigner.label, bold, 11);
    const coImg = await embed(a.cosigner.png);
    if (!coImg && a.cosigner.typed) {
      ensure(34);
      page.drawText(latin(a.cosigner.name), { x: M, y: y - 22, size: 22, font: script, color: rgb(0.08, 0.1, 0.3) });
      y -= 32;
    }
    if (coImg) {
      const img = coImg;
      const scale = Math.min(220 / img.width, 70 / img.height, 1);
      ensure(img.height * scale + 8);
      page.drawImage(img, { x: M, y: y - img.height * scale, width: img.width * scale, height: img.height * scale });
      y -= img.height * scale + 8;
    }
    write(
      `${a.cosigner.name}, ${a.cosigner.signedAt.toLocaleString("en-CA", { timeZone: a.timezone, dateStyle: "long", timeStyle: "short" })}`,
      font,
      10.5,
    );
  }
  y -= 8;
  write(`Document fingerprint (SHA-256): ${a.documentHash}`, font, 8, grey, 3);
  if (a.ip) write(`Signed from IP address ${a.ip}`, font, 8, grey, 3);
  return pdf.save();
}

async function loadSignedPlanPdf(organizationId: string, planId: string) {
  const db = systemDb();
  const [row] = await db
    .select({ plan: servicePlans, org: organizations, customer: customers })
    .from(servicePlans)
    .innerJoin(organizations, eq(organizations.id, servicePlans.organizationId))
    .innerJoin(customers, eq(customers.id, servicePlans.customerId))
    .where(and(eq(servicePlans.id, planId), eq(servicePlans.organizationId, organizationId)));
  if (!row) return null;
  const [agr] = await db
    .select()
    .from(agreements)
    .where(and(eq(agreements.planId, planId), eq(agreements.status, "signed")))
    .orderBy(desc(agreements.signedAt))
    .limit(1);
  if (!agr) return null;
  const filename = `Signed agreement - ${row.plan.name} #${row.plan.number}.pdf`.replace(/[^\w.\- #]+/g, "_");
  const [sig] = agr.signatureId ? await db.select().from(signatures).where(eq(signatures.id, agr.signatureId)) : [];
  const png = sig?.imageData?.startsWith("data:image/png;base64,")
    ? Uint8Array.from(Buffer.from(sig.imageData.slice(22), "base64"))
    : null;
  const bytes = await buildAgreementPdf({
    companyName: row.org.name,
    customerName: row.customer.displayName,
    title: `${row.plan.name} agreement`,
    body: agr.renderedBody,
    signerName: sig?.signerName ?? null,
    signedAt: agr.signedAt ?? sig?.signedAt ?? new Date(),
    timezone: row.org.timezone,
    ip: sig?.ip ?? null,
    documentHash: agr.bodyHash,
    signaturePng: png,
    offline: agr.signedOffline,
    signedNote: sig?.userAgent === "in person" ? "Signed in person on the business's device" : undefined,
  });
  return { bytes, filename, row, offline: agr.signedOffline, agreementId: agr.id };
}

/**
 * After a plan is signed, keep a PDF of the signed agreement in the customer's files. Safe to run twice: it does
 * nothing if the copy is already there.
 */
export async function fileSignedAgreement(organizationId: string, planId: string) {
  const db = systemDb();
  const pdf = await loadSignedPlanPdf(organizationId, planId);
  if (!pdf) return "skipped" as const;
  const { row, filename, bytes } = pdf;
  const [existing] = await db
    .select({ id: files.id })
    .from(files)
    .where(
      and(
        eq(files.organizationId, organizationId),
        eq(files.entityType, "customer"),
        eq(files.entityId, row.customer.id),
        eq(files.filename, filename),
      ),
    );
  if (existing) return "skipped" as const;
  await uploadFile(systemActor(row.org), {
    name: filename,
    bytes,
    kind: "document",
    entityType: "customer",
    entityId: row.customer.id,
    caption: `Signed ${row.plan.name} agreement`,
  });
  return undefined;
}

/** Emails the customer their signed copy as a PDF. Only for agreements they signed themselves; once per agreement. */
export async function emailSignedPlanCopy(organizationId: string, planId: string) {
  const pdf = await loadSignedPlanPdf(organizationId, planId);
  if (!pdf || pdf.offline || !pdf.row.customer.email) return "skipped" as const;
  const db = systemDb();
  const [already] = await db
    .select({ id: outboundEmails.id })
    .from(outboundEmails)
    .where(
      and(
        eq(outboundEmails.entityId, pdf.agreementId),
        eq(outboundEmails.category, "service_plan.agreement_copy"),
        eq(outboundEmails.status, "sent"),
      ),
    );
  if (already) return "skipped" as const;
  await sendEmail({
    organizationId,
    to: pdf.row.customer.email,
    subject: `Your signed ${pdf.row.plan.name} agreement`,
    category: "service_plan.agreement_copy",
    entityType: "agreement",
    entityId: pdf.agreementId,
    html: emailLayout({
      businessName: pdf.row.org.name,
      heading: "Your signed agreement",
      bodyHtml: `<p>Thanks for signing. Your copy of the <strong>${escapeHtml(pdf.row.plan.name)}</strong> agreement is attached as a PDF, with the days we'll visit and the price of each visit. Keep it for your records.</p>`,
    }),
    attachments: [{ filename: pdf.filename, content: Buffer.from(pdf.bytes), contentType: "application/pdf" }],
  });
  return undefined;
}
