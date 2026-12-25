import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/server/auth/context";
import { listRoutes } from "@/server/domain/vending";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatDay } from "@/lib/dates";
import { codeWords } from "@/lib/code-words";

export const metadata: Metadata = { title: "Routes" };

export default async function RoutesPage() {
  const actor = await requirePagePermission("vending.view");
  const rows = await listRoutes(actor);
  return (
    <>
      <PageHeader
        title="Routes"
        description="Restock runs: which machines, in what order, and what to load."
        actions={
          <Link href="/vending" className={buttonVariants()}>
            Plan a route
          </Link>
        }
      />
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No routes yet" description="On the restock board, tick the machines that need a visit and press Make route." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Route</TH>
                <TH>Date</TH>
                <TH className="hidden sm:table-cell">Driver</TH>
                <TH className="text-right">Stops</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map(({ r, driver, stops, done }) => (
                <TR key={r.id}>
                  <TD>
                    <Link href={`/vending/routes/${r.id}`} className="font-medium hover:underline">
                      {r.name}
                    </Link>
                  </TD>
                  <TD className="tabular">{formatDay(r.date)}</TD>
                  <TD className="hidden sm:table-cell">{driver ?? "—"}</TD>
                  <TD className="text-right tabular">
                    {done}/{stops}
                  </TD>
                  <TD>
                    <Badge tone={r.status === "done" ? "success" : r.status === "in_progress" ? "warning" : "primary"}>{codeWords(r.status)}</Badge>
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
