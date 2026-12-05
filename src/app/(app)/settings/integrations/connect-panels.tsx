"use client";
import Link from "next/link";
import { useState } from "react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { RunButton } from "@/components/run-button";
import { DnsRecords, type DnsRecord } from "@/components/dns-records";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { checkEmailDomainAction, connectQuoAction, metaPixelAction, disconnectQuoAction, emailDomainAction, quoSecretAction, removeEmailDomainAction } from "./actions";

type Quo = { connected: boolean; own: boolean; receiving: boolean; numbers: number; webhookUrl: string | null };

/** Texting through the business's own Quo account: paste a key once; numbers and the webhook are set up for them. */
export function QuoConnect({ quo, canManage }: { quo: Quo; canManage: boolean }) {
  const [open, setOpen] = useState(false);
  const status = quo.own ? (quo.receiving ? <Badge tone="success">Connected</Badge> : <Badge tone="warning">Incoming texts off</Badge>) : quo.connected ? <Badge tone="success">Shared line</Badge> : <Badge tone="warning">Not connected</Badge>;
  return (
    <Card>
      <CardHeader title="Texting (Quo)" description="Two-way texts with customers in the Inbox, plus texts for estimates, invoices and reminders." actions={status} />
      <CardBody className="space-y-3 text-[13.5px]">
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
            {quo.webhookUrl && <p className="break-all text-[12.5px] text-muted-foreground">If it isn&apos;t there, add one for message.received and message.delivered pointing to {quo.webhookUrl}</p>}
            <div className="flex flex-wrap items-end gap-2">
              <TextField name="secret" label="Signing secret" autoComplete="off" spellCheck={false} className="min-w-0 flex-1" required />
              <SubmitButton>Save</SubmitButton>
            </div>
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
                  <DialogBody className="space-y-4 text-[13.5px]">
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

/** Facebook and Instagram ads: the business's Meta Pixel, so its hosted forms report each lead back to Meta. */
export function MetaAds({ pixelId, canManage }: { pixelId: string | null; canManage: boolean }) {
  return (
    <Card>
      <CardHeader
        title="Facebook and Instagram ads"
        description="Send ad clicks to your Squall form. Leads land in Leads, credited to the ad they came from."
        actions={pixelId ? <Badge tone="success">Pixel on</Badge> : <Badge tone="neutral">No pixel</Badge>}
      />
      <CardBody className="space-y-3 text-[13.5px]">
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
            <p className="text-[12.5px] text-muted-foreground">Find it in Meta Events Manager, under Data sources. Leave it empty to remove it.</p>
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
      <CardBody className="space-y-4 text-[13.5px]">
        {verified ? (
          <p>
            Emails come from <span className="font-medium">{`${d!.local}@${d!.domain}`}</span>.
          </p>
        ) : sharedFrom ? (
          <p className="text-muted-foreground">Add your business&apos;s domain to email customers. Until it&apos;s verified, estimates, invoices and reminders are saved but not emailed; you can still text them or share the link. Team invitations and sign-in emails come from Squall either way.</p>
        ) : (
          <p className="text-muted-foreground">Email isn&apos;t switched on for Squall yet, so emails are saved below but not delivered.</p>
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
