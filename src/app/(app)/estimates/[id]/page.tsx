import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { emailStatus } from "@/server/integrations/email";
import { getEstimate } from "@/server/domain/estimates";
import { getOrganization } from "@/server/domain/organizations";
import { DomainError } from "@/server/domain/_core/errors";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { EstimateStatusBadge } from "@/components/crm/status";
import { EstimateDocument } from "@/components/crm/estimate-document";
import { resolveDocStyle } from "@/lib/doc-style";
import { fmtTz } from "@/lib/tz-input";
import { EstimateActions } from "./estimate-actions";

export const metadata: Metadata = { title: "Estimate" };

export default async function EstimatePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("estimates.view");
  const { id } = await params;
  const e = await getEstimate(actor, id).catch((err) => {
    if (err instanceof DomainError && err.code === "NOT_FOUND") notFound();
    throw err;
  });
  const org = await getOrganization(actor);
  const est = e.estimate;
  const tz = actor.timezone;
  const timeline = [
    { label: "Created", at: est.createdAt, by: e.createdByName },
    { label: "Sent", at: est.sentAt },
    { label: "Viewed by customer", at: est.viewedAt },
    { label: "Accepted", at: est.acceptedAt, by: e.signature?.signerName },
    { label: "Declined", at: est.declinedAt, by: est.declineReason },
  ].filter((t) => t.at);
  const address = e.address ? [e.address.line1, e.address.city, e.address.province].filter(Boolean).join(", ") : e.lead ? [e.lead.addressLine1, e.lead.city].filter(Boolean).join(", ") : null;
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[13px] text-muted-foreground">
            <Link href="/estimates" className="hover:underline">
              Estimates
            </Link>{" "}
            /
          </p>
          <h1 className="mt-0.5 flex items-center gap-2 text-[22px] font-semibold tracking-tight">
            Estimate #{est.number} <EstimateStatusBadge status={est.status} />
          </h1>
          <p className="mt-1 text-[13.5px] text-muted-foreground">
            For{" "}
            {e.customer ? (
              <Link className="text-primary hover:underline" href={`/customers/${e.customer.id}`}>
                {e.customer.displayName}
              </Link>
            ) : e.lead ? (
              <Link className="text-primary hover:underline" href={`/leads/${e.lead.id}`}>
                {e.lead.displayName} (lead)
              </Link>
            ) : null}
          </p>
        </div>
        <EstimateActions
          emailConnected={(await emailStatus(actor.organizationId)).connected}
          estimate={{ id, status: est.status, publicUrl: e.publicUrl, recipientEmail: e.recipientEmail, jobId: est.jobId, optional: e.items.filter((i) => i.optional).map((i) => ({ id: i.id, name: i.name, selected: i.selected })) }}
          perms={{ send: can(actor, "estimates.send"), edit: can(actor, "estimates.edit"), create: can(actor, "estimates.create"), del: can(actor, "estimates.delete"), accept: can(actor, "jobs.create"), history: can(actor, "audit.view") }}
        />
      </div>
      {est.status === "accepted" && est.jobId && (
        <Alert tone="success">
          Accepted{e.signature ? ` and signed by ${e.signature.signerName}` : ""}. <Link className="text-primary hover:underline" href={`/jobs/${est.jobId}`}>Open the job</Link>.
        </Alert>
      )}
      <div className="grid gap-5 xl:grid-cols-[1fr_300px]">
        <EstimateDocument
          org={org}
          number={est.number}
          title={est.title}
          date={fmtTz(est.createdAt, tz, "MMMM d, yyyy")}
          validUntil={est.validUntil}
          recipient={{ name: e.recipientName, email: e.recipientEmail }}
          address={address}
          items={e.items.map((i) => ({ ...i, quantity: Number(i.quantity) }))}
          totals={{ subtotalCents: est.subtotalCents, discountCents: est.discountCents, taxCents: est.taxCents, totalCents: est.totalCents }}
          message={est.message}
          terms={est.terms}
          style={resolveDocStyle(org.settings.documents, org.branding?.primaryColor)}
        />
        <div className="space-y-5">
          <Card>
            <CardHeader title="Activity" />
            <CardBody>
              <ol className="space-y-3 border-l border-border pl-4">
                {timeline.map((t) => (
                  <li key={t.label} className="relative text-[13px]">
                    <span className="absolute -left-[21px] top-1 size-2.5 rounded-full border-2 border-surface bg-primary" />
                    <p className="font-medium">{t.label}</p>
                    <p className="text-muted-foreground">
                      {fmtTz(t.at!, tz, "MMM d, h:mm a")}
                      {t.by ? ` · ${t.by}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
          {e.signature && (
            <Card>
              <CardHeader title="Signature" />
              <CardBody className="space-y-1 text-[12.5px] text-muted-foreground">
                {e.signature.imageData && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={e.signature.imageData} alt={`Signature of ${e.signature.signerName}`} className="mb-2 h-20 rounded border border-border bg-white" />
                )}
                <p className="text-[13.5px] font-medium text-foreground">{e.signature.signerName}</p>
                <p>{fmtTz(e.signature.signedAt, tz, "MMM d, yyyy h:mm a")}</p>
                {e.signature.ip && <p>IP {e.signature.ip}</p>}
                <p className="break-all">Document fingerprint {e.signature.documentHash.slice(0, 16)}…</p>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
