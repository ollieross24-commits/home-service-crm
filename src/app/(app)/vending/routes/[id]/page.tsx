import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getRoute, pickList } from "@/server/domain/vending";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { RouteControls } from "./route-controls";

export const metadata: Metadata = { title: "Route" };

export default async function RoutePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("vending.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await getRoute(actor, id).catch(() => null);
  if (!d) notFound();
  const pending = d.stops.filter((s) => !s.stop.visitId);
  const picks = await pickList(actor, pending.map((s) => s.m.id));
  const addr = (s: (typeof d.stops)[number]) => [s.site?.addressLine1, s.site?.city, s.site?.province].filter(Boolean).join(", ");
  const withAddr = pending.filter((s) => addr(s));
  const maps = withAddr.length ? `https://www.google.com/maps/dir/${withAddr.map((s) => encodeURIComponent(addr(s))).join("/")}` : null;
  return (
    <>
      <PageHeader title={d.r.name} description={`${d.r.date}${d.driver ? ` · ${d.driver}` : ""} · ${d.stops.length - pending.length}/${d.stops.length} done`} actions={can(actor, "vending.service") && <RouteControls id={d.r.id} status={d.r.status} />} />
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader
            title="Stops"
            actions={
              maps && (
                <a href={maps} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary", size: "sm" })}>
                  Directions
                </a>
              )
            }
          />
          <Table>
            <TBody>
              {d.stops.map((s, i) => (
                <TR key={s.stop.id}>
                  <TD className="w-8 tabular text-muted-foreground">{i + 1}</TD>
                  <TD>
                    <span className="font-medium">{s.m.code}</span> {s.m.name}
                    <span className="block text-[12.5px] text-muted-foreground">
                      {s.site?.name ?? "No location"}
                      {addr(s) ? ` · ${addr(s)}` : ""}
                    </span>
                  </TD>
                  <TD className="text-right">
                    {s.stop.visitId ? (
                      <Badge tone="success">Done</Badge>
                    ) : (
                      <Link href={`/vending/machines/${s.m.id}?stop=${s.stop.id}`} className={buttonVariants({ size: "sm" })}>
                        Start visit
                      </Link>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
        <Card>
          <CardHeader title="Load list" description="To fill the remaining stops, from estimated levels." />
          {picks.length === 0 ? (
            <EmptyState title="Nothing to load" />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Product</TH>
                  <TH className="text-right">Units</TH>
                  <TH className="text-right">In stock</TH>
                </TR>
              </THead>
              <TBody>
                {picks.map((p) => (
                  <TR key={p.productId}>
                    <TD>{p.name}</TD>
                    <TD className="text-right tabular font-medium">
                      {p.units}
                      {p.cases ? <span className="block text-[11.5px] font-normal text-muted-foreground">{p.cases} case(s)</span> : null}
                    </TD>
                    <TD className="text-right tabular">
                      {p.onHand}
                      {p.shortfall > 0 && <Badge tone="danger" className="ml-1">short {p.shortfall}</Badge>}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
