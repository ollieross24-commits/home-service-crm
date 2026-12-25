import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarPlus, DoorOpen, MapPin, MessageSquare, Phone, Printer } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getJob } from "@/server/domain/jobs";
import { jobWeather } from "@/server/domain/weather";
import { listNotes } from "@/server/domain/notes";
import { listEntityFiles } from "@/server/domain/files";
import { JobPhotos } from "./job-photos";
import { BookingRequestActions } from "../booking-request";
import { windowSentence } from "@/lib/booking-windows";
import { invoiceForJob } from "@/server/domain/invoices";
import { JobInvoiceButton } from "./invoice-button";
import { CustomerLinkButton } from "./customer-link";
import { appUrl } from "@/lib/app-url";
import { DomainError } from "@/server/domain/_core/errors";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, Avatar } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import {
  JobStatusBadge,
  JOB_STATUS_LABEL,
  PaymentBadge,
} from "@/components/crm/status";
import { asTeam } from "@/lib/mentions";
import { NotesPanel } from "@/components/crm/notes-tasks";
import { WxChip } from "@/components/crm/weather";
import { formatMoney, centsToInput } from "@/lib/money";
import { formatPhone, toE164 } from "@/lib/phone";
import { fmtTz, isoToLocalInput } from "@/lib/tz-input";
import { editorServices } from "../../estimates/editor-data";
import { schedulingOptions } from "../jobs-data";
import { jobProfit } from "@/server/domain/jobs/profit";
import { listExpenseCategories } from "@/server/domain/expenses";
import { formatInTz } from "@/lib/dates";
import { JobProfitCard } from "./job-profit";
import {
  Checklist,
  EditServicesButton,
  JobStatusActions,
  ScheduleCard,
} from "./job-client";

export const metadata: Metadata = { title: "Job" };

export default async function JobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ fromEstimate?: string }>;
}) {
  const actor = await requirePagePermission([
    "jobs.view",
    "jobs.view_assigned",
  ]);
  const { id } = await params;
  const sp = await searchParams;
  const data = await getJob(actor, id).catch((e) => {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  // The forecast over a booked visit that's still to come. It's extra: without it the page shows as before.
  const booked =
    data.job.startsAt &&
    ["scheduled", "rescheduled", "en_route", "started"].includes(data.job.status);
  const [notes, opts, editor, photos, weather] = await Promise.all([
    listNotes(actor, "job", id),
    schedulingOptions(actor),
    can(actor, "jobs.edit") ? editorServices(actor) : Promise.resolve(null),
    listEntityFiles(actor, "job", id),
    booked
      ? jobWeather(actor, {
          lat: data.address?.lat ?? null,
          lng: data.address?.lng ?? null,
          startsAt: data.job.startsAt,
          endsAt: data.job.endsAt,
        }).catch(() => null)
      : Promise.resolve(null),
  ]);
  const jobInvoice = can(actor, "invoices.view")
    ? await invoiceForJob(actor, id)
    : null;
  const seesProfit =
    can(actor, "dashboard.financials") || can(actor, "accounting.view");
  const [profit, categories] = await Promise.all([
    seesProfit ? jobProfit(actor, id) : Promise.resolve(null),
    seesProfit && can(actor, "expenses.create")
      ? listExpenseCategories(actor)
      : Promise.resolve(null),
  ]);
  const { job, customer, address } = data;
  const tz = actor.timezone;
  const e164 = toE164(customer.phone);
  const addr = address
    ? [
        address.line1,
        address.line2,
        address.city,
        address.province,
        address.postalCode,
      ]
        .filter(Boolean)
        .join(", ")
    : null;
  const isMine = data.assignees.some(
    (a) => a.userId === actor.userId && a.active,
  );
  const canStatus =
    can(actor, "jobs.edit") || (can(actor, "jobs.update_status") && isMine);
  // A time the customer asked for online, waiting for the business to answer.
  const request =
    job.onlineRequestStatus === "pending" &&
    job.status === "unscheduled" &&
    job.requestedStart &&
    job.arrivalWindowMinutes &&
    can(actor, "calendar.schedule")
      ? { start: job.requestedStart, minutes: job.arrivalWindowMinutes }
      : null;
  return (
    <div className="space-y-5">
      {sp.fromEstimate && (
        <Alert tone="success">
          Estimate accepted — here&apos;s the job. Schedule it when you&apos;re
          ready.
        </Alert>
      )}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <p className="text-[13px] text-muted-foreground">
            <Link href="/jobs" className="hover:underline">
              Jobs
            </Link>{" "}
            / #{job.number}
          </p>
          <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight">
            {job.title ?? "Job"}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <JobStatusBadge status={job.status} />
            {weather && <WxChip view={weather} small />}
            {data.showPrices && job.status === "completed" && (
              <PaymentBadge status={job.paymentStatus} />
            )}
            {job.estimateId && (
              <Link
                href={`/estimates/${job.estimateId}`}
                className="text-[12.5px] text-primary hover:underline"
              >
                From estimate
              </Link>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {can(actor, "jobs.create") && (job.status === "completed" || job.status === "cancelled") && (
            <Link
              href={`/jobs/new?customer=${job.customerId}&again=${job.id}`}
              className={buttonVariants({ variant: "secondary", size: "lg" })}
            >
              <CalendarPlus /> Book again
            </Link>
          )}
          {data.showPrices && job.status !== "cancelled" && (
            <CustomerLinkButton url={`${appUrl()}/p/job/${job.confirmationToken}`} />
          )}
          {(jobInvoice ||
            (can(actor, "invoices.create") && job.status !== "cancelled")) && (
            <JobInvoiceButton jobId={id} invoice={jobInvoice} />
          )}
          {canStatus && (
            <JobStatusActions
              jobId={id}
              status={job.status}
              canEdit={can(actor, "jobs.edit")}
              canDelete={can(actor, "jobs.delete")}
              history={can(actor, "audit.view")}
            />
          )}
        </div>
      </div>

      {request && (
        <Card className="border-primary/40">
          <CardBody className="space-y-3">
            <div>
              <p className="text-[13px] font-medium text-primary">Online booking request</p>
              <p className="mt-0.5 text-[16px] font-semibold">
                {customer.firstName ?? customer.displayName} asked for {windowSentence(request.start, request.minutes, tz)}
              </p>
              <p className="mt-0.5 text-[13.5px] text-muted-foreground">
                It&apos;s not on your calendar yet, and the time is held for them. They were told you&apos;ll reach out to confirm.
              </p>
            </div>
            <BookingRequestActions
              jobId={id}
              tz={tz}
              company={actor.organizationName}
              first={customer.firstName ?? ""}
              phone={e164}
              email={customer.email}
              requestedStart={request.start.toISOString()}
              windowMinutes={request.minutes}
            />
          </CardBody>
        </Card>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Card>
            <CardHeader title="Customer & location" />
            <CardBody className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  {can(actor, "customers.view") || can(actor, "customers.view_assigned") ? (
                    <Link
                      href={`/customers/${customer.id}`}
                      className="text-[15px] font-semibold hover:text-primary hover:underline"
                    >
                      {customer.displayName}
                    </Link>
                  ) : (
                    <p className="text-[15px] font-semibold">
                      {customer.displayName}
                    </p>
                  )}
                  {addr && (
                    <p className="text-[13.5px] text-muted-foreground">
                      {addr}
                    </p>
                  )}
                  {address?.accessNotes && (
                    <p className="mt-1 text-[13px] text-warning">
                      Access: {address.accessNotes}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {e164 && (
                    <>
                      <a
                        href={`tel:${e164}`}
                        className={buttonVariants({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        <Phone /> {formatPhone(customer.phone)}
                      </a>
                      <a
                        href={`sms:${e164}`}
                        className={buttonVariants({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        <MessageSquare /> Text
                      </a>
                    </>
                  )}
                  {addr && (
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}`}
                      target="_blank"
                      rel="noreferrer"
                      className={buttonVariants({
                        variant: "secondary",
                        size: "sm",
                      })}
                    >
                      <MapPin /> Directions
                    </a>
                  )}
                  {address?.lat != null &&
                    address?.lng != null &&
                    can(actor, "canvassing.view") && (
                      <Link
                        href={`/canvassing?lat=${address.lat}&lng=${address.lng}`}
                        className={buttonVariants({
                          variant: "secondary",
                          size: "sm",
                        })}
                        title="Open the door map around this house"
                      >
                        <DoorOpen /> Knock nearby
                      </Link>
                    )}
                </div>
              </div>
              {job.instructions && (
                <div className="rounded-md bg-info-soft p-3 text-[13.5px]">
                  <p className="font-medium">Instructions</p>
                  <p className="whitespace-pre-wrap">{job.instructions}</p>
                </div>
              )}
              {job.internalNotes && can(actor, "jobs.view") && (
                <div className="rounded-md bg-surface-2 p-3 text-[13.5px]">
                  <p className="font-medium">Internal notes</p>
                  <p className="whitespace-pre-wrap">{job.internalNotes}</p>
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Services"
              actions={
                editor &&
                job.status !== "completed" && (
                  <EditServicesButton
                    jobId={id}
                    services={editor.services}
                    defaultTaxBps={editor.defaultTaxBps}
                    initial={{
                      title: job.title ?? "",
                      addressId: job.addressId,
                      instructions: job.instructions ?? "",
                      internalNotes: job.internalNotes ?? "",
                      indicators: job.indicators,
                      salespersonId: job.salespersonId,
                      items: data.items.map((i) => ({
                        key: i.id,
                        serviceId: i.serviceId,
                        name: i.name,
                        description: i.description ?? "",
                        quantity: String(i.quantity),
                        price: centsToInput(i.unitPriceCents),
                        taxRateBps: i.taxRateBps,
                        durationMinutes: i.durationMinutes,
                        optional: false,
                        selected: true,
                      })),
                      discount: {
                        type: job.discountType,
                        value:
                          job.discountType === "amount"
                            ? centsToInput(job.discountValue)
                            : job.discountType === "percent"
                              ? String(job.discountValue / 100)
                              : "",
                      },
                    }}
                  />
                )
              }
            />
            <CardBody className="space-y-2">
              {data.items.map((i) => (
                <div
                  key={i.id}
                  className="flex items-start justify-between gap-3 border-b border-border/60 pb-2 text-[13.5px] last:border-0"
                >
                  <div className="flex items-start gap-2">
                    {i.serviceColor && (
                      <span
                        className="mt-1.5 size-2 rounded-full"
                        style={{ background: i.serviceColor }}
                      />
                    )}
                    <div>
                      <p className="font-medium">
                        {i.name}{" "}
                        {Number(i.quantity) !== 1 && (
                          <span className="text-muted-foreground">
                            × {i.quantity}
                          </span>
                        )}
                      </p>
                      {i.description && (
                        <p className="text-muted-foreground">{i.description}</p>
                      )}
                    </div>
                  </div>
                  {data.showPrices && (
                    <span className="tabular">
                      {formatMoney(i.lineTotalCents)}
                    </span>
                  )}
                </div>
              ))}
              {data.showPrices && (
                <div className="ml-auto w-full max-w-xs space-y-1 pt-2 text-[13.5px]">
                  <Row
                    label="Subtotal"
                    value={formatMoney(job.subtotalCents)}
                  />
                  {job.discountCents > 0 && (
                    <Row
                      label="Discount"
                      value={`−${formatMoney(job.discountCents)}`}
                    />
                  )}
                  <Row label="Tax" value={formatMoney(job.taxCents)} />
                  <div className="flex justify-between border-t border-border pt-1.5 text-[15px] font-semibold">
                    <span>Total</span>
                    <span className="tabular">
                      {formatMoney(job.totalCents)}
                    </span>
                  </div>
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Checklist" />
            <CardBody>
              <Checklist
                jobId={id}
                items={data.checklist.map((c) => ({
                  id: c.id,
                  label: c.label,
                  done: !!c.doneAt,
                }))}
                canEdit={canStatus}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Photos" />
            <CardBody>
              <JobPhotos
                jobId={id}
                canUpload={canStatus}
                canDeleteAny={can(actor, "jobs.edit")}
                photos={photos.map((p) => ({
                  id: p.id,
                  kind: p.kind,
                  filename: p.filename,
                  contentType: p.contentType,
                  createdAt: p.createdAt.toISOString(),
                  mine: p.uploadedBy === actor.userId,
                }))}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Notes" />
            <CardBody>
              <NotesPanel
                entityType="job"
                team={asTeam(opts.members, actor.userId)}
                entityId={id}
                path={`/jobs/${id}`}
                canEdit={canStatus}
                notes={notes.map((n) => ({
                  id: n.id,
                  body: n.body,
                  pinned: n.pinned,
                  createdAt: n.createdAt.toISOString(),
                  authorName: n.authorName,
                }))}
              />
            </CardBody>
          </Card>
        </div>

        <div className="space-y-5">
          <ScheduleCard
            job={{
              id,
              status: job.status,
              startsAt: job.startsAt?.toISOString() ?? null,
              endsAt: job.endsAt?.toISOString() ?? null,
              crewId: job.crewId,
            }}
            when={
              job.startsAt
                ? `${fmtTz(job.startsAt, tz, "EEEE, MMMM d")} · ${fmtTz(job.startsAt, tz, "h:mm a")}–${fmtTz(job.endsAt!, tz, "h:mm a")}`
                : null
            }
            initialLocal={job.startsAt ? isoToLocalInput(job.startsAt, tz) : ""}
            assignees={data.assignees
              .filter((a) => a.active)
              .map((a) => ({ userId: a.userId, name: a.name }))}
            crewName={data.crewName}
            members={opts.members}
            crews={opts.crews}
            tz={tz}
            interval={opts.interval}
            canSchedule={can(actor, "calendar.schedule")}
            weather={weather}
          />
          {profit && (
            <JobProfitCard
              jobId={id}
              data={{
                ...profit,
                expenses: profit.expenses.map((e) => ({
                  ...e,
                  incurredOn: String(e.incurredOn),
                })),
              }}
              categories={
                categories?.map((c) => ({ id: c.id, name: c.name })) ?? null
              }
              today={formatInTz(new Date(), tz, "yyyy-MM-dd")}
            />
          )}
          <Card>
            <CardHeader title="Crew" />
            <CardBody className="space-y-2">
              {data.assignees.filter((a) => a.active).length === 0 && (
                <p className="text-[13.5px] text-muted-foreground">
                  No one assigned yet.
                </p>
              )}
              {data.assignees
                .filter((a) => a.active)
                .map((a) => (
                  <div
                    key={a.userId}
                    className="flex items-center gap-2 text-[13.5px]"
                  >
                    <Avatar name={a.name} size={26} /> {a.name}
                  </div>
                ))}
              <Link
                href={`/print/jobs/${id}`}
                target="_blank"
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                <Printer /> Print job sheet
              </Link>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="History" />
            <CardBody>
              <ol className="space-y-2.5 border-l border-border pl-4">
                {data.history.map(({ h, byName }) => (
                  <li key={h.id} className="relative text-[13px]">
                    <span className="absolute -left-[21px] top-1 size-2.5 rounded-full border-2 border-surface bg-primary" />
                    <p className="font-medium">
                      {JOB_STATUS_LABEL[h.toStatus] ?? h.toStatus}
                    </p>
                    <p className="text-muted-foreground">
                      {fmtTz(h.at, tz, "MMM d, h:mm a")} · {byName ?? "System"}
                    </p>
                    {h.note && (
                      <p className="text-muted-foreground">
                        {h.note.startsWith("Moved from ")
                          ? `Moved from ${fmtTz(h.note.slice(11), tz, "MMM d, h:mm a")}`
                          : h.note}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}
