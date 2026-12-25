import { taskWords } from "@/lib/repeats";
import type { Metadata } from "next";
import { listVehicles } from "@/server/domain/detailing";
import { SIZE_LABEL, vehicleName, type VehicleSize } from "@/lib/detailing";
import { HubLinkButton } from "./hub-link";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CalendarPlus, Mail, MessageSquare, Phone } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getCustomerProfile } from "@/server/domain/customers";
import { listLeadSources } from "@/server/domain/leads";
import { listCustomFields } from "@/server/domain/custom-fields";
import { listNotes, listEntityTasks } from "@/server/domain/notes";
import { assignableMembers } from "@/server/domain/jobs";
import { customerRebook } from "@/server/domain/rebook";
import { DomainError } from "@/server/domain/_core/errors";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { EstimateStatusBadge, JobStatusBadge, PaymentBadge } from "@/components/crm/status";
import { asTeam } from "@/lib/mentions";
import { NotesPanel, TasksPanel } from "@/components/crm/notes-tasks";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { formatPhone, toE164 } from "@/lib/phone";
import { fmtTz } from "@/lib/tz-input";
import { rebookWords } from "@/lib/rebook";
import { EmailProblem } from "@/components/crm/email-problem";
import { retryCustomerEmailAction } from "../actions";
import { CustomerActions, AddressList, ShowInDueButton } from "./customer-client";
import { ReferralCardsPanel } from "@/components/referral-cards/cards-panel";
import { customerReferralCards } from "@/server/domain/referrals/cards";
import { formatDay } from "@/lib/dates";
import { codeWords } from "@/lib/code-words";

export const metadata: Metadata = { title: "Customer" };

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ merged?: string }> }) {
  const actor = await requirePagePermission(["customers.view", "customers.view_assigned"]);
  const { id } = await params;
  const sp = await searchParams;
  const result = await getCustomerProfile(actor, id).catch((e) => {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  if (result.mergedIntoId !== null) redirect(`/customers/${result.mergedIntoId}`);
  const data = result;
  const [sources, fields, notes, tasks, members, rebook] = await Promise.all([
    listLeadSources(actor, true),
    listCustomFields(actor, "customer"),
    listNotes(actor, "customer", id),
    listEntityTasks(actor, "customer", id),
    assignableMembers(actor),
    customerRebook(actor, id),
  ]);
  const cards = can(actor, "customers.view") ? await customerReferralCards(actor, id) : null;
  const c = data.customer;
  const tz = actor.timezone;
  const vehicles = actor.industries?.includes("car_detailing") ? await listVehicles(actor, { customerId: id }) : null;
  const path = `/customers/${id}`;
  const upcoming = data.jobs.filter((j) => ["scheduled", "rescheduled", "en_route", "started", "unscheduled"].includes(j.status));
  const e164 = toE164(c.phone);
  const next = rebook ? rebookWords(rebook, { tz }) : null;

  return (
    <div className="space-y-5">
      {sp.merged && <Alert tone="success">Customers merged. All jobs, estimates, addresses and notes are now on this record.</Alert>}
      {c.archivedAt && <Alert tone="warning">This customer is archived. They don&apos;t appear in lists or searches.</Alert>}
      {data.emailProblem && <EmailProblem problem={data.emailProblem} retry={can(actor, "customers.edit") ? retryCustomerEmailAction.bind(null, id) : undefined} />}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <p className="text-small text-muted-foreground">
            <Link href="/customers" className="hover:underline">
              Customers
            </Link>
          </p>
          <h1 className="mt-0.5 text-page font-semibold tracking-tight">{c.displayName}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge tone={c.type === "commercial" ? "info" : "neutral"}>{c.type === "commercial" ? "Commercial" : "Residential"}</Badge>
            {data.sourceName && <Badge>Source: {data.sourceName}</Badge>}
            {c.tags.map((t) => (
              <Badge key={t} tone="primary">
                {t}
              </Badge>
            ))}
            {c.cardOnFile && <Badge tone="success">Card on file</Badge>}
          </div>
          {rebook && next && (
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-small">
              <Badge tone={next.tone}>{next.label}</Badge>
              <span className="text-muted-foreground">{next.detail}</span>
              {next.action === "book" && can(actor, "jobs.create") && (
                <Link href={`/jobs/new?customer=${c.id}&again=${rebook.lastJobId}`} className="-my-1 inline-flex items-center gap-1 py-1 font-medium text-primary hover:underline">
                  <CalendarPlus className="size-3.5" /> Book again
                </Link>
              )}
              {next.action === "open" && rebook.next && (
                <Link href={`/jobs/${rebook.next.jobId}`} className="-my-1 py-1 font-medium text-primary hover:underline">
                  Open the job
                </Link>
              )}
              {next.action === "show" && can(actor, "customers.edit") && <ShowInDueButton customerId={c.id} />}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {e164 && (
              <>
                <a href={`tel:${e164}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                  <Phone /> {formatPhone(c.phone)}
                </a>
                {can(actor, "inbox.send") ? (
                  <Link href={`/inbox/new?customer=${c.id}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                    <MessageSquare /> Text{!c.smsOptIn && " (opted out)"}
                  </Link>
                ) : (
                  <a href={`sms:${e164}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                    <MessageSquare /> Text
                  </a>
                )}
              </>
            )}
            {c.email && (
              <a href={`mailto:${c.email}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                <Mail /> {c.email}
              </a>
            )}
            <HubLinkButton customerId={c.id} />
          </div>
        </div>
        <CustomerActions
          customer={{
            id: c.id,
            displayName: c.displayName,
            archived: !!c.archivedAt,
            form: {
              id: c.id,
              type: c.type,
              firstName: c.firstName,
              lastName: c.lastName,
              companyName: c.companyName,
              email: c.email,
              phone: c.phone,
              altPhone: c.altPhone,
              tags: c.tags,
              leadSourceId: c.leadSourceId,
              smsOptIn: c.smsOptIn,
              emailOptIn: c.emailOptIn,
              marketingConsentAt: c.marketingConsentAt?.toISOString() ?? null,
              customFields: c.customFields as Record<string, unknown>,
            },
          }}
          sources={sources.map((s) => ({ id: s.id, name: s.name }))}
          customFields={fields.map((f) => ({ key: f.key, label: f.label, type: f.type, options: f.options, required: f.required }))}
          perms={{ edit: can(actor, "customers.edit"), archive: can(actor, "customers.delete"), merge: can(actor, "customers.merge"), estimate: can(actor, "estimates.create"), job: can(actor, "jobs.create"), history: can(actor, "audit.view") }}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Lifetime revenue" value={formatMoney(data.stats.completedRevenueCents)} hint="Completed jobs, before tax" />
        <Stat label="Completed jobs" value={String(data.stats.completedJobs)} />
        <Stat label="Balance owing" value={formatMoney(data.stats.outstandingCents)} hint={data.stats.lastPaymentAt ? `Last payment ${fmtTz(data.stats.lastPaymentAt, tz, "MMM d, yyyy")}` : "No payments yet"} />
        <Stat label="Customer since" value={fmtTz(c.createdAt, tz, "MMM yyyy")} hint={data.stats.lastJobAt ? `Last service ${fmtTz(data.stats.lastJobAt, tz, "MMM d, yyyy")}` : "No completed jobs yet"} />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          {vehicles && (
            <Card>
              <CardHeader
                title="Vehicles"
                actions={
                  <Link href={`/detailing?customer=${id}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
                    {can(actor, "customers.edit") ? "Add or quote" : "Open"}
                  </Link>
                }
              />
              <CardBody className="text-body">
                {vehicles.length === 0 ? (
                  <span className="text-muted-foreground">No vehicles yet.</span>
                ) : (
                  <ul className="space-y-1">
                    {vehicles.map((v) => (
                      <li key={v.vehicle.id}>
                        <span className="font-medium">{vehicleName(v.vehicle)}</span> <span className="text-muted-foreground">· {SIZE_LABEL[v.vehicle.size as VehicleSize] ?? v.vehicle.size}{v.vehicle.plate ? ` · ${v.vehicle.plate}` : ""}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
          )}
          <Card>
            <CardHeader
              title="Jobs"
              actions={
                can(actor, "jobs.create") && (
                  <Link href={`/jobs/new?customer=${id}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
                    New job
                  </Link>
                )
              }
            />
            {data.jobs.length === 0 ? (
              <CardBody className="text-body text-muted-foreground">No jobs yet.</CardBody>
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH className="hidden sm:table-cell">#</TH>
                    <TH className="pl-5 sm:pl-3">Job</TH>
                    <TH className="hidden sm:table-cell">When</TH>
                    <TH className="hidden sm:table-cell">Status</TH>
                    <TH className="text-right">Total</TH>
                  </TR>
                </THead>
                <TBody>
                  {[...upcoming, ...data.jobs.filter((j) => !upcoming.includes(j))].slice(0, 25).map((j) => (
                    <TR key={j.id}>
                      <TD className="hidden tabular text-muted-foreground sm:table-cell">{j.number}</TD>
                      <TD className="pl-5 sm:pl-3">
                        <Link href={`/jobs/${j.id}`} className="font-medium hover:text-primary hover:underline">
                          {j.title ?? "Job"}
                        </Link>
                        {/* On a phone the number, time and status sit under the title instead of in columns. */}
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted-foreground sm:hidden">
                          <span className="tabular">#{j.number}</span>
                          <span className="whitespace-nowrap">{j.startsAt ? fmtTz(j.startsAt, tz, "EEE MMM d, h:mm a") : "Not scheduled"}</span>
                          <JobStatusBadge status={j.status} />
                          {j.status === "completed" && <PaymentBadge status={j.paymentStatus} />}
                        </div>
                      </TD>
                      <TD className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">{j.startsAt ? fmtTz(j.startsAt, tz, "EEE MMM d, h:mm a") : "Not scheduled"}</TD>
                      <TD className="hidden sm:table-cell">
                        <div className="flex gap-1">
                          <JobStatusBadge status={j.status} />
                          {j.status === "completed" && <PaymentBadge status={j.paymentStatus} />}
                        </div>
                      </TD>
                      <TD className="text-right tabular">{formatMoney(j.totalCents)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Estimates"
              actions={
                can(actor, "estimates.create") && (
                  <Link href={`/estimates/new?customer=${id}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
                    New estimate
                  </Link>
                )
              }
            />
            {data.estimates.length === 0 ? (
              <CardBody className="text-body text-muted-foreground">No estimates yet.</CardBody>
            ) : (
              <Table>
                <TBody>
                  {data.estimates.map((e) => (
                    <TR key={e.id}>
                      <TD className="hidden tabular text-muted-foreground sm:table-cell">#{e.number}</TD>
                      <TD className="pl-5 sm:pl-3">
                        <Link href={`/estimates/${e.id}`} className="font-medium hover:text-primary hover:underline">
                          {e.title ?? "Estimate"}
                        </Link>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted-foreground sm:hidden">
                          <span className="tabular">#{e.number}</span>
                          <span className="whitespace-nowrap">{fmtTz(e.createdAt, tz, "MMM d, yyyy")}</span>
                          <EstimateStatusBadge status={e.status} />
                        </div>
                      </TD>
                      <TD className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">{fmtTz(e.createdAt, tz, "MMM d, yyyy")}</TD>
                      <TD className="hidden sm:table-cell">
                        <EstimateStatusBadge status={e.status} />
                      </TD>
                      <TD className="text-right tabular">{formatMoney(e.totalCents)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>

          <Card>
            <CardHeader title="Notes" />
            <CardBody>
              <NotesPanel
                entityType="customer"
                team={asTeam(members, actor.userId)}
                entityId={id}
                path={path}
                canEdit={can(actor, "customers.edit")}
                notes={notes.map((n) => ({ id: n.id, body: n.body, pinned: n.pinned, createdAt: n.createdAt.toISOString(), authorName: n.authorName }))}
              />
            </CardBody>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader
              title="Service plans"
              actions={
                can(actor, "service_plans.create") && (
                  <Link href={`/service-plans/new?customer=${id}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
                    New plan
                  </Link>
                )
              }
            />
            <CardBody className="space-y-2">
              {data.plans.length === 0 && <p className="text-body text-muted-foreground">No maintenance plan.</p>}
              {data.plans.map((pl) => (
                <Link key={pl.id} href={`/service-plans/${pl.id}`} className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-body hover:bg-surface-2">
                  <span>
                    {pl.name}
                    <span className="block text-caption text-muted-foreground">Until {formatDay(pl.endDate)} · {formatMoney(pl.contractValueCents)}</span>
                  </span>
                  <Badge tone={pl.status === "active" ? "success" : "neutral"}>{codeWords(pl.status)}</Badge>
                </Link>
              ))}
            </CardBody>
          </Card>
          {cards?.enabled && (
            <ReferralCardsPanel
              customerId={id}
              canEdit={can(actor, "customers.edit")}
              canUndo={can(actor, "payments.refund")}
              progress={cards.progress}
              cards={cards.rows.map((r) => ({ id: r.id, slot: r.slot, code: r.code, status: r.status, usedAs: r.usedAs, usedAt: r.usedAt ? r.usedAt.toISOString() : null, usedByName: r.usedByName, invoiceId: r.usedInvoiceId, invoiceNumber: r.invoiceNumber, givenTo: r.givenTo, amountCents: r.amountCents, currency: r.currency, counted: r.counted }))}
            />
          )}
          <Card>
            <CardHeader title="Addresses" />
            <CardBody>
              <AddressList customerId={id} canEdit={can(actor, "customers.edit")} addresses={data.addresses.map((a) => ({ id: a.id, label: a.label, line1: a.line1, line2: a.line2, city: a.city, province: a.province, postalCode: a.postalCode, accessNotes: a.accessNotes, isPrimary: a.isPrimary, lat: a.lat, lng: a.lng }))} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Tasks" />
            <CardBody>
              <TasksPanel
                entityType="customer"
                entityId={id}
                path={path}
                members={members.map((m) => ({ userId: m.userId, name: m.name }))}
                tasks={tasks.map((t) => ({ id: t.task.id, title: t.task.title, dueAt: t.task.dueAt?.toISOString() ?? null, completedAt: t.task.completedAt?.toISOString() ?? null, assigneeName: t.assigneeName, repeat: taskWords(t.task.repeat) }))}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Details" />
            <CardBody className="space-y-2 text-body">
              <Detail label="Alternate phone" value={c.altPhone ? formatPhone(c.altPhone) : "—"} />
              <Detail label="Appointment texts" value={c.smsOptIn ? "Yes" : "No"} />
              <Detail label="Job emails" value={c.emailOptIn ? "Yes" : "No"} />
              <Detail label="Marketing consent" value={c.marketingConsentAt ? `Yes · ${fmtTz(c.marketingConsentAt, tz, "MMM d, yyyy")}` : "No"} />
              {c.heardAbout && <Detail label="Heard about you from" value={c.heardAbout} />}
              {data.referredBy && <Detail label="Referred by" value={<Link className="text-primary hover:underline" href={`/customers/${data.referredBy.id}`}>{data.referredBy.name}</Link>} />}
              {fields.map((f) => (
                <Detail key={f.key} label={f.label} value={formatCustom((c.customFields as Record<string, unknown>)[f.key])} />
              ))}
              <Detail label="Upcoming jobs" value={String(data.stats.upcomingJobs)} />
              <Detail label="Total paid" value={formatMoney(data.stats.paidCents)} />
              <p className="pt-2 text-caption text-subtle-foreground">
                <Link className="text-primary hover:underline" href={`/invoices?q=${encodeURIComponent(c.displayName)}`}>See invoices</Link>. Conversations appear here once the inbox is live.
              </p>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}

function formatCustom(v: unknown) {
  if (v === undefined || v === null || v === "") return "—";
  if (v === true) return "Yes";
  if (v === false) return "No";
  return String(v);
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-caption font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-page font-semibold tabular">{value}</p>
      {hint && <p className="text-caption text-subtle-foreground">{hint}</p>}
    </Card>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">{value}</span>
    </div>
  );
}
