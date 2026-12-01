import { getTableName, sql, type Column } from "drizzle-orm";

/**
 * A fully qualified column reference ("table"."column") for correlated subqueries inside sql`…`.
 * Drizzle renders `${table.col}` as a bare "col" when the outer query has no joins, which inside a
 * subquery silently binds to the subquery's own column of the same name.
 */
export function q(c: Column) {
  return sql.raw(`"${getTableName(c.table)}"."${c.name}"`);
}
