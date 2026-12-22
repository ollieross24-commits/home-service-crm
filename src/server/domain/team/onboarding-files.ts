import "server-only";
import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { systemDb } from "@/server/db/client";
import { onboardingCompletions, onboardingItems, organizations, user } from "@/server/db/schema";
import { sniffType, storage } from "@/server/integrations/storage";
import { assertCan, can, type Actor } from "../_core/actor";
import { invalid, notFound } from "../_core/errors";
import { MAX_UPLOAD_BYTES } from "../files";
import { buildAgreementPdf } from "../plans/agreement-pdf";
import { isFor, saveOnboardingItem } from "./hub";

/** Checks a file really is a readable PDF of a sensible size. */
async function checkPdf(bytes: Uint8Array) {
  if (bytes.byteLength === 0) throw invalid("Choose a PDF to upload.");
  if (bytes.byteLength > MAX_UPLOAD_BYTES) throw invalid("PDFs can be up to 10 MB.");
  if (sniffType(bytes) !== "application/pdf") throw invalid("That file isn't a PDF.");
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    if (doc.getPageCount() > 300) throw invalid("That PDF has too many pages.");
  } catch (e) {
    if (e instanceof Error && e.name === "ValidationError") throw e;
    throw invalid("Couldn't read that PDF. Save it again as a PDF and retry.");
  }
}

async function signedCount(orgId: string, itemId: string) {
  const rows = await systemDb()
    .select({ id: onboardingCompletions.id })
    .from(onboardingCompletions)
    .where(and(eq(onboardingCompletions.organizationId, orgId), eq(onboardingCompletions.itemId, itemId)))
    .limit(1);
  return rows.length;
}

/**
 * Creates or edits an onboarding agreement, optionally with the business's own PDF. A PDF someone has already signed
 * can't be swapped out, because their signed copy is that exact document.
 */
export async function saveOnboardingAgreement(
  actor: Actor,
  f: {
    id?: string;
    title: string;
    body?: string;
    required: boolean;
    file?: { name: string; bytes: Uint8Array } | null;
    removeFile?: boolean;
    assignedUserIds?: string[] | null;
  },
) {
  // Before anything is stored, so a refused upload never touches the file store.
  assertCan(actor, "team.manage");
  let fileKey: string | undefined;
  let fileName: string | undefined;
  let fileHash: string | undefined;
  if (f.file) {
    await checkPdf(f.file.bytes);
    fileKey = `${actor.organizationId}/onboarding/${crypto.randomUUID()}.pdf`;
    fileName = f.file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "agreement.pdf";
    fileHash = createHash("sha256").update(f.file.bytes).digest("hex");
  }
  if (f.id && (f.file || f.removeFile) && (await signedCount(actor.organizationId, f.id)))
    throw invalid("Someone has already signed this PDF, so it can't be replaced. Add a new agreement instead.");
  if (f.file && fileKey) await storage().put(fileKey, f.file.bytes, "application/pdf");
  try {
    const res = await saveOnboardingItem(actor, {
      id: f.id,
      kind: "agreement",
      title: f.title,
      body: f.body,
      required: f.required,
      fileKey,
      fileName,
      fileHash,
      removeFile: f.removeFile,
      assignedUserIds: f.assignedUserIds,
    });
    if (!res.ok) {
      if (fileKey) await storage().remove(fileKey);
      return res;
    }
    if (res.data.replacedFileKey) await storage().remove(res.data.replacedFileKey);
    return res;
  } catch (e) {
    if (fileKey) await storage().remove(fileKey);
    throw e;
  }
}

/** An agreement's PDF as uploaded, for the people who have to sign it and whoever manages the team. */
export async function readOnboardingFile(actor: Actor, itemId: string) {
  const [item] = await systemDb()
    .select({ fileKey: onboardingItems.fileKey, fileName: onboardingItems.fileName, assignedUserIds: onboardingItems.assignedUserIds })
    .from(onboardingItems)
    .where(and(eq(onboardingItems.id, itemId), eq(onboardingItems.organizationId, actor.organizationId), isNull(onboardingItems.archivedAt)));
  if (!item?.fileKey) return null;
  if (!isFor(item, actor.userId) && !can(actor, "team.manage")) return null;
  const bytes = await storage().get(item.fileKey);
  return bytes ? { bytes, name: item.fileName ?? "agreement.pdf" } : null;
}

/** The signed copy: the business's PDF (or the agreement text) plus a signature page with the printed name. */
export async function buildOnboardingSignedPdf(actor: Actor, itemId: string, userId: string) {
  if (actor.userId !== userId && !can(actor, "team.manage")) throw notFound("Signed copy");
  const db = systemDb();
  const [r] = await db
    .select({ item: onboardingItems, c: onboardingCompletions, org: organizations, person: { name: user.name } })
    .from(onboardingCompletions)
    .innerJoin(onboardingItems, eq(onboardingItems.id, onboardingCompletions.itemId))
    .innerJoin(organizations, eq(organizations.id, onboardingCompletions.organizationId))
    .innerJoin(user, eq(user.id, onboardingCompletions.userId))
    .where(
      and(
        eq(onboardingCompletions.itemId, itemId),
        eq(onboardingCompletions.userId, userId),
        eq(onboardingCompletions.organizationId, actor.organizationId),
      ),
    );
  if (!r || r.item.kind !== "agreement") throw notFound("Signed copy");
  const toPng = (d: string | null | undefined) =>
    d?.startsWith("data:image/png;base64,") ? Uint8Array.from(Buffer.from(d.slice(22), "base64")) : null;
  const png = toPng(r.c.signatureImage);
  const body = r.c.signedBody ?? r.item.body ?? "";
  const bytes = await buildAgreementPdf({
    companyName: r.org.name,
    customerName: r.person.name,
    title: r.item.title,
    body: r.item.fileKey ? `The signed document is the PDF "${r.item.fileName ?? r.item.title}", attached on the pages before this one.\n\n${body}` : body,
    signerName: r.c.signedName ?? r.person.name,
    signedAt: r.c.completedAt,
    timezone: r.org.timezone,
    ip: r.c.ip,
    documentHash: r.item.fileHash ?? createHash("sha256").update(body).digest("hex"),
    signaturePng: png,
    typedSignature: !png,
    offline: false,
    signedNote: "Signed electronically during onboarding",
  });
  let out: Uint8Array = bytes;
  if (r.item.fileKey) {
    const original = await storage().get(r.item.fileKey);
    if (original) {
      const merged = await PDFDocument.create();
      for (const src of [await PDFDocument.load(original, { ignoreEncryption: true }), await PDFDocument.load(bytes)])
        for (const page of await merged.copyPages(src, src.getPageIndices())) merged.addPage(page);
      merged.setTitle(r.item.title);
      out = await merged.save();
    }
  }
  return { bytes: out, filename: `${r.item.title} - ${r.person.name}.pdf`.replace(/[^\w.\- ]+/g, "_") };
}
