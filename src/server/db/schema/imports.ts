import { index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, tstz } from "./_helpers";
import { organizations } from "./core";

/**
 * Remembers what each row from another CRM's export became here, so running the same import twice
 * skips what is already in and jobs can find the customers an earlier batch created.
 */
export const importRefs = pgTable(
  "import_refs",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Which CRM the file came from, e.g. "revdek" or "generic". */
    source: text("source").notNull(),
    /** customer, job, invoice, expense or pin */
    kind: text("kind").notNull(),
    externalId: text("external_id").notNull(),
    entityId: uuid("entity_id").notNull(),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("import_refs_uq").on(t.organizationId, t.source, t.kind, t.externalId),
    index("import_refs_entity_idx").on(t.entityId),
  ],
);
