// Proposals the outbound agency sends to a prospect to sign, and the ones it starts from.
import { date, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { ProposalBody } from "@/lib/proposals";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { organizations } from "./core";
import { invoices } from "./money";
import { signatures } from "./ops";
import { outboundDeals, outboundProspects } from "./outbound";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/** What was agreed, kept as it was at that moment. */
export type SignedTerms = { chosen: string[]; company: string; contactName: string | null; email: string | null; onceCents: number; monthlyCents: number; /** What was due right away. */ dueCents?: number };

export const outboundProposals = pgTable(
  "outbound_proposals",
  {
    id: id(),
    organizationId: org(),
    number: integer("number").notNull(),
    /** A signed proposal stays when the prospect is deleted. */
    prospectId: uuid("prospect_id").references(() => outboundProspects.id, { onDelete: "set null" }),
    dealId: uuid("deal_id").references(() => outboundDeals.id, { onDelete: "set null" }),
    company: text("company").notNull(),
    title: text("title").notNull(),
    body: jsonb("body").$type<ProposalBody>().notNull(),
    validUntil: date("valid_until"),
    /** draft | sent | signed | declined | withdrawn */
    status: text("status").notNull().default("draft"),
    sentAt: tstz("sent_at"),
    firstOpenedAt: tstz("first_opened_at"),
    lastOpenedAt: tstz("last_opened_at"),
    opens: integer("opens").notNull().default(0),
    closedAt: tstz("closed_at"),
    declineReason: text("decline_reason"),
    signed: jsonb("signed").$type<SignedTerms>(),
    signatureId: uuid("signature_id").references(() => signatures.id, { onDelete: "set null" }),
    invoiceId: uuid("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    ownerId: uuid("owner_id").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_proposals_number_uq").on(t.organizationId, t.number), index("outbound_proposals_org_idx").on(t.organizationId, t.status, t.createdAt), index("outbound_proposals_prospect_idx").on(t.prospectId)],
);

export const outboundProposalTemplates = pgTable(
  "outbound_proposal_templates",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    title: text("title").notNull(),
    body: jsonb("body").$type<ProposalBody>().notNull(),
    ...timestamps(),
  },
  (t) => [index("outbound_proposal_templates_org_idx").on(t.organizationId)],
);
