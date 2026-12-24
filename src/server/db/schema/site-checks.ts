// Reports on a prospect's website, made by opening its front page once.
import { boolean, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import type { SiteCheck } from "@/lib/site-check";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { organizations } from "./core";
import { outboundProspects } from "./outbound";

export const outboundSiteChecks = pgTable(
  "outbound_site_checks",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").notNull().references(() => outboundProspects.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    /** Null when the site couldn't be opened; `problem` says why. */
    result: jsonb("result").$type<SiteCheck>(),
    problem: text("problem"),
    /**
     * A visitor asked for it on a landing page, with an address that isn't the one on the prospect's record. They see
     * it, but it's never used as this prospect's report: anyone can type anyone's email address.
     */
    loose: boolean("loose").notNull().default(false),
    opens: integer("opens").notNull().default(0),
    openedAt: tstz("opened_at"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("outbound_site_checks_prospect_idx").on(t.prospectId, t.createdAt), index("outbound_site_checks_org_idx").on(t.organizationId, t.createdAt)],
);
