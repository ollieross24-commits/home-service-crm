// Other apps that send prospects to the outbound agency or get them from it, through Make or Zapier.
import { boolean, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { organizations } from "./core";

export const outboundApps = pgTable(
  "outbound_apps",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** in: it sends people to us. out: a workflow sends people to it. */
    direction: text("direction").$type<"in" | "out">().notNull(),
    /** Out only: Make or Zapier, and its webhook address, encrypted because it works like a password. */
    service: text("service"),
    secret: text("secret"),
    /** In only. Raising it makes the old address stop working. */
    keyVersion: integer("key_version").notNull().default(1),
    tag: text("tag"),
    /** In only: whether the people it sends asked to hear from the business. */
    asked: boolean("asked").notNull().default(false),
    used: integer("used").notNull().default(0),
    lastAt: tstz("last_at"),
    /** What went wrong the last time. Null when it worked. */
    problem: text("problem"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("outbound_apps_org_idx").on(t.organizationId)],
);
