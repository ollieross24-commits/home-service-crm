import { integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { timestamps } from "./_helpers";

/**
 * Platform-wide usage counters (not per business), e.g. satellite map views per month, so free allowances of
 * outside services are never exceeded. Only the server (owner role) reads and writes it.
 */
export const platformUsage = pgTable(
  "platform_usage",
  {
    key: text("key").notNull(),
    /** yyyy-mm */
    period: text("period").notNull(),
    count: integer("count").notNull().default(0),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.key, t.period] })],
);
