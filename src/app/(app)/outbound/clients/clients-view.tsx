"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, LogIn, MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";
import { switchBusinessAction } from "@/app/businesses/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { Alert, EmptyState, PageHeader } from "@/components/ui/misc";
import { TimeAgo } from "@/components/ui/time-ago";
import { CLIENT_STATE, type ClientState } from "@/lib/client-templates";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useRun } from "@/lib/use-run";
import { archivePlanAction, deleteTemplateAction, leaveClientAction, pauseClientAction, resendInviteAction, setClientFreeAction } from "./actions";
import { ChangePlanDialog, InviteDialog, LoadTemplateDialog, NewClientDialog, PauseDialog, PlanDialog, SentByDialog, TemplateDialog, type Invite } from "./dialogs";

export type Account = { sentBy: { id: string; name: string } | null; id: string; orgId: string; name: string; planId: string | null; planName: string; priceCents: number; setupCents: number; maxPeople: number | null; ownerName: string | null; ownerEmail: string | null; joined: boolean; state: ClientState; trialEndsAt: string | null; people: number; inside: boolean; lastSeen: string | null };
export type Plan = { id: string; name: string; blurb: string | null; priceCents: number; setupCents: number; trialDays: number; maxPeople: number | null; includes: string[]; templateId: string | null; selfServe: boolean; clients: number; joinUrl: string };
export type Template = { id: string; name: string; description: string | null; sourceOrgId: string | null; holds: string; updatedAt: string };
export type Won = { id: string; company: string; contact: string | null; email: string | null; region: string | null };

type Props = {
  tab: "accounts" | "plans" | "templates";
  fromProspect: string | null;
  tz: string;
  billingOn: boolean;
  /** People who could have sent a client. Empty until the affiliate program is used. */
  affiliates: { id: string; name: string }[];
  accounts: Account[];
  mrrCents: number;
  paying: number;
  trialCents: number;
  plans: Plan[];
  templates: Template[];
  sources: { id: string; name: string }[];
  wonProspects: Won[];
};

type Open =
  | { is: "client" }
  | { is: "plan"; plan: Plan | null }
  | { is: "template"; template: Template | null }
  | { is: "change" | "pause" | "load" | "sent"; account: Account }
  | { is: "invite"; name: string; invite: Invite };

const cad = (c: number) => formatMoney(c, "CAD", { showCents: c % 100 > 0 });
const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success("Link copied"), () => toast.error("Couldn't copy. Select the link and copy it."));

export function ClientsView({ tab, fromProspect, tz, billingOn, affiliates, accounts, mrrCents, paying, trialCents, plans, templates, sources, wonProspects }: Props) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [open, setOpen] = useState<Open | null>(fromProspect && plans.length ? { is: "client" } : null);
  const close = () => {
    setOpen(null);
    if (fromProspect) router.replace("/outbound/clients");
  };
  const tabs = [
    { key: "accounts", label: "Accounts", n: accounts.length },
    { key: "plans", label: "Plans", n: plans.length },
    { key: "templates", label: "Templates", n: templates.length },
  ] as const;
  const add = { accounts: { label: "Open an account", go: () => setOpen({ is: "client" }) }, plans: { label: "New plan", go: () => setOpen({ is: "plan", plan: null }) }, templates: { label: "New template", go: () => setOpen({ is: "template", template: null }) } }[tab];

  const invite = (a: Account, send: boolean) => run(() => resendInviteAction(a.id, send), (r) => setOpen({ is: "invite", name: a.name, invite: r.data as Invite }));
  const enter = async (a: Account) => {
    const r = await switchBusinessAction(a.orgId);
    if (r && !r.ok) toast.error(r.message);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Clients"
        description="Sell Squall on your own plans. Each client gets a separate account."
        actions={
          <Button disabled={tab === "accounts" && !plans.length} onClick={add.go}>
            <Plus /> {add.label}
          </Button>
        }
      />
      {!billingOn && (
        <Alert tone="warning" title="Clients can't pay yet">
          Turn on subscriptions under{" "}
          <Link href="/settings/platform" className="text-primary underline">
            Settings, Platform
          </Link>
          . Until then every account works for free.
        </Alert>
      )}

      <nav aria-label="Clients" className="flex gap-1 border-b border-border">
        {tabs.map((t) => (
          <Link key={t.key} href={t.key === "accounts" ? "/outbound/clients" : `/outbound/clients?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className={cn("-mb-px border-b-2 px-3 py-2 text-[13.5px]", tab === t.key ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {t.label} <span className="tabular-nums text-muted-foreground">{t.n}</span>
          </Link>
        ))}
      </nav>

      {tab === "accounts" && (
        <>
          {accounts.length > 0 && (
            <p className="text-[14.5px]">
              {paying > 0 ? (
                <>
                  <strong className="font-semibold tabular-nums">{cad(mrrCents)} a month</strong> from {paying} paying {paying === 1 ? "client" : "clients"}.
                </>
              ) : (
                "Nobody is paying yet."
              )}
              {trialCents > 0 && <span className="text-muted-foreground"> {cad(trialCents)} a month {paying > 0 ? "more " : ""}if everyone on a free trial stays.</span>}
            </p>
          )}
          {accounts.length === 0 ? (
            <EmptyState
              title={plans.length ? "No clients yet" : "Start with a plan"}
              description={plans.length ? "Open an account for your first client. You set it up, then they get a link to join." : "A plan is what you charge and what a client gets. Make one, then open accounts on it."}
              action={
                <Button onClick={() => setOpen(plans.length ? { is: "client" } : { is: "plan", plan: null })}>
                  <Plus /> {plans.length ? "Open an account" : "New plan"}
                </Button>
              }
            />
          ) : (
            <Card>
              <ul className="divide-y divide-border">
                {accounts.map((a) => (
                  <li key={a.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-5 py-3.5 md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_auto]">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-[14.5px] font-medium">
                        <span className="truncate">{a.name}</span>
                        <Badge tone={CLIENT_STATE[a.state].tone}>{CLIENT_STATE[a.state].label}</Badge>
                      </p>
                      <p className="truncate text-[13px] text-muted-foreground">{[a.ownerName, a.ownerEmail].filter(Boolean).join(", ")}</p>
                      {a.sentBy && (
                        <p className="truncate text-[13px] text-muted-foreground">
                          Sent by{" "}
                          <Link href={`/outbound/affiliates/${a.sentBy.id}`} className="text-foreground hover:underline">
                            {a.sentBy.name}
                          </Link>
                        </p>
                      )}
                    </div>
                    <div className="text-[13.5px] max-md:col-span-2 max-md:row-start-2">
                      <p className="tabular-nums">
                        {a.planName}, {cad(a.priceCents)} a month
                      </p>
                      <p className="text-[13px] text-muted-foreground">
                        {a.people} {a.maxPeople ? `of ${a.maxPeople} ` : ""}
                        {a.people === 1 && !a.maxPeople ? "person" : "people"}
                      </p>
                    </div>
                    <p className="text-[13px] text-muted-foreground max-md:col-span-2 max-md:row-start-3">
                      {a.state === "trial" && a.trialEndsAt ? `Trial ends ${formatInTz(a.trialEndsAt, tz, "MMM d")}` : a.lastSeen ? <>Last here <TimeAgo date={a.lastSeen} /></> : a.joined ? "Joined" : "Waiting for them to join"}
                    </p>
                    <div className="flex items-center justify-end gap-1 max-md:col-start-2 max-md:row-start-1">
                      {a.inside && (
                        <Button size="sm" variant="secondary" onClick={() => enter(a)}>
                          <LogIn /> Open
                        </Button>
                      )}
                      <Dropdown>
                        <DropdownTrigger asChild>
                          <Button size="icon-sm" variant="ghost" aria-label={`More for ${a.name}`} disabled={pending}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownTrigger>
                        <DropdownContent>
                          {!a.joined && a.inside && <DropdownItem onSelect={() => invite(a, true)}>Email the invitation again</DropdownItem>}
                          {!a.joined && a.inside && <DropdownItem onSelect={() => invite(a, false)}>Get a new invitation link</DropdownItem>}
                          {plans.length > 0 && a.state !== "free" && <DropdownItem onSelect={() => setOpen({ is: "change", account: a })}>Change plan or price</DropdownItem>}
                          {a.inside && templates.length > 0 && <DropdownItem onSelect={() => setOpen({ is: "load", account: a })}>Add from a template</DropdownItem>}
                          {(affiliates.length > 0 || a.sentBy) && <DropdownItem onSelect={() => setOpen({ is: "sent", account: a })}>Who sent them</DropdownItem>}
                          <DropdownItem onSelect={() => run(() => setClientFreeAction(a.id, a.state !== "free"))}>{a.state === "free" ? "Put back on their plan" : "Make it free"}</DropdownItem>
                          <DropdownSeparator />
                          {a.state === "paused" ? <DropdownItem onSelect={() => run(() => pauseClientAction(a.id, null))}>Let them work again</DropdownItem> : <DropdownItem onSelect={() => setOpen({ is: "pause", account: a })}>Pause the account</DropdownItem>}
                          {a.inside && a.joined && <DropdownItem onSelect={() => run(() => leaveClientAction(a.id))}>Leave their account</DropdownItem>}
                        </DropdownContent>
                      </Dropdown>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      {tab === "plans" &&
        (plans.length === 0 ? (
          <EmptyState title="No plans yet" description="Set a monthly price, a setup fee if you charge one, and how many people it covers." action={<Button onClick={() => setOpen({ is: "plan", plan: null })}><Plus /> New plan</Button>} />
        ) : (
          <Card>
            <ul className="divide-y divide-border">
              {plans.map((p) => (
                <li key={p.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 py-4">
                  <div className="min-w-0 flex-1 basis-72 space-y-1">
                    <p className="text-[15px] font-medium">{p.name}</p>
                    <p className="text-[14px] tabular-nums">
                      {cad(p.priceCents)} a month{p.setupCents > 0 && `, ${cad(p.setupCents)} setup`}
                    </p>
                    <p className="text-[13px] text-muted-foreground">
                      {p.trialDays ? `${p.trialDays}-day free trial` : "No free trial"}, {p.maxPeople ? `up to ${p.maxPeople} ${p.maxPeople === 1 ? "person" : "people"}` : "any team size"}. {p.clients} {p.clients === 1 ? "client" : "clients"} on it.
                    </p>
                    {p.selfServe && (
                      <p className="flex items-center gap-1.5 pt-1 text-[13px]">
                        <a href={p.joinUrl} target="_blank" rel="noreferrer" className="truncate text-primary hover:underline">
                          {p.joinUrl.replace(/^https?:\/\//, "")}
                        </a>
                        <Button size="icon-sm" variant="ghost" aria-label={`Copy the sign-up link for ${p.name}`} onClick={() => copy(p.joinUrl)}>
                          <Copy />
                        </Button>
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setOpen({ is: "plan", plan: p })}>
                      Edit
                    </Button>
                    <Button size="sm" variant="danger-ghost" disabled={pending} onClick={() => run(() => archivePlanAction(p.id))}>
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}

      {tab === "templates" &&
        (templates.length === 0 ? (
          <EmptyState title="No templates yet" description="Set up one business the way you like it, then copy its price list, forms, automations and saved replies into every new client's account." action={<Button onClick={() => setOpen({ is: "template", template: null })}><Plus /> New template</Button>} />
        ) : (
          <Card>
            <ul className="divide-y divide-border">
              {templates.map((t) => (
                <li key={t.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 py-4">
                  <div className="min-w-0 flex-1 basis-72 space-y-1">
                    <p className="text-[15px] font-medium">{t.name}</p>
                    {t.description && <p className="text-[13.5px]">{t.description}</p>}
                    <p className="text-[13px] text-muted-foreground">
                      {t.holds}. Copied {formatInTz(t.updatedAt, tz, "MMM d, yyyy")}.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setOpen({ is: "template", template: t })}>
                      Copy again
                    </Button>
                    <Button size="sm" variant="danger-ghost" disabled={pending} onClick={() => run(() => deleteTemplateAction(t.id))}>
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}

      {open?.is === "client" && <NewClientDialog plans={plans} templates={templates} won={wonProspects} from={fromProspect} onClose={close} onDone={(name, inv) => setOpen({ is: "invite", name, invite: inv })} />}
      {open?.is === "plan" && <PlanDialog plan={open.plan} templates={templates} onClose={close} />}
      {open?.is === "template" && <TemplateDialog template={open.template} sources={sources} onClose={close} />}
      {open?.is === "change" && <ChangePlanDialog account={open.account} plans={plans} onClose={close} />}
      {open?.is === "pause" && <PauseDialog account={open.account} onClose={close} />}
      {open?.is === "sent" && <SentByDialog account={open.account} affiliates={affiliates} onClose={close} />}
      {open?.is === "load" && <LoadTemplateDialog account={open.account} templates={templates} onClose={close} />}
      {open?.is === "invite" && <InviteDialog name={open.name} invite={open.invite} onCopy={copy} onClose={close} />}
    </div>
  );
}
