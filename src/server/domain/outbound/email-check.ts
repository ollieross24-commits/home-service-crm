import "server-only";
import { z } from "zod";
import { and, eq, inArray, sql } from "drizzle-orm";
import { outboundProspects } from "@/server/db/schema";
import { systemDb } from "@/server/db/client";
import { checkMailDomains } from "@/server/integrations/email/domains";
import { betterEmail } from "@/lib/email-typo";
import { defineCommand } from "../_core/command";
import { assertAgency, recordActivity } from "./gate";

const P = outboundProspects;

/** Puts in the address they most likely meant, for the prospects somebody just looked at. */
export const fixEmails = defineCommand({
  name: "outbound.fixEmails",
  permission: "leads.edit",
  input: z.object({ ids: z.array(z.uuid()).min(1).max(100) }),
  run: async ({ tx, actor }, { ids }) => {
    await assertAgency(tx, actor);
    const rows = await tx.select({ id: P.id, email: P.email }).from(P).where(and(eq(P.organizationId, actor.organizationId), inArray(P.id, ids))).for("update");
    let fixed = 0;
    for (const r of rows) {
      const meant = betterEmail(r.email);
      if (!meant) continue;
      await tx.update(P).set({ email: meant }).where(eq(P.id, r.id));
      await recordActivity(tx, actor, r.id, { kind: "email", title: `Email changed to ${meant}`, detail: `It was ${r.email}` });
      fixed++;
    }
    return { fixed };
  },
});

/** The timer: looks up a few that are new or were bad yesterday, so lists and pages know without waiting. */
export async function checkProspectDomains(limit = 40): Promise<number> {
  const rows = await systemDb().execute<{ email: string }>(sql`
    select 'x@' || a.domain as email from (
      select distinct split_part(lower(p.email), '@', 2) as domain from outbound_prospects p
      join organizations o on o.id = p.organization_id and 'agency' = any(o.industries) and o.billing_status = 'exempt'
      where p.email is not null) a
    left join mail_domains d on d.domain = a.domain
    where a.domain <> '' and (d.domain is null or (not d.ok and d.checked_at < now() - interval '1 day'))
    order by random() limit ${limit}`);
  await checkMailDomains([...rows].map((r) => r.email), { ms: 5000 });
  return rows.length;
}
