import type { Metadata } from "next";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getMachine, listProducts, listSites, machinePublicUrl } from "@/server/domain/vending";
import { listCustomers } from "@/server/domain/customers";
import { query } from "@/server/domain/_core/command";
import { machineRevenue } from "@/server/db/schema";
import { desc, eq } from "drizzle-orm";
import { PageHeader } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { centsToInput } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { todayIso, formatDayRange } from "@/lib/dates";
import { KIND_LABEL, STATUS_LABEL, STATUS_TONE } from "../labels";
import { MachineDetail } from "./machine-detail";

export const metadata: Metadata = { title: "Machine" };

export default async function MachinePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ stop?: string }> }) {
  const actor = await requirePagePermission("vending.view");
  const { id } = await params;
  const { stop } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await getMachine(actor, id).catch(() => null);
  if (!d) notFound();
  const m = d.m;
  const [products, sites, revenue, buyers] = await Promise.all([
    listProducts(actor),
    listSites(actor),
    query(actor, "vending.view", (tx) => tx.select().from(machineRevenue).where(eq(machineRevenue.machineId, id)).orderBy(desc(machineRevenue.periodEnd)).limit(30)),
    can(actor, "vending.sell") ? listCustomers(actor, { pageSize: 200 }).then((r) => r.rows) : Promise.resolve([]),
  ]);
  const url = machinePublicUrl(m.publicToken);
  const svg = await QRCode.toString(url, { type: "svg", margin: 1 });
  const png = await QRCode.toDataURL(url, { width: 800, margin: 2 });
  const tz = actor.timezone;
  return (
    <>
      <PageHeader
        title={`${m.code} · ${m.name}`}
        description={[KIND_LABEL[m.kind], d.site?.name ?? "Not placed", [m.make, m.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}
        actions={<Badge tone={STATUS_TONE[m.status]}>{STATUS_LABEL[m.status]}</Badge>}
      />
      <MachineDetail
        today={todayIso(tz)}
        routeStopId={stop && /^[0-9a-f-]{36}$/i.test(stop) ? stop : null}
        perms={{ manage: can(actor, "vending.manage"), service: can(actor, "vending.service"), sell: can(actor, "vending.sell") }}
        machine={{
          id: m.id, code: m.code, name: m.name, kind: m.kind, status: m.status, siteId: m.siteId, make: m.make, model: m.model, serial: m.serial, paymentProvider: m.paymentProvider, readerId: m.readerId,
          rentalCapacity: m.rentalCapacity, purchaseCost: centsToInput(m.purchaseCostCents), purchasedOn: m.purchasedOn, notes: m.notes, soldOn: m.soldOn, salePriceCents: m.salePriceCents, purchaseCostCents: m.purchaseCostCents, saleInvoiceId: m.saleInvoiceId,
        }}
        qr={{ url, svg, png }}
        sites={sites.filter((s) => s.s.status !== "removed").map((s) => ({ id: s.s.id, name: s.s.name }))}
        products={products.map((p) => ({ id: p.p.id, name: p.p.name, priceCents: p.p.defaultPriceCents }))}
        buyers={buyers.map((c) => ({ id: c.id, name: c.displayName }))}
        slots={d.slots.map((s) => ({ id: s.s.id, code: s.s.code, productId: s.s.productId, productName: s.productName, capacity: s.s.capacity, level: s.s.currentLevel, price: s.s.priceCents != null ? centsToInput(s.s.priceCents) : "", effectivePriceCents: s.s.priceCents ?? s.defaultPrice ?? 0 }))}
        visits={d.visits.map((v) => ({ id: v.id, at: fmtTz(v.visitedAt, tz, "MMM d, h:mm a"), unitsSold: v.unitsSold, expectedCents: v.expectedSalesCents, cashCents: v.cashCollectedCents, notes: v.notes }))}
        revenue={revenue.map((r) => ({ id: r.id, channel: r.channel, period: formatDayRange(r.periodStart, r.periodEnd), grossCents: r.grossCents, feesCents: r.feesCents, transactions: r.transactions, unitsLost: r.unitsLost, source: r.source }))}
        reports={d.reports.map((r) => ({ id: r.id, kind: r.kind, slotCode: r.slotCode, message: r.message, status: r.status, resolution: r.resolution, refund: r.refundRequested, at: fmtTz(r.createdAt, tz, "MMM d, h:mm a") }))}
      />
    </>
  );
}
