import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { customers } from "./crm";
import { jobs } from "./ops";
import { user } from "./auth";

/** One ask for a rating: a private link, the stars they picked, and what they said when it was a low one. */
export const reviewRequests = pgTable(
  "review_requests",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    /** The secret part of /rate/<token>. Short, because it goes in a text. */
    token: text("token").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    /** automation | manual | link (the shared link or QR code) */
    source: text("source").notNull(),
    /** What someone from the shared link typed as their name. */
    name: text("name"),
    channel: text("channel"),
    sentAt: tstz("sent_at"),
    openedAt: tstz("opened_at"),
    rating: integer("rating"),
    comment: text("comment"),
      /** From the shared link: the phone or email they left, since we don't know them. */
    contact: text("contact"),
    /** They asked to be contacted about it. */
    wantsContact: boolean("wants_contact").notNull().default(false),
    answeredAt: tstz("answered_at"),
    /** They went on to Google. Whether they posted there isn't knowable. */
    googleAt: tstz("google_at"),
    handledAt: tstz("handled_at"),
    handledBy: uuid("handled_by").references(() => user.id, { onDelete: "set null" }),
    /** What a happy customer wrote for the business's own website, word for word, and the name they chose to show. */
    quote: text("quote"),
    quoteName: text("quote_name"),
    /** When they said yes to showing it. */
    quoteAt: tstz("quote_at"),
    /** When the business picked it for the website. Empty means it isn't there. */
    shownAt: tstz("shown_at"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("review_requests_token_uq").on(t.token),
    uniqueIndex("review_requests_job_uq").on(t.organizationId, t.jobId).where(sql`${t.jobId} is not null`),
    index("review_requests_org_idx").on(t.organizationId, t.answeredAt),
    index("review_requests_customer_idx").on(t.customerId, t.createdAt),
    index("review_requests_shown_idx").on(t.organizationId, t.shownAt).where(sql`${t.shownAt} is not null`),
    check("review_requests_rating_ck", sql`${t.rating} is null or ${t.rating} between 1 and 5`),
  ],
);
