"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PhoneCall, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/misc";
import { Badge, Dot } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Select } from "@/components/ui/input";
import { formatInTz } from "@/lib/dates";
import type { Teammate } from "@/lib/mentions";
import { useRun } from "@/lib/use-run";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { STAGE_INFO, localTimeLabel, type Stage } from "@/lib/outbound";
import { deleteProspectAction, setDncAction, setOwnerAction, updateProspectAction, type ProspectForm } from "../../actions";
import { DealDialog, type DealLite, type PipelineLite } from "../../deal-dialog";
import { LogPanel } from "../../log-panel";
import type { FieldDef } from "../../rule-rows";
import { ProspectFields } from "../prospect-tools";
import type { Extras, Template } from "../../message-fields";
import { FilesCard, type ProspectFile } from "./files-card";
import type { AddressProblem } from "@/lib/email-problems";
import { PeopleCard, type Person } from "./people-card";
import { ClientPageCard, type ClientPageInfo } from "./client-page-card";
import { MeetingsCard } from "./meetings-card";
import { PaymentsCard, type Till } from "./payments-card";
import type { RequestLite } from "../../pay-request";
import { ProposalsCard, type ProspectProposal } from "./proposals-card";
import { ReportCard, type ProspectReport } from "./report-card";
import { WorkflowsCard, type ProspectRun } from "./workflows-card";
import { MessagesCard, type Line } from "./messages-card";
import { Consent, OwnFields, Tags, Todos } from "./side-panels";
import { Timeline, type Item } from "./timeline";

type P = ProspectForm & { id: string; ownerId: string | null; stage: string; dnc: boolean; attempts: number; lostReason: string | null; nextCallAt: string | null; tags: string[]; score: number; custom: Record<string, unknown>; consentBasis: string; consentNote: string; consentAt: string; dndEmail: boolean; dndSms: boolean };
type Named = { id: string; name: string };

export function ProspectView({ p, emailProblem, items, deals, tasks, fields, lists, owners, mayGiveTo, pipelines, allTags, tz, currency, canEdit, canDelete, ai, client, messages, templates, links, meetings, types, courses, runs, workflows, proposals, requests, till, report, files, people, repliesOn, saved, team, clientPage }: { /** Null while there would be nothing on it. */ clientPage: ClientPageInfo | null; team: Teammate[]; saved: Extras["saved"]; emailProblem: AddressProblem | null; repliesOn: boolean; people: Person[]; files: ProspectFile[]; report: ProspectReport | null; courses: { key: string; name: string }[]; proposals: ProspectProposal[]; requests: RequestLite[]; till: Till; runs: ProspectRun[]; workflows: Named[]; meetings: { id: string; title: string; startsAt: string; host: string | null }[]; types: { id: string; key: string; name: string; priced: boolean }[]; ai: boolean; messages: { since: string | null; conversationId: string | null; items: Line[]; waiting: Line[] }; templates: Template[]; links: Extras["links"]; client: { can: boolean; account: { name: string; planName: string } | null }; p: P; items: Item[]; deals: DealLite[]; tasks: { id: string; title: string; who: string | null; dueAt: string | null }[]; fields: FieldDef[]; lists: Named[]; owners: Named[]; /** Who somebody that only sees their own prospects can hand them to. */ mayGiveTo: string[] | null; pipelines: PipelineLite[]; allTags: string[]; tz: string; currency: string; canEdit: boolean; canDelete: boolean }) {
  const [deal, setDeal] = useState<DealLite | "new" | null>(null);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<ProspectForm>(p);
  const [errs, setErrs] = useState<Record<string, string[] | undefined>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: boolean | null; message?: string }>, done?: string) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        if (done) toast.success(done);
        router.refresh();
      } else toast.error(r.message ?? "That didn't work.");
    });
  const local = localTimeLabel(p.timezone, new Date());

  return (
    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-4 max-lg:contents">
        <Card>
          <CardBody className="space-y-3">
            {p.dnc && <Alert tone="danger">Do not call. The dialer will never offer this number.</Alert>}
            <div className="flex flex-wrap items-center gap-2">
              {p.phone && !p.dnc && (
                <a href={`tel:+1${p.phone}`} className={buttonVariants({ size: "lg" })}>
                  <PhoneCall /> {formatPhone(p.phone)}
                </a>
              )}
              {local && <Badge>{local} for them</Badge>}
              <Badge tone="primary">{STAGE_INFO[p.stage as Stage]?.label ?? p.stage}</Badge>
              {p.lostReason && <Badge>{p.lostReason}</Badge>}
              <Owner id={p.id} ownerId={p.ownerId} owners={owners} mayGiveTo={mayGiveTo} canEdit={canEdit} />
            </div>
            <p className="text-[13px] text-muted-foreground">
              {p.attempts} {p.attempts === 1 ? "try" : "tries"}, score {p.score}
              {p.nextCallAt ? `. Next call ${formatInTz(p.nextCallAt, tz, "EEE MMM d, h:mm a")}.` : ""}
            </p>
            <Tags id={p.id} tags={p.tags} all={allTags} canEdit={canEdit} />
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => { setForm(p); setErrs({}); setMsg(null); setEditing(true); }}>
                  Edit details
                </Button>
                <Button variant="secondary" size="sm" disabled={pending} onClick={() => run(() => setDncAction(p.id, !p.dnc), p.dnc ? "Removed from do not call" : "Marked do not call")}>
                  {p.dnc ? "Allow calls again" : "Mark do not call"}
                </Button>
                {canDelete && <Button
                  variant="danger-ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    if (confirm(`Delete ${p.company} and its call history?`)) start(async () => { const r = await deleteProspectAction(p.id); if (r.ok) router.push("/outbound/prospects"); else toast.error(r.message ?? "Couldn't delete."); });
                  }}
                >
                  <Trash2 /> Delete
                </Button>}
              </div>
            )}
          </CardBody>
        </Card>

        <PeopleCard prospectId={p.id} main={p.contactName} people={people} closed={p.dnc} canEdit={canEdit} />

        <Card>
          <CardHeader
            title="Deals"
            actions={
              canEdit ? (
                <Button size="sm" variant="secondary" onClick={() => setDeal("new")}>
                  <Plus /> Add deal
                </Button>
              ) : undefined
            }
          />
          {deals.length === 0 ? (
            <CardBody className="text-[13.5px] text-muted-foreground">No deals yet. Booking a meeting adds one.</CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {deals.map((d) => {
                const stage = pipelines.find((x) => x.id === d.pipelineId)?.stages.find((x) => x.id === d.stageId);
                return (
                  <li key={d.id}>
                    <button type="button" disabled={!canEdit} onClick={() => setDeal(d)} className="flex w-full items-center gap-3 px-5 py-3 text-left enabled:hover:bg-surface-2/50">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium">{d.name}</span>
                        <span className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                          {d.status === "open" ? <><Dot color={stage?.color ?? "#94a3b8"} /> {stage?.name ?? "Open"}{d.expectedClose ? `, closes by ${formatInTz(`${d.expectedClose}T12:00:00Z`, "UTC", "MMM d, yyyy")}` : ""}</> : d.status === "won" ? "Won" : `Lost: ${d.lostReason ?? ""}`}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-[13.5px] tabular-nums">
                        {formatMoney(d.monthlyCents, currency, { showCents: false })}/mo
                        {d.setupFeeCents > 0 && <span className="block text-[12.5px] text-muted-foreground">{formatMoney(d.setupFeeCents, currency, { showCents: false })} setup</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <MessagesCard p={{ emailProblem, id: p.id, phone: p.phone, email: p.email, dndEmail: p.dndEmail, dndSms: p.dndSms, consentBasis: p.consentBasis }} {...messages} files={files} templates={templates} extras={{ fields, links, books: types, courses, saved }} tz={tz} canEdit={canEdit} ai={ai} repliesOn={repliesOn} />

        <div className="max-lg:order-last">
          <Timeline team={team} id={p.id} items={items} tz={tz} canEdit={canEdit} ai={ai} />
        </div>
      </div>

      <div className="space-y-4 max-lg:contents">
      {canEdit && !p.dnc && (
        <Card>
          <CardHeader title="Log a call" description="Tap Call, then record how it went." />
          <CardBody>
            <LogPanel prospectId={p.id} tz={p.timezone || tz} onLogged={() => router.refresh()} />
          </CardBody>
        </Card>
      )}

        {client.can && (client.account || p.stage === "won") && (
          <Card>
            <CardHeader title="Squall account" description={client.account ? `${client.account.name} is on the ${client.account.planName} plan.` : "They said yes. Open their account and send them the link."} />
            <CardBody>
              <Link href={client.account ? "/outbound/clients" : `/outbound/clients?from=${p.id}`} className={buttonVariants({ variant: client.account ? "secondary" : "primary", size: "sm" })}>
                {client.account ? "See clients" : "Open an account"}
              </Link>
            </CardBody>
          </Card>
        )}
        {clientPage && <ClientPageCard who={{ id: p.id, company: p.company, contactName: p.contactName, email: p.email, phone: p.phone, dndEmail: p.dndEmail, dndSms: p.dndSms, consentBasis: p.consentBasis }} page={clientPage} templates={templates} extras={{ fields, links, books: types, courses, saved }} tz={tz} canEdit={canEdit} />}
        <ReportCard id={p.id} website={p.website} report={report} canEdit={canEdit} tz={tz} />
        <ProposalsCard id={p.id} proposals={proposals} canEdit={canEdit} />
        <PaymentsCard who={{ id: p.id, company: p.company, contactName: p.contactName, email: p.email, phone: p.phone, dndEmail: p.dndEmail, dndSms: p.dndSms, consentBasis: p.consentBasis }} requests={requests} till={till} templates={templates} extras={{ fields, links, books: types, courses, saved }} />
        <FilesCard id={p.id} files={files} canEdit={canEdit} tz={tz} />
        <MeetingsCard id={p.id} meetings={meetings} types={types} tz={tz} theirTz={p.timezone || null} canEdit={canEdit} />
        <WorkflowsCard id={p.id} runs={runs} workflows={workflows} tz={tz} canEdit={canEdit && !p.dnc} />
        <Todos id={p.id} tasks={tasks} owners={owners} tz={tz} canEdit={canEdit} />
        <OwnFields key={JSON.stringify(p.custom)} id={p.id} fields={fields} values={p.custom} canEdit={canEdit} />
        <Consent id={p.id} value={{ basis: p.consentBasis, note: p.consentNote, at: p.consentAt, dndEmail: p.dndEmail, dndSms: p.dndSms }} canEdit={canEdit} />
      </div>

      {deal && <DealDialog deal={deal === "new" ? null : deal} prospectId={p.id} pipelines={pipelines} owners={owners} defaultName={p.company} onClose={() => setDeal(null)} />}

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent title="Edit prospect">
          <DialogBody>
            {msg && <Alert tone="danger">{msg}</Alert>}
            <ProspectFields v={form} set={setForm} lists={lists} errs={errs} />
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await updateProspectAction(p.id, form);
                  if (r.ok) {
                    toast.success("Saved");
                    setEditing(false);
                    router.refresh();
                  } else {
                    setErrs(r.fieldErrors ?? {});
                    setMsg(r.message ?? null);
                  }
                })
              }
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Whose prospect this is. Somebody who left still shows, until it's given to someone else. */
function Owner({ id, ownerId, owners, mayGiveTo, canEdit }: { id: string; ownerId: string | null; owners: Named[]; mayGiveTo: string[] | null; canEdit: boolean }) {
  const { pending, run } = useRun();
  const gone = ownerId && !owners.some((o) => o.id === ownerId);
  if (!canEdit) return <span className="text-[13px] text-muted-foreground">{ownerId ? `Belongs to ${owners.find((o) => o.id === ownerId)?.name ?? "someone who left"}` : "No owner"}</span>;
  return (
    <label className="flex items-center gap-2 text-[13px] text-muted-foreground sm:ml-auto">
      Owner
      <Select aria-label="Owner" value={ownerId ?? ""} disabled={pending} onChange={(e) => run(() => setOwnerAction(id, e.target.value))} className="h-8 w-auto max-w-44 text-[13px]">
        <option value="">Nobody</option>
        {gone && <option value={ownerId}>Someone who left</option>}
        {owners.filter((o) => !mayGiveTo || o.id === ownerId || mayGiveTo.includes(o.id)).map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </Select>
    </label>
  );
}
