// Which ad somebody came from, and what came of it, for telling Google and Meta.
import { index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { ClickKind, AdSite, Goal, GoalSetup } from "@/lib/ad-clicks";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { outboundProspects } from "./outbound";

const org = () => uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" });
const prospect = () => uuid("prospect_id").notNull().references(() => outboundProspects.id, { onDelete: "cascade" });

/** A tap on an ad by somebody who left their details afterwards. Nobody else's is kept. */
export const outboundAdClicks = pgTable(
  "outbound_ad_clicks",
  {
    id: id(),
    organizationId: org(),
    prospectId: prospect(),
    kind: text("kind").$type<ClickKind>().notNull(),
    clickId: text("click_id").notNull(),
    clickedAt: tstz("clicked_at").notNull(),
    /** The page they left their details on, without what came after the question mark. */
    page: text("page"),
    /** The browser. Only for Facebook and Instagram, because Meta doesn't take a result without it. */
    agent: text("agent"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("outbound_ad_clicks_prospect_idx").on(t.prospectId, t.clickedAt), index("outbound_ad_clicks_time_idx").on(t.clickedAt)],
);

/** Something that came of a tap. `ref` is the tap itself, the meeting, the deal or the order. */
export const outboundAdResults = pgTable(
  "outbound_ad_results",
  {
    id: id(),
    organizationId: org(),
    prospectId: prospect(),
    /** Empty once the tap is too old to report. What came of it still counts here. */
    adClickId: uuid("ad_click_id").references(() => outboundAdClicks.id, { onDelete: "set null" }),
    site: text("site").$type<AdSite>().notNull(),
    goal: text("goal").$type<Goal>().notNull(),
    ref: uuid("ref").notNull(),
    valueCents: integer("value_cents"),
    happenedAt: tstz("happened_at").notNull(),
    /** Meta only: when it was sent. */
    sentAt: tstz("sent_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("outbound_ad_results_uq").on(t.organizationId, t.site, t.goal, t.ref), index("outbound_ad_results_time_idx").on(t.organizationId, t.happenedAt), index("outbound_ad_results_prospect_idx").on(t.prospectId), index("outbound_ad_results_click_idx").on(t.adClickId)],
);

/** How a business reports back. One row each. */
export const outboundAdSetups = pgTable(
  "outbound_ad_setups",
  {
    id: id(),
    organizationId: org(),
    goals: jsonb("goals").$type<GoalSetup>().notNull(),
    /** How many months of a client's monthly price count as what they're worth. */
    months: integer("months").notNull().default(12),
    /** Raising it makes the old password for the file stop working. */
    keyVersion: integer("key_version").notNull().default(1),
    /** When Google last picked up the file. */
    lastAt: tstz("last_at"),
    /** Meta: which dataset to send to, and its access token, encrypted. */
    dataset: text("dataset"),
    secret: text("secret"),
    problem: text("problem"),
    /** When sending to Meta was last tried. */
    checkedAt: tstz("checked_at"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_ad_setups_org_uq").on(t.organizationId)],
);
