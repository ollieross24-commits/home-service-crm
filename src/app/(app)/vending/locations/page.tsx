import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listSites } from "@/server/domain/vending";
import { listCustomers } from "@/server/domain/customers";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { NewSite } from "./new-site";
import { codeWords } from "@/lib/code-words";

export const metadata: Metadata = { title: "Locations & hosts" };

export default async function LocationsPage() {
  const actor = await requirePagePermission("vending.view");
  const [rows, hosts] = await Promise.all([listSites(actor), can(actor, "vending.manage") ? listCustomers(actor, { pageSize: 200 }).then((r) => r.rows) : Promise.resolve([])]);
  const split = (s: (typeof rows)[number]["s"]) =>
    s.commissionType === "none" ? "—" : s.commissionType === "flat_monthly" ? `${formatMoney(s.flatMonthlyCents)}/mo` : `${s.commissionBps / 100}% of ${s.commissionType === "percent_gross" ? "sales" : "profit"}`;
  return (
    <>
      <PageHeader title="Locations & hosts" description="Where your machines are, who hosts them and their cut. Prospective spots live in Leads until they say yes." actions={can(actor, "vending.manage") && <NewSite hosts={hosts.map((h) => ({ id: h.id, name: h.displayName }))} />} />
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No locations yet" description="Add the gyms, offices, hotels and shops where your machines go." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Location</TH>
                <TH className="hidden sm:table-cell">Host</TH>
                <TH>Host split</TH>
                <TH className="text-right">Machines</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map(({ s, hostName, machines }) => (
                <TR key={s.id}>
                  <TD>
                    <Link href={`/vending/locations/${s.id}`} className="font-medium hover:underline">
                      {s.name}
                    </Link>
                    {s.city && <span className="ml-1.5 text-muted-foreground">{s.city}</span>}
                  </TD>
                  <TD className="hidden sm:table-cell">{hostName ?? "—"}</TD>
                  <TD>{split(s)}</TD>
                  <TD className="text-right tabular">{machines}</TD>
                  <TD>
                    <Badge tone={s.status === "active" ? "success" : s.status === "prospect" ? "primary" : undefined}>{codeWords(s.status)}</Badge>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
