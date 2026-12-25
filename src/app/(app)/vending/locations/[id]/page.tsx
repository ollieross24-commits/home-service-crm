import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getSite, listPayouts } from "@/server/domain/vending";
import { listCustomers } from "@/server/domain/customers";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { centsToInput, formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { KIND_LABEL, STATUS_LABEL, STATUS_TONE } from "../../machines/labels";
import { NewSite } from "../new-site";
import { formatDayRange } from "@/lib/dates";
import { codeWords } from "@/lib/code-words";

export const metadata: Metadata = { title: "Location" };

export default async function SitePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("vending.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await getSite(actor, id).catch(() => null);
  if (!d) notFound();
  const s = d.s;
  const [hosts, payouts] = await Promise.all([can(actor, "vending.manage") ? listCustomers(actor, { pageSize: 200 }).then((r) => r.rows) : Promise.resolve([]), can(actor, "vending.payouts") ? listPayouts(actor, id) : Promise.resolve([])]);
  const split = s.commissionType === "none" ? "No commission" : s.commissionType === "flat_monthly" ? `${formatMoney(s.flatMonthlyCents)} per month` : `${s.commissionBps / 100}% of ${s.commissionType === "percent_gross" ? "sales" : "profit after product cost & fees"}`;
  return (
    <>
      <PageHeader
        title={s.name}
        description={[s.addressLine1, s.city].filter(Boolean).join(", ")}
        actions={
          can(actor, "vending.manage") && (
            <NewSite
              label="Edit"
              hosts={hosts.map((h) => ({ id: h.id, name: h.displayName }))}
              initial={{ id: s.id, name: s.name, hostCustomerId: s.hostCustomerId, addressLine1: s.addressLine1, city: s.city, contactName: s.contactName, contactPhone: s.contactPhone, contactEmail: s.contactEmail, accessNotes: s.accessNotes, status: s.status, commissionType: s.commissionType, commissionPercent: s.commissionBps ? String(s.commissionBps / 100) : "", flatMonthly: centsToInput(s.flatMonthlyCents), notes: s.notes }}
            />
          )
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Card>
            <CardHeader title={`Machines · ${d.machines.length}`} />
            {d.machines.length === 0 ? (
              <EmptyState title="No machines here yet" description="Open a machine and move it to this location." />
            ) : (
              <Table>
                <TBody>
                  {d.machines.map((m) => (
                    <TR key={m.id}>
                      <TD>
                        <Link href={`/vending/machines/${m.id}`} className="font-medium hover:underline">
                          {m.code}
                        </Link>{" "}
                        {m.name}
                      </TD>
                      <TD>{KIND_LABEL[m.kind]}</TD>
                      <TD>
                        <Badge tone={STATUS_TONE[m.status]}>{STATUS_LABEL[m.status]}</Badge>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
          {can(actor, "vending.payouts") && (
            <Card>
              <CardHeader
                title="Payouts to this host"
                actions={
                  <Link href={`/vending/payouts?site=${s.id}`} className="text-small text-primary hover:underline">
                    Calculate a payout
                  </Link>
                }
              />
              {payouts.length === 0 ? (
                <EmptyState title="No payouts yet" />
              ) : (
                <Table>
                  <THead>
                    <TR>
                      <TH>Period</TH>
                      <TH className="text-right">Sales</TH>
                      <TH className="text-right">Host gets</TH>
                      <TH>Status</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {payouts.map(({ p }) => (
                      <TR key={p.id}>
                        <TD className="tabular">
                          {formatDayRange(p.periodStart, p.periodEnd)}
                        </TD>
                        <TD className="text-right tabular">{formatMoney(p.grossCents - p.taxCents)}</TD>
                        <TD className="text-right tabular font-medium">{formatMoney(p.amountCents)}</TD>
                        <TD>
                          <Badge tone={p.status === "paid" ? "success" : p.status === "void" ? undefined : "warning"}>{codeWords(p.status)}</Badge>
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </Card>
          )}
        </div>
        <Card>
          <CardHeader title="Host" />
          <CardBody className="space-y-1.5 text-body">
            {d.hostName ? (
              <Link href={`/customers/${s.hostCustomerId}`} className="font-medium text-primary hover:underline">
                {d.hostName}
              </Link>
            ) : (
              <p className="text-muted-foreground">No host linked</p>
            )}
            <p>Split: {split}</p>
            {s.contactName && <p>Contact: {s.contactName}</p>}
            {s.contactPhone && <p>{formatPhone(s.contactPhone)}</p>}
            {s.contactEmail && <p>{s.contactEmail}</p>}
            {s.accessNotes && <p className="whitespace-pre-wrap text-muted-foreground">{s.accessNotes}</p>}
            {s.addressLine1 && (
              <a className="text-primary hover:underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent([s.addressLine1, s.city, s.province].filter(Boolean).join(", "))}`}>
                Directions
              </a>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
