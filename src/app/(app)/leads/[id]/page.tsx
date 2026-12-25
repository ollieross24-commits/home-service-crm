import { taskWords } from "@/lib/repeats";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mail, MessageSquare, Phone } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getLead, listLeadSources, listStages } from "@/server/domain/leads";
import { listNotes, listEntityTasks } from "@/server/domain/notes";
import { assignableMembers } from "@/server/domain/jobs";
import { listServices } from "@/server/domain/pricebook";
import { listEntityFiles } from "@/server/domain/files";
import { DomainError } from "@/server/domain/_core/errors";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { asTeam } from "@/lib/mentions";
import { NotesPanel, TasksPanel } from "@/components/crm/notes-tasks";
import { formatMoney } from "@/lib/money";
import { formatPhone, toE164 } from "@/lib/phone";
import { fmtTz } from "@/lib/tz-input";
import { LeadActions } from "./lead-actions";

export const metadata: Metadata = { title: "Lead" };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("leads.view");
  const { id } = await params;
  const data = await getLead(actor, id).catch((e) => {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const [stages, sources, members, services, notes, tasks, files] = await Promise.all([
    listStages(actor),
    listLeadSources(actor, true),
    assignableMembers(actor),
    listServices(actor),
    listNotes(actor, "lead", id),
    listEntityTasks(actor, "lead", id),
    listEntityFiles(actor, "lead", id),
  ]);
  const photos = files.filter((f) => f.contentType.startsWith("image/"));
  const l = data.lead;
  const e164 = toE164(l.phone);
  const tz = actor.timezone;
  const path = `/leads/${id}`;
  const mapQ = encodeURIComponent([l.addressLine1, l.city, l.province].filter(Boolean).join(", "));
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-small text-muted-foreground">
            <Link href="/leads" className="hover:underline">
              Leads
            </Link>
          </p>
          <h1 className="mt-0.5 text-page font-semibold tracking-tight">{l.displayName}</h1>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <Badge tone={data.stageKind === "won" ? "success" : data.stageKind === "lost" ? "neutral" : "primary"}>{data.stageName}</Badge>
            {data.sourceName && <Badge>Source: {data.sourceName}</Badge>}
            {l.estimatedValueCents ? <Badge tone="success">{formatMoney(l.estimatedValueCents)}</Badge> : null}
            {l.utmCampaign && <Badge tone="info">Campaign: {l.utmCampaign}</Badge>}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {e164 && (
              <>
                <a href={`tel:${e164}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                  <Phone /> {formatPhone(l.phone)}
                </a>
                <a href={`sms:${e164}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                  <MessageSquare /> Text
                </a>
              </>
            )}
            {l.email && (
              <a href={`mailto:${l.email}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                <Mail /> {l.email}
              </a>
            )}
          </div>
        </div>
        <LeadActions
          lead={{
            id: l.id,
            customerId: l.customerId,
            stageId: l.stageId,
            form: {
              id: l.id,
              firstName: l.firstName,
              lastName: l.lastName,
              companyName: l.companyName,
              email: l.email,
              phone: l.phone,
              addressLine1: l.addressLine1,
              city: l.city,
              province: l.province,
              postalCode: l.postalCode,
              lat: l.lat,
              lng: l.lng,
              sourceId: l.sourceId,
              ownerId: l.ownerId,
              estimatedValueCents: l.estimatedValueCents,
              servicesInterested: l.servicesInterested,
              message: l.message,
            },
          }}
          opts={{
            sources: sources.map((s) => ({ id: s.id, name: s.name })),
            stages: stages.map((s) => ({ id: s.id, name: s.name })),
            members: members.map((m) => ({ userId: m.userId, name: m.name })),
            services: services.map((s) => ({ id: s.id, name: s.name })),
          }}
          perms={{ edit: can(actor, "leads.edit"), convert: can(actor, "customers.create"), estimate: can(actor, "estimates.create"), del: can(actor, "leads.delete"), history: can(actor, "audit.view") }}
        />
      </div>

      {data.duplicates.length > 0 && (
        <Alert tone="warning" title="Possible duplicate">
          {data.duplicates.map((d) => (
            <p key={d.id}>
              {d.reason} as {d.kind}{" "}
              <Link className="text-primary hover:underline" href={d.kind === "customer" ? `/customers/${d.id}` : `/leads/${d.id}`}>
                {d.name}
              </Link>
            </p>
          ))}
        </Alert>
      )}
      {l.customerId && (
        <Alert tone="success">
          Converted to a customer:{" "}
          <Link className="text-primary hover:underline" href={`/customers/${l.customerId}`}>
            open customer
          </Link>
          .
        </Alert>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Card>
            <CardHeader title="Details" />
            <CardBody className="grid gap-x-8 gap-y-2 text-body sm:grid-cols-2">
              <D label="Address" value={[l.addressLine1, l.city, l.province, l.postalCode].filter(Boolean).join(", ") || "—"} extra={l.addressLine1 ? <a className="text-primary hover:underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${mapQ}`}>Map</a> : null} />
              <D label="Owner" value={data.ownerName ?? "—"} />
              <D label="Interested in" value={l.servicesInterested.join(", ") || "—"} />
              {l.heardAbout && <D label="Heard about you from" value={l.heardAbout} />}
              <D label="Created" value={fmtTz(l.createdAt, tz, "MMM d, yyyy h:mm a")} />
              <D label="Last contacted" value={l.lastContactedAt ? fmtTz(l.lastContactedAt, tz, "MMM d, yyyy h:mm a") : "Never"} />
              {l.lostReason && <D label="Lost reason" value={l.lostReason} />}
              {l.message && (
                <div className="sm:col-span-2">
                  <p className="text-muted-foreground">Notes</p>
                  <p className="whitespace-pre-wrap">{l.message}</p>
                </div>
              )}
            </CardBody>
          </Card>
          {photos.length > 0 && (
            <Card>
              <CardHeader title={`Photos · ${photos.length}`} description="Sent with their request. Tap one to see it full size." />
              <CardBody>
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                  {photos.map((f, i) => (
                    <li key={f.id}>
                      <a href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-lg border border-border bg-surface-2 hover:opacity-90">
                        {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
                        <img src={`/api/files/${f.id}`} alt={`Photo ${i + 1} from ${l.displayName}`} loading="lazy" className="size-full object-cover" />
                      </a>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          )}
          <Card>
            <CardHeader title="Notes" />
            <CardBody>
              <NotesPanel team={asTeam(members, actor.userId)} entityType="lead" entityId={id} path={path} canEdit={can(actor, "leads.edit")} notes={notes.map((n) => ({ id: n.id, body: n.body, pinned: n.pinned, createdAt: n.createdAt.toISOString(), authorName: n.authorName }))} />
            </CardBody>
          </Card>
        </div>
        <Card>
          <CardHeader title="Follow-ups" />
          <CardBody>
            <TasksPanel
              entityType="lead"
              entityId={id}
              path={path}
              members={members.map((m) => ({ userId: m.userId, name: m.name }))}
              tasks={tasks.map((t) => ({ id: t.task.id, title: t.task.title, dueAt: t.task.dueAt?.toISOString() ?? null, completedAt: t.task.completedAt?.toISOString() ?? null, assigneeName: t.assigneeName, repeat: taskWords(t.task.repeat) }))}
            />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function D({ label, value, extra }: { label: string; value: string; extra?: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-border/60 py-1">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">
        {value} {extra}
      </span>
    </div>
  );
}
