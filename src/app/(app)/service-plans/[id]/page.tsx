import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getPlan } from "@/server/domain/plans";
import { DomainError } from "@/server/domain/_core/errors";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { AgreementText } from "@/components/crm/agreement-text";
import { JobStatusBadge } from "@/components/crm/status";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { FREQUENCY_LABEL, type Frequency } from "@/lib/plan-schedule";
import { PlanActions, SkipVisitButton } from "./plan-actions";
import { AgreementOptions } from "./agreement-options";
import { resolveOptions } from "@/server/domain/plans/agreement-options";
import { agreementKindFor } from "@/server/domain/plans/agreement-library";
import { overrideFor } from "@/lib/plan-pricing";
import { isPlatformOwner } from "@/server/domain/platform";
import { listEntityFiles } from "@/server/domain/files";
import { Avatar } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { formatPhone, toE164 } from "@/lib/phone";
import {
  CalendarPlus,
  FileDown,
  FileText,
  Mail,
  MessageSquare,
  Navigation,
  Phone,
  Receipt,
} from "lucide-react";
import { formatDayRange, formatDay } from "@/lib/dates";

export const metadata: Metadata = { title: "Service plan" };

const VISIT: Record<
  string,
  { label: string; tone: "neutral" | "info" | "success" | "warning" }
> = {
  upcoming: { label: "Upcoming", tone: "neutral" },
  job_created: { label: "Job created", tone: "info" },
  completed: { label: "Done", tone: "success" },
  skipped: { label: "Skipped", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export default async function PlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sent?: string; why?: string }>;
}) {
  const sp = await searchParams;
  const actor = await requirePagePermission("service_plans.view");
  const { id } = await params;
  const d = await getPlan(actor, id).catch((e) => {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const p = d.plan;
  const tz = actor.timezone;
  const agr = d.agreements[0];
  const done = d.visits.filter((v) => v.visit.status === "completed").length;
  const files = can(actor, "customers.view")
    ? await listEntityFiles(actor, "customer", d.customer.id).catch(() => [])
    : [];
  const pdf = files.find(
    (f) =>
      f.filename.startsWith("Signed agreement") &&
      f.filename.includes(`#${p.number}`),
  );
  const e164 = toE164(d.customer.phone);
  const addr = d.address
    ? [d.address.line1, d.address.city, d.address.province]
        .filter(Boolean)
        .join(", ")
    : null;
  const next = d.visits.find(
    (v) => v.visit.status === "upcoming" || v.visit.status === "job_created",
  );
  return (
    // On a wide screen the customer sits in a column beside the plan. On a phone the plan's title and actions come
    // first, then the customer's contact card, then the rest of the plan. The page scrolls inside the app shell, below
    // its header, so the sticky offset matches the page's top padding and the column lines up with the title.
    <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
      <aside className="space-y-4 lg:sticky lg:top-7 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:self-start">
        {/* The header above already names the customer on a phone. */}
        <Card className="p-5 text-center max-lg:hidden">
          <Avatar name={d.customer.displayName} size={64} className="mx-auto" />
          <Link
            href={`/customers/${d.customer.id}`}
            className="mt-3 block text-heading font-semibold hover:text-primary"
          >
            {d.customer.displayName}
          </Link>
          <p className="text-small text-muted-foreground">
            Customer since {fmtTz(d.customer.createdAt, tz, "MMM d, yyyy")}
          </p>
          <p className="mt-1 text-small font-medium text-primary">{p.name}</p>
        </Card>
        <Card className="divide-y divide-border text-body">
          <div className="flex items-center gap-2 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-caption text-muted-foreground">Mobile</p>
              <p className="truncate">
                {d.customer.phone ? formatPhone(d.customer.phone) : "Not set"}
              </p>
            </div>
            {e164 && (
              <>
                <a
                  href={`sms:${e164}`}
                  aria-label="Text"
                  className={buttonVariants({
                    variant: "secondary",
                    size: "icon",
                  })}
                >
                  <MessageSquare />
                </a>
                <a
                  href={`tel:${e164}`}
                  aria-label="Call"
                  className={buttonVariants({
                    variant: "secondary",
                    size: "icon",
                  })}
                >
                  <Phone />
                </a>
              </>
            )}
          </div>
          <div className="flex items-center gap-2 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-caption text-muted-foreground">Email</p>
              <p className="truncate">{d.customer.email ?? "Not set"}</p>
            </div>
            {d.customer.email && (
              <a
                href={`mailto:${d.customer.email}`}
                aria-label="Email"
                className={buttonVariants({
                  variant: "secondary",
                  size: "icon",
                })}
              >
                <Mail />
              </a>
            )}
          </div>
          <div className="flex items-center gap-2 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-caption text-muted-foreground">Address</p>
              <p className="truncate">{addr ?? "Not set"}</p>
            </div>
            {addr && (
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}`}
                target="_blank"
                rel="noreferrer"
                aria-label="Directions"
                className={buttonVariants({
                  variant: "secondary",
                  size: "icon",
                })}
              >
                <Navigation />
              </a>
            )}
          </div>
        </Card>
        <Card className="grid grid-cols-3 divide-x divide-border text-small font-medium">
          <Link
            href={`/jobs/new?customer=${d.customer.id}`}
            className="flex flex-col items-center gap-1 px-2 py-3 hover:bg-surface-2"
          >
            <CalendarPlus className="size-4" aria-hidden /> New job
          </Link>
          <Link
            href={`/estimates/new?customer=${d.customer.id}`}
            className="flex flex-col items-center gap-1 px-2 py-3 hover:bg-surface-2"
          >
            <FileText className="size-4" aria-hidden /> Estimate
          </Link>
          <Link
            href={`/invoices/new?customer=${d.customer.id}`}
            className="flex flex-col items-center gap-1 px-2 py-3 hover:bg-surface-2"
          >
            <Receipt className="size-4" aria-hidden /> Invoice
          </Link>
        </Card>
      </aside>
      <div className="min-w-0 space-y-5 max-lg:order-first lg:col-start-2 lg:row-start-1">
        {sp.sent === "1" && (
          <Alert tone="success">
            Agreement sent. Once they sign, the visits go on the schedule and
            the signed PDF lands in their files.
          </Alert>
        )}
        {sp.sent === "0" && (
          <Alert tone="warning">
            The plan was created, but the agreement wasn&apos;t emailed
            {sp.why ? `: ${sp.why}` : ""}. Copy the signing link below and text
            it to them.
          </Alert>
        )}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-small text-muted-foreground">
              <Link href="/service-plans" className="hover:underline">
                Service plans
              </Link>{" "}
              / #{p.number}
            </p>
            <h1 className="mt-0.5 text-page font-semibold tracking-tight">
              {p.name}
            </h1>
            <p className="mt-1 text-body text-muted-foreground">
              <Link
                href={`/customers/${d.customer.id}`}
                className="text-primary hover:underline"
              >
                {d.customer.displayName}
              </Link>
              {d.address &&
                ` · ${[d.address.line1, d.address.city].filter(Boolean).join(", ")}`}
            </p>
          </div>
          <PlanActions
            plan={{
              id,
              status: p.status,
              publicUrl: p.status === "draft" ? null : d.publicUrl,
              customerId: d.customer.id,
            }}
            perms={{
              noAgreement: await isPlatformOwner(actor),
              edit: can(actor, "service_plans.edit"),
              cancel: can(actor, "service_plans.cancel"),
              create: can(actor, "service_plans.create"),
            }}
          />
        </div>
      </div>
      <div className="min-w-0 space-y-5 lg:col-start-2 lg:row-start-2">
        {p.status === "pending_signature" && (
          <Alert tone="info">
            Waiting for {d.customer.displayName} to sign. Visits and jobs are
            created once it&apos;s signed.
          </Alert>
        )}
        {p.status === "cancelled" && (
          <Alert tone="warning">
            Cancelled{" "}
            {p.cancelledAt ? fmtTz(p.cancelledAt, tz, "MMM d, yyyy") : ""}:{" "}
            {p.cancelReason}
          </Alert>
        )}
        {p.renewedToId && (
          <Alert tone="success">
            Renewed:{" "}
            <Link
              className="text-primary hover:underline"
              href={`/service-plans/${p.renewedToId}`}
            >
              open the current term
            </Link>
            .
          </Alert>
        )}
        {p.renewedFromId && (
          <p className="text-small text-muted-foreground">
            Renewal of{" "}
            <Link
              className="text-primary hover:underline"
              href={`/service-plans/${p.renewedFromId}`}
            >
              the previous term
            </Link>
            .
          </p>
        )}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat
            label="Per visit"
            value={formatMoney(p.perVisitSubtotalCents)}
            sub={`+ ${formatMoney(p.perVisitTaxCents)} tax`}
          />
          <Stat
            label="Frequency"
            value={
              p.frequency === "custom"
                ? `Every ${p.customEvery} ${p.customUnit}`
                : FREQUENCY_LABEL[p.frequency as Frequency]
            }
            sub={`${p.termMonths}-month term`}
          />
          <Stat
            label="Contract value"
            value={formatMoney(p.contractValueCents)}
            sub={`${p.visitsPerTerm} visits`}
          />
          <Stat
            label="Annual value"
            value={formatMoney(d.annualCents)}
            sub={
              p.billing === "upfront" ? "Billed up front" : "Billed per visit"
            }
          />
          <Stat
            label="Next visit"
            value={next ? formatDay(next.visit.dueOn) : "—"}
            sub={`Term ${formatDayRange(p.startDate, p.endDate)}${p.autoRenew ? ", renews itself" : ""}`}
          />
        </div>
        <div className="grid gap-5 xl:grid-cols-3">
          <div className="space-y-5 xl:col-span-2">
            {["draft", "pending_signature"].includes(p.status) && (
              <AgreementOptions
                planId={id}
                initial={resolveOptions(agreementKindFor(p.frequency), p.agreementOptions)}
                editable={can(actor, "service_plans.edit")}
                hasSentAgreement={p.status === "pending_signature"}
              />
            )}
            <Card>
              <CardHeader
                title={`Visits · ${done} of ${d.visits.length || p.visitsPerTerm} done`}
                description="Jobs are created automatically about 30 days before each visit is due."
              />
              {d.visits.length === 0 ? (
                <CardBody className="text-body text-muted-foreground">
                  Visits are scheduled once the agreement is signed.
                </CardBody>
              ) : (
                <Table>
                  <THead>
                    <TR>
                      <TH className="hidden sm:table-cell">#</TH>
                      <TH className="pl-5 sm:pl-3">Due</TH>
                      <TH className="text-right">Price</TH>
                      <TH>Status</TH>
                      <TH className="hidden sm:table-cell">Job</TH>
                      <TH className="w-16 sm:w-20" />
                    </TR>
                  </THead>
                  <TBody>
                    {d.visits.map(
                      ({ visit: v, jobStatus, jobNumber, jobStartsAt }) => (
                        <TR key={v.id}>
                          <TD className="hidden tabular text-muted-foreground sm:table-cell">
                            {v.visitNumber}
                          </TD>
                          <TD className="whitespace-nowrap pl-5 sm:pl-3">
                            {formatDay(v.dueOn)}
                            {/* On a phone the job sits under its due date instead of in a column of its own. */}
                            {v.jobId && (
                              <Link
                                href={`/jobs/${v.jobId}`}
                                className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-small text-primary hover:underline sm:hidden"
                              >
                                Job #{jobNumber}
                                {jobStatus && <JobStatusBadge status={jobStatus} />}
                              </Link>
                            )}
                          </TD>
                          <TD className="whitespace-nowrap text-right tabular">
                            {formatMoney(overrideFor(p.visitPrices, v.visitNumber) ?? p.perVisitSubtotalCents)}
                            {overrideFor(p.visitPrices, v.visitNumber) != null && (
                              <span className="block text-caption text-subtle-foreground">own price</span>
                            )}
                          </TD>
                          <TD>
                            <Badge tone={VISIT[v.status].tone}>
                              {VISIT[v.status].label}
                            </Badge>
                          </TD>
                          <TD className="hidden sm:table-cell">
                            {v.jobId ? (
                              <Link
                                href={`/jobs/${v.jobId}`}
                                className="flex items-center gap-1.5 text-primary hover:underline"
                              >
                                #{jobNumber}{" "}
                                {jobStatus && (
                                  <JobStatusBadge status={jobStatus} />
                                )}
                                {jobStartsAt && (
                                  <span className="text-caption text-muted-foreground">
                                    {fmtTz(jobStartsAt, tz, "MMM d")}
                                  </span>
                                )}
                              </Link>
                            ) : (
                              "—"
                            )}
                          </TD>
                          <TD>
                            {v.status === "upcoming" &&
                              can(actor, "service_plans.edit") &&
                              p.status === "active" && (
                                <SkipVisitButton planId={id} visitId={v.id} />
                              )}
                          </TD>
                        </TR>
                      ),
                    )}
                  </TBody>
                </Table>
              )}
            </Card>
            {agr && (
              <Card>
                <CardHeader
                  title="Agreement"
                  description={
                    agr.agreement.status === "signed"
                      ? agr.agreement.signedOffline
                        ? "Signed on paper"
                        : `Signed online by ${agr.signerName}`
                      : agr.agreement.status === "void"
                        ? "Voided"
                        : "Waiting for signature"
                  }
                />
                <CardBody>
                  <AgreementText body={agr.agreement.renderedBody} />
                  {agr.signatureImage && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={agr.signatureImage}
                      alt={`Signature of ${agr.signerName}`}
                      className="mt-4 h-20 rounded border border-border bg-white"
                    />
                  )}
                  {agr.agreement.signedAt && (
                    <p className="mt-2 text-caption text-muted-foreground">
                      Signed{" "}
                      {fmtTz(agr.agreement.signedAt, tz, "MMM d, yyyy h:mm a")}{" "}
                      · fingerprint {agr.agreement.bodyHash.slice(0, 16)}…
                    </p>
                  )}
                  {pdf && (
                    <a
                      href={`/api/files/${pdf.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className={buttonVariants({
                        variant: "secondary",
                        size: "sm",
                        className: "mt-3",
                      })}
                    >
                      <FileDown /> Signed copy (PDF)
                    </a>
                  )}
                </CardBody>
              </Card>
            )}
          </div>
          <Card className="h-fit">
            <CardHeader title="Services each visit" />
            <CardBody className="space-y-2 text-body">
              {d.items.map((i) => (
                <div key={i.id} className="flex justify-between">
                  <span>
                    {i.name}
                    {Number(i.quantity) !== 1 && (
                      <span className="text-muted-foreground">
                        {" "}
                        × {i.quantity}
                      </span>
                    )}
                  </span>
                  <span className="tabular">
                    {formatMoney(
                      Math.round(Number(i.quantity) * i.unitPriceCents),
                    )}
                  </span>
                </div>
              ))}
              {(p.discountPercent > 0 || p.discountAmountCents > 0) && (
                <p className="text-muted-foreground">
                  Plan discount: {p.discountType === "amount" ? `${formatMoney(p.discountAmountCents)} off each visit` : `${p.discountPercent}%`}
                </p>
              )}
              {p.notes && (
                <p className="whitespace-pre-wrap border-t border-border pt-2 text-muted-foreground">
                  {p.notes}
                </p>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <Card className="px-4 py-3">
      <p className="text-caption font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-title font-semibold tabular">{value}</p>
      <p className="text-caption text-subtle-foreground">{sub}</p>
    </Card>
  );
}
