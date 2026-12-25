import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CreditCard } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { listPayments } from "@/server/domain/payments";
import { eq } from "drizzle-orm";
import { cardAccountFor } from "@/server/domain/payments";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { Card } from "@/components/ui/card";
import { Alert, EmptyState, PageHeader } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Pagination } from "@/components/ui/pagination";
import { UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { codeWords } from "@/lib/code-words";

export const metadata: Metadata = { title: "Payments" };
const METHOD: Record<string, string> = { cash: "Cash", etransfer: "e-Transfer", cheque: "Cheque", card: "Card", other: "Other" };

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ status?: string; method?: string; page?: string }> }) {
  const actor = await requirePagePermission("payments.view");
  const sp = await searchParams;
  const d = await listPayments(actor, { status: sp.status, method: sp.method, page: Number(sp.page) || 1 });
  const [orgRow] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
  const stripe = { connected: !!cardAccountFor(orgRow) };
  return (
    <>
      <PageHeader title="Payments" description="Every payment, refund and dispute. Card payments only show as succeeded once Stripe confirms them." />
      {!stripe.connected && (
        <Alert tone="info" className="mb-4" title="Card payments aren&apos;t connected">
          Customers can&apos;t pay invoices by card online yet. Record cash, e-Transfer and cheque payments on each invoice. Connect Stripe in{" "}
          <Link href="/settings/billing" className="text-primary hover:underline">
            Settings → Payments &amp; subscription
          </Link>
          .
        </Alert>
      )}
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-border p-3">
          <Suspense>
            <UrlSelect param="status" label="Status" options={[{ value: "", label: "Any status" }, { value: "succeeded", label: "Succeeded" }, { value: "pending", label: "Pending" }, { value: "failed", label: "Failed" }]} />
            <UrlSelect param="method" label="Method" options={[{ value: "", label: "Any method" }, ...Object.entries(METHOD).map(([v, l]) => ({ value: v, label: l }))]} />
          </Suspense>
        </div>
        {d.rows.length === 0 ? (
          <EmptyState icon={<CreditCard />} title="No payments yet" />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Date</TH>
                <TH>Customer</TH>
                <TH className="hidden sm:table-cell">Invoice</TH>
                <TH>Method</TH>
                <TH>Status</TH>
                <TH className="text-right">Amount</TH>
                <TH className="hidden md:table-cell text-right">Tip</TH>
              </TR>
            </THead>
            <TBody>
              {d.rows.map(({ payment: p, customerName, invoiceNumber, refunded, disputed }) => (
                <TR key={p.id}>
                  <TD className="whitespace-nowrap text-muted-foreground">{fmtTz(p.receivedAt ?? p.createdAt, actor.timezone, "MMM d, yyyy")}</TD>
                  <TD className="font-medium">{customerName}</TD>
                  <TD className="hidden sm:table-cell">
                    {p.invoiceId ? (
                      <Link href={`/invoices/${p.invoiceId}`} className="text-primary hover:underline">
                        #{invoiceNumber}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </TD>
                  <TD>{METHOD[p.method]}{p.provider === "stripe" ? " · Stripe" : ""}</TD>
                  <TD>
                    <div className="flex flex-wrap gap-1">
                      <Badge tone={p.status === "succeeded" ? "success" : p.status === "failed" ? "danger" : "neutral"}>{codeWords(p.status)}</Badge>
                      {refunded > 0 && <Badge tone="warning">Refunded {formatMoney(refunded)}</Badge>}
                      {disputed && <Badge tone="danger">Dispute: {codeWords(String(disputed)).toLowerCase()}</Badge>}
                    </div>
                  </TD>
                  <TD className="text-right tabular">{formatMoney(p.amountCents)}</TD>
                  <TD className="hidden text-right tabular text-muted-foreground md:table-cell">{p.tipCents ? formatMoney(p.tipCents) : "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Pagination page={d.page} pageSize={d.pageSize} total={d.total} hrefFor={(pg) => `/payments?${new URLSearchParams({ ...(sp.status ? { status: sp.status } : {}), ...(sp.method ? { method: sp.method } : {}), page: String(pg) })}`} />
      </Card>
    </>
  );
}
