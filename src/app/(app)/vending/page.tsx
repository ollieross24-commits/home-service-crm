import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listOpenReports, restockForecast } from "@/server/domain/vending";
import { assignableMembers } from "@/server/domain/jobs";
import { PageHeader } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { todayIso } from "@/lib/dates";
import { fmtTz } from "@/lib/tz-input";
import { AskHome } from "@/components/shell/ask-home";
import { RestockBoard } from "./board";
import { LiveSales } from "./live-sales";
import { liveCardSales } from "@/server/domain/vending/card-feed";
import { appUrl } from "@/lib/app-url";

export const metadata: Metadata = { title: "Restock board" };

export default async function VendingHome() {
  const actor = await requirePagePermission("vending.view");
  const [forecast, reports, members, live] = await Promise.all([restockForecast(actor), listOpenReports(actor), can(actor, "vending.service") ? assignableMembers(actor) : Promise.resolve([]), liveCardSales(actor)]);
  return (
    <>
      <PageHeader
        title="Restock board"
        description="How full each machine probably is right now, from its sales since the last visit. Pick the ones to visit and make a route."
        actions={
          can(actor, "vending.manage") && (
            <Link href="/vending/machines?new=1" className={buttonVariants({ variant: "secondary" })}>
              Add machine
            </Link>
          )
        }
      />
      <AskHome actor={actor} />
      <div className="mb-5">
        <LiveSales
          todayCents={live.todayCents}
          todayCount={live.todayCount}
          linkedReaders={live.linkedReaders}
          canManage={can(actor, "vending.manage")}
          feedUrl={can(actor, "vending.manage") && live.feedToken ? `${appUrl()}/api/vending/feed/${live.feedToken}` : null}
          recent={live.recent.map((r) => ({ id: r.id, at: fmtTz(r.at, actor.timezone, "MMM d, h:mm a"), cents: r.cents, machineId: r.machineId, machine: r.machine, site: r.site, source: r.source }))}
        />
      </div>
      <RestockBoard
        today={todayIso(actor.timezone)}
        canRoute={can(actor, "vending.service")}
        members={members.map((m) => ({ userId: m.userId, name: m.name }))}
        rows={forecast.map((f) => ({ ...f, lastVisit: f.lastVisit ? fmtTz(f.lastVisit, actor.timezone, "MMM d") : null, slots: f.slots.filter((s) => s.need > 0).length }))}
        reports={reports.map(({ r, code, machineName, product }) => ({ id: r.id, machineId: r.machineId, code, machineName, kind: r.kind, product, slotCode: r.slotCode, message: r.message, refund: r.refundRequested, amountCents: r.amountCents, contact: [r.contactName, r.contactPhone, r.contactEmail].filter(Boolean).join(" · "), at: fmtTz(r.createdAt, actor.timezone, "MMM d, h:mm a") }))}
      />
    </>
  );
}
