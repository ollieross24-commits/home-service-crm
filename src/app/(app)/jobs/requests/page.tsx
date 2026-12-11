import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, Settings2 } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listBookingRequests } from "@/server/domain/jobs";
import { Card, CardBody } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { windowSentence } from "@/lib/booking-windows";
import { toE164 } from "@/lib/phone";
import { fmtTz } from "@/lib/tz-input";
import { BookingRequestActions } from "../booking-request";

export const metadata: Metadata = { title: "Online booking requests" };

export default async function BookingRequestsPage() {
  const actor = await requirePagePermission("calendar.schedule");
  const rows = await listBookingRequests(actor);
  const tz = actor.timezone;
  return (
    <>
      <PageHeader
        title="Online booking requests"
        description="Times customers picked when they accepted an estimate online. Each one is held for them and isn't on your calendar until you confirm it. Nothing is sent to the customer for you."
        actions={
          can(actor, "settings.manage") && (
            <Link href="/settings/online-booking" className={buttonVariants({ variant: "secondary" })}>
              <Settings2 /> Online booking settings
            </Link>
          )
        }
      />
      {rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CalendarClock />}
            title="No requests waiting"
            description="When a customer accepts an estimate and picks a time, it shows up here for you to confirm, move or decline."
          />
        </Card>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id}>
              <Card>
                <CardBody className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0">
                      <p className="text-[16px] font-semibold">
                        {r.requestedStart && r.windowMinutes ? windowSentence(r.requestedStart, r.windowMinutes, tz) : "A time to be chosen"}
                      </p>
                      <p className="text-[13.5px]">
                        <Link href={`/customers/${r.customerId}`} className="font-medium hover:text-primary hover:underline">
                          {r.customerName}
                        </Link>
                        {" · "}
                        <Link href={`/jobs/${r.id}`} className="text-muted-foreground hover:underline">
                          Job #{r.number}
                          {r.title ? `, ${r.title}` : ""}
                        </Link>
                      </p>
                      {(r.line1 || r.city) && <p className="text-[13px] text-muted-foreground">{[r.line1, r.city].filter(Boolean).join(", ")}</p>}
                    </div>
                    {r.requestedAt && <p className="text-[12.5px] text-muted-foreground">Asked {fmtTz(r.requestedAt, tz, "MMM d 'at' h:mm a")}</p>}
                  </div>
                  {r.requestedStart && r.windowMinutes && (
                    <BookingRequestActions
                      jobId={r.id}
                      tz={tz}
                      company={actor.organizationName}
                      first={r.firstName ?? ""}
                      phone={r.phone ? toE164(r.phone) : null}
                      email={r.email}
                      requestedStart={r.requestedStart.toISOString()}
                      windowMinutes={r.windowMinutes}
                    />
                  )}
                </CardBody>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
