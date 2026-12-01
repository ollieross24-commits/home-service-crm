import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listMachines, listSites } from "@/server/domain/vending";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { NewMachineButton } from "./new-machine";
import { KIND_LABEL, STATUS_LABEL, STATUS_TONE } from "./labels";

export const metadata: Metadata = { title: "Machines" };

export default async function MachinesPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const actor = await requirePagePermission("vending.view");
  const sp = await searchParams;
  const [rows, sites] = await Promise.all([listMachines(actor), listSites(actor)]);
  return (
    <>
      <PageHeader
        title="Machines"
        description="Snack and drink machines, coffee machines and rental kiosks. Each has its own QR code for customers to report problems."
        actions={can(actor, "vending.manage") && <NewMachineButton sites={sites.filter((s) => s.s.status !== "removed").map((s) => ({ id: s.s.id, name: s.s.name }))} open={sp.new === "1"} />}
      />
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No machines yet" description="Add your first machine. You can place it at a location now or later." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Code</TH>
                <TH>Name</TH>
                <TH className="hidden md:table-cell">Type</TH>
                <TH>Location</TH>
                <TH>Status</TH>
                <TH className="hidden lg:table-cell text-right">Cost</TH>
                <TH className="hidden sm:table-cell">Last visit</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.m.id}>
                  <TD>
                    <Link href={`/vending/machines/${r.m.id}`} className="font-medium hover:underline">
                      {r.m.code}
                    </Link>
                  </TD>
                  <TD>
                    {r.m.name}
                    {r.openReports > 0 && (
                      <Badge tone="warning" className="ml-2">
                        {r.openReports} report{r.openReports > 1 ? "s" : ""}
                      </Badge>
                    )}
                  </TD>
                  <TD className="hidden md:table-cell">{KIND_LABEL[r.m.kind]}</TD>
                  <TD>{r.siteName ?? "—"}</TD>
                  <TD>
                    <Badge tone={STATUS_TONE[r.m.status]}>{STATUS_LABEL[r.m.status]}</Badge>
                  </TD>
                  <TD className="hidden text-right tabular lg:table-cell">{r.m.purchaseCostCents != null ? formatMoney(r.m.purchaseCostCents) : "—"}</TD>
                  <TD className="hidden sm:table-cell">{r.lastVisit ? fmtTz(new Date(r.lastVisit), actor.timezone, "MMM d") : "Never"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
