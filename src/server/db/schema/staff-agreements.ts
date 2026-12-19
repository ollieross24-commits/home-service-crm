import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";
import { agreementTemplates } from "./plans";
import { signatures } from "./ops";

/**
 * An agreement between the business and one of its employees (technician, sales rep, non-compete).
 * The text is frozen when it is prepared. A minor's agreement also needs an adult co-signer's signature.
 */
export const staffAgreements = pgTable(
  "staff_agreements",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** The employee the agreement is for. */
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    templateId: uuid("template_id").references(() => agreementTemplates.id, { onDelete: "set null" }),
    templateVersion: integer("template_version"),
    title: text("title").notNull(),
    /** The exact text signed. Never regenerated after creation. */
    renderedBody: text("rendered_body").notNull(),
    bodyHash: text("body_hash").notNull(),
    /** pending | signed | void */
    status: text("status").notNull().default("pending"),
    publicToken: text("public_token").notNull(),
    /** What was typed into the blanks (start date, wage, supervisor...). */
    fields: jsonb("fields").$type<Record<string, string>>().notNull().default({}),
    isMinor: boolean("is_minor").notNull().default(false),
    guardianName: text("guardian_name"),
    guardianEmail: text("guardian_email"),
    signatureId: uuid("signature_id").references(() => signatures.id),
    guardianSignatureId: uuid("guardian_signature_id").references(() => signatures.id),
    /** template (text made from a template) | upload (the business's own PDF) */
    source: text("source").notNull().default("template"),
    /** Where an uploaded PDF is kept, and what it was called. */
    fileKey: text("file_key"),
    fileName: text("file_name"),
    /** link | in_person */
    signedVia: text("signed_via"),
    sentAt: tstz("sent_at"),
    signedAt: tstz("signed_at"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("staff_agreements_token_uq").on(t.publicToken),
    index("staff_agreements_user_idx").on(t.organizationId, t.userId),
  ],
);
