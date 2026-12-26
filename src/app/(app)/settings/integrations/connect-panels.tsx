"use client";
import Link from "next/link";
import { useState } from "react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { RunButton } from "@/components/run-button";
import { DnsRecords, type DnsRecord } from "@/components/dns-records";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import type { ActionState } from "@/lib/action-state";
import type { QuoCarryOver } from "@/server/integrations/sms/quo-connect";
import { carryOverQuoAction, checkEmailDomainAction, connectQuoAction, metaPixelAction, disconnectQuoAction, emailDomainAction, quoSecretAction, removeEmailDomainAction, disconnectGmailAction, sendBusinessTestEmailAction } from "./actions";

type Quo = { connected: boolean; own: boolean; receiving: boolean; numbers: number; webhookUrl: string | null };

/** Texting through the business's own Quo account: paste a key once; numbers and the webhook are set up for them. */
export function QuoConnect({ quo, canManage, carry }: { quo: Quo; canManage: boolean; carry?: QuoCarryOver | null }) {
  const [open, setOpen] = useState(false);
  const status = quo.own ? (quo.receiving ? <Badge tone="success">Connected</Badge> : <Badge tone="warning">Incoming texts off</Badge>) : quo.connected ? <Badge tone="success">Shared line</Badge> : <Badge tone="warning">Not connected</Badge>;
  return (
    <Card>
      <CardHeader title="Texting (Quo)" description="Two-way texts with customers in the Inbox, plus texts for estimates, invoices and reminders." actions={status} />
      <CardBody className="space-y-3 text-body">
        {quo.own ? (
          <p>
            Your Quo account is connected with {quo.numbers} number{quo.numbers === 1 ? "" : "s"}.{" "}
            {quo.receiving ? "Texts customers send arrive in the Inbox." : "Sending works. Finish the step below so replies arrive in the Inbox."}
          </p>
        ) : quo.connected ? (
          <p className="text-muted-foreground">Texts go out from Squall&apos;s shared line. Connect your own Quo account to text from your business number.</p>
        ) : (
          <p className="text-muted-foreground">Texts are saved in the Inbox but not sent until you connect Quo.</p>
        )}

        {quo.own && !quo.receiving && canManage && (
          <ActionForm action={quoSecretAction} resetOnSuccess className="space-y-3 rounded-lg bg-surface-2 p-3">
            <FormError />
            <p>
              Quo didn&apos;t hand back the webhook&apos;s signing secret. In Quo, open Settings, then API, then Webhooks, find the Squall webhook and copy its signing secret.
            </p>
            {quo.webhookUrl && <p className="break-all text-small text-muted-foreground">If it isn&apos;t there, add one for message.received and message.delivered pointing to {quo.webhookUrl}</p>}
            <div className="flex flex-wrap items-end gap-2">
              <TextField name="secret" label="Signing secret" autoComplete="off" spellCheck={false} className="min-w-0 flex-1" required />
              <SubmitButton>Save</SubmitButton>
            </div>
          </ActionForm>
        )}

        {canManage && carry && (
          <ActionForm action={carryOverQuoAction} className="space-y-3 rounded-lg bg-surface-2 p-3">
            <FormError />
            <input type="hidden" name="fromId" value={carry.fromId} />
            <p>
              You already use Quo in <strong>{carry.fromName}</strong>. Use the same account here and pick this business&apos;s own number. Each number belongs to one business, so replies reach the right inbox.
            </p>
            <div className="space-y-1.5">
              {carry.numbers.map((n) => (
                <label key={n.id} className={`flex items-center gap-2 ${n.canTake ? "" : "opacity-50"}`}>
                  <input type="checkbox" name="numberIds" value={n.id} defaultChecked={n.canTake && !n.heldBy} disabled={!n.canTake} />
                  <span className="tabular">{n.e164}</span>
                  {n.name && <span className="text-muted-foreground">{n.name}</span>}
                  {n.heldBy && <span className="text-caption text-muted-foreground">{n.canTake ? `used by ${n.heldBy}, moves here if ticked` : `used by ${n.heldBy}`}</span>}
                </label>
              ))}
            </div>
            <SubmitButton>Use this Quo account here</SubmitButton>
          </ActionForm>
        )}

        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button variant={quo.own ? "secondary" : "primary"}>{quo.own ? "Reconnect" : "Connect Quo"}</Button>
              </DialogTrigger>
              <DialogContent title="Connect Quo" description="Quo doesn't offer a sign-in button for other apps, so it takes one key. Everything else is automatic.">
                <ActionForm action={connectQuoAction} onSuccess={() => setOpen(false)}>
                  <DialogBody className="space-y-4 text-body">
                    <FormError />
                    <ol className="list-decimal space-y-1.5 pl-5">
                      <li>Open Quo on the web or desktop app, signed in as an owner or admin.</li>
                      <li>Go to Settings, then API, and choose Generate API key.</li>
                      <li>Paste it below. Squall finds your numbers and sets up incoming texts for you.</li>
                    </ol>
                    <TextField name="apiKey" label="Quo API key" autoComplete="off" spellCheck={false} required />
                    <div className="flex justify-end">
                      <SubmitButton>Connect</SubmitButton>
                    </div>
                  </DialogBody>
                </ActionForm>
              </DialogContent>
            </Dialog>
            {quo.own && (
              <RunButton run={disconnectQuoAction} variant="danger-ghost" confirm="Disconnect Quo? Texts stop sending from your numbers.">
                Disconnect
              </RunButton>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

type AiConnectProps = {
  connected: boolean;
  canManage: boolean;
  connect: (state: ActionState, fd: FormData) => Promise<ActionState>;
  disconnect: () => Promise<ActionState>;
  /** This person already has their own key, which covers this business for them. */
  ownKey?: "own" | "given" | false;
  title?: string;
  description?: string;
};

/** Free writing help: a business's own Cloudflare key, or a Squall owner's personal one. */
export function AiConnect({ connected, canManage, connect, disconnect, ownKey, title = "AI drafts", description = "Drafts replies to texts and unhappy customers, and sums up a prospect before a call. You read and send every one." }: AiConnectProps) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader
        title={title}
        description={description}
        actions={connected ? <Badge tone="success">Connected</Badge> : <Badge tone="neutral">Off</Badge>}
      />
      <CardBody className="space-y-3 text-body">
        <p className="text-muted-foreground">Runs on a free Cloudflare account. On the Workers Free plan it stops for the day when the free allowance runs out, so there&apos;s nothing to pay. What you ask it to read is sent to Cloudflare, which says it doesn&apos;t keep it or train on it.</p>
        {ownKey && (
          <p>
            {ownKey === "own" ? "AI drafts already work here for you, through your own key. Connect a key here only if this business's team should have them too." : "The AI already works here for you, with a daily limit. Connect this business's own free key and that limit is gone. Its team gets AI drafts with it."}
          </p>
        )}
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button variant={connected || ownKey ? "secondary" : "primary"}>{connected ? "Change the key" : "Connect free AI"}</Button>
              </DialogTrigger>
              <DialogContent title="Connect free AI" description="Takes about 3 minutes. No card needed.">
                <ActionForm action={connect} onSuccess={() => setOpen(false)}>
                  <DialogBody className="space-y-4 text-body">
                    <FormError />
                    <ol className="list-decimal space-y-1.5 pl-5">
                      <li>
                        Make a free account at{" "}
                        <a href="https://dash.cloudflare.com/sign-up" target="_blank" rel="noreferrer" className="text-primary underline">
                          dash.cloudflare.com
                        </a>{" "}
                        and stay on the free plan.
                      </li>
                      <li>Open Workers AI, then choose Use REST API.</li>
                      <li>Choose Create a Workers AI API Token, then Create API Token, and copy it.</li>
                      <li>Copy the Account ID from the same page.</li>
                    </ol>
                    <TextField name="accountId" label="Account ID" autoComplete="off" spellCheck={false} required />
                    <TextField name="token" label="API token" type="password" autoComplete="off" spellCheck={false} required />
                    <div className="flex justify-end">
                      <SubmitButton>Connect</SubmitButton>
                    </div>
                  </DialogBody>
                </ActionForm>
              </DialogContent>
            </Dialog>
            {connected && (
              <RunButton run={disconnect} variant="danger-ghost" confirm="Turn off AI drafts? The key is deleted from Squall.">
                Disconnect
              </RunButton>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/** Facebook and Instagram ads: the business's Meta Pixel, so its hosted forms report each lead back to Meta. */
export function MetaAds({ pixelId, canManage }: { pixelId: string | null; canManage: boolean }) {
  return (
    <Card>
      <CardHeader
        title="Facebook and Instagram ads"
        description="Send ad clicks to your Squall form. Leads land in Leads, credited to the ad they came from."
        actions={pixelId ? <Badge tone="success">Pixel on</Badge> : <Badge tone="neutral">No pixel</Badge>}
      />
      <CardBody className="space-y-3 text-body">
        <p className="text-muted-foreground">
          Each form has a ready-made ad link under{" "}
          <Link href="/settings/forms" className="text-primary hover:underline">
            Settings, Forms
          </Link>
          . Add your Pixel ID so Meta sees which clicks became leads and shows your ads to more people like them.
        </p>
        {canManage && (
          <ActionForm action={metaPixelAction} className="space-y-3">
            <FormError />
            <div className="flex flex-wrap items-end gap-2">
              <TextField name="pixelId" label="Meta Pixel ID" inputMode="numeric" placeholder="e.g. 1234567890123456" defaultValue={pixelId ?? ""} autoComplete="off" spellCheck={false} className="min-w-0 flex-1" />
              <SubmitButton>Save</SubmitButton>
            </div>
            <p className="text-small text-muted-foreground">Find it in Meta Events Manager, under Data sources. Leave it empty to remove it.</p>
          </ActionForm>
        )}
      </CardBody>
    </Card>
  );
}

type Domain = { domain: string; local: string; status: string; records: DnsRecord[] } | null;

/** Sending email from the business's own domain. Customer emails only go out once it's verified. */
export function EmailDomain({ domain, sharedFrom, canManage }: { domain: Domain; sharedFrom: string | null; canManage: boolean }) {
  const [d, setD] = useState<Domain>(domain);
  const verified = d?.status === "verified";
  return (
    <Card>
      <CardHeader
        title="Email"
        description="Estimates, invoices, receipts, reminders and campaigns go out from your own domain."
        actions={verified ? <Badge tone="success">Your domain</Badge> : d ? <Badge tone="warning">Waiting for records</Badge> : <Badge tone="warning">Not connected</Badge>}
      />
      <CardBody className="space-y-4 text-body">
        {verified ? (
          <p>
            Emails come from <span className="font-medium">{`${d!.local}@${d!.domain}`}</span>.
          </p>
        ) : sharedFrom ? (
          <p className="text-muted-foreground">Add your business&apos;s domain to email customers. Until it&apos;s verified, estimates, invoices and reminders are saved but not emailed; you can still text them or share the link. Team invitations and sign-in emails come from Squall either way.</p>
        ) : (
          <p className="text-muted-foreground">To use your own domain instead of Gmail, Squall&apos;s email service needs to be switched on first.</p>
        )}

        {canManage && sharedFrom && !d && (
          <ActionForm action={emailDomainAction} onSuccess={(s) => setD(normal(s.data))} className="space-y-3">
            <FormError />
            <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
              <TextField name="local" label="Name" placeholder="hello" defaultValue="hello" />
              <TextField name="domain" label="Your domain" placeholder="rosswashes.ca" required />
            </div>
            <div className="flex justify-end">
              <SubmitButton>Use my domain</SubmitButton>
            </div>
          </ActionForm>
        )}

        {canManage && d && (
          <div className="space-y-3">
            {!verified && <p>Add these records where {d.domain} is registered (GoDaddy, Namecheap, Cloudflare…). Tap a name or value to copy it.</p>}
            {!verified && <DnsRecords records={d.records} />}
            <div className="flex flex-wrap gap-2">
              {!verified && (
                <RunButton run={checkEmailDomainAction} onDone={(s) => s.ok && setD(normal(s.data))}>
                  Check records
                </RunButton>
              )}
              <RunButton run={removeEmailDomainAction} variant="danger-ghost" confirm="Stop using your domain? Emails to customers stop until you add one again." onDone={(s) => s.ok && setD(null)}>
                Remove domain
              </RunButton>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function normal(x: unknown): Domain {
  const m = x as { domain: string; local: string; status: string; records?: DnsRecord[] } | undefined;
  return m ? { domain: m.domain, local: m.local, status: m.status, records: m.records ?? [] } : null;
}

const GMAIL_NOTICE: Record<string, { tone: "success" | "warning"; text: string }> = {
  connected: { tone: "success", text: "Gmail connected. Your emails now go out from your Gmail." },
  cancelled: { tone: "warning", text: "Gmail wasn't connected. You closed Google's page before allowing it." },
  expired: { tone: "warning", text: "That sign-in took too long or was opened in another browser. Tap Connect Gmail again." },
  forbidden: { tone: "warning", text: "Only someone who manages integrations can connect Gmail." },
  off: { tone: "warning", text: "Gmail sign-in isn't switched on for Squall yet." },
};

/** Connect Gmail: the business's emails go out from its own Gmail address, free. */
export function GmailConnect({ configured, canManage, gmail, notice, why }: { configured: boolean; canManage: boolean; gmail: { email: string; status: string } | null; notice: string | null; why: string | null }) {
  const n = notice === "failed" ? { tone: "warning" as const, text: `Gmail wasn't connected. ${why ?? ""}`.trim() } : notice ? GMAIL_NOTICE[notice] : null;
  const live = gmail?.status === "connected";
  if (!configured && !gmail) return null;
  return (
    <Card>
      <CardHeader
        title="Gmail"
        description="Send estimates, invoices, reminders and team emails from your own Gmail address. It's free."
        actions={live ? <Badge tone="success">Connected</Badge> : gmail ? <Badge tone="warning">Reconnect</Badge> : <Badge tone="neutral">Not connected</Badge>}
      />
      <CardBody className="space-y-3 text-body">
        {n && <Alert tone={n.tone}>{n.text}</Alert>}
        {gmail ? (
          <p>
            {live ? "Emails go out from " : "Google stopped Squall's access to "}
            <span className="font-medium">{gmail.email}</span>
            {live ? ". Replies land in that inbox. Squall can send from it but never reads it." : ". Reconnect it so emails keep going out."}
          </p>
        ) : (
          <p className="text-muted-foreground">Sign in with Google and allow Squall to send email. Squall can only send from your Gmail. It can&apos;t read your inbox. Google may show a warning that Squall isn&apos;t verified yet. Tap Advanced, then Go to Squall, to carry on.</p>
        )}
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {(!live || !gmail) && configured && (
              <Button asChild >
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full page visit, since it redirects to Google */}
                <a href="/api/integrations/gmail/start">{gmail ? "Reconnect Gmail" : "Connect Gmail"}</a>
              </Button>
            )}
            {live && <RunButton run={sendBusinessTestEmailAction} variant="secondary">Send me a test email</RunButton>}
            {gmail && (
              <RunButton run={disconnectGmailAction} variant="danger-ghost" confirm="Disconnect Gmail? Emails to customers stop until you connect it or your own domain again.">
                Disconnect
              </RunButton>
            )}
          </div>
        )}
        {live && <p className="text-small text-muted-foreground">A free Gmail account can send about 500 emails a day. Google Workspace sends up to 2,000.</p>}
      </CardBody>
    </Card>
  );
}
