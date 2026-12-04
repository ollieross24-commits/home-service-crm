import { jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";

/**
 * Settings for the whole platform that the platform owner manages from inside the app (subscription prices,
 * the shared email account), so nothing has to be pasted into the hosting dashboard. `secret` is encrypted.
 */
export const platformSettings = pgTable("platform_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull().default({}),
  secret: text("secret"),
  ...timestamps(),
});

/** A business's own connection to an outside service (its Quo account, its email domain). `secret` is encrypted JSON. */
export const integrationConnections = pgTable(
  "integration_connections",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    secret: text("secret"),
    connectedBy: uuid("connected_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("integration_connections_org_provider").on(t.organizationId, t.provider)],
);
