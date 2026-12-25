"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { RunButton } from "@/components/run-button";
import { DnsRecords, type DnsRecord } from "@/components/dns-records";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { switchBusinessAction } from "@/app/businesses/actions";
import { addEmailDomainAction, connectEmailAction, createDemoAction, deleteDemoAction, disconnectEmailAction, sendTestEmailAction, setUpBillingAction, stopWatchingEmailsAction, testRepliesAction, turnOffRepliesAction, turnOnRepliesAction, watchEmailsAction } from "./actions";

export function BillingSetup({ ready, mode, keyPresent, plans, savedAt }: { ready: boolean; mode: string; keyPresent: boolean; plans: { name: string; people: string; price: string }[]; savedAt: string | null }) {
  return (
    <Card>
      <CardHeader
        title="Squall subscriptions"
        description="What businesses pay you each month. One click creates the plans and the payment webhook in your Stripe account."
        actions={ready ? <Badge tone="success">On</Badge> : <Badge tone="warning">Off</Badge>}
      />
      <CardBody className="space-y-4 text-[13.5px]">
        <ul className="grid gap-2 sm:grid-cols-2">
          {plans.map((p) => (
            <li key={p.name} className="flex items-baseline justify-between rounded-lg bg-surface-2 px-3 py-2">
              <span>
                <span className="font-medium">{p.name}</span> <span className="text-muted-foreground">{p.people}</span>
              </span>
              <span className="tabular font-medium">{p.price}/mo</span>
            </li>
          ))}
        </ul>
        {!keyPresent ? (
          <p className="text-muted-foreground">Add STRIPE_SECRET_KEY to the server first.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <RunButton run={setUpBillingAction} variant={ready ? "secondary" : "primary"} confirm={ready ? "Redo the Stripe setup? The payment webhook is replaced with a fresh one." : undefined}>
              {ready ? "Redo setup" : "Turn on subscriptions"}
            </RunButton>
            <span className="text-[12.5px] text-muted-foreground">
              Stripe {mode} mode{savedAt ? ` · set up ${new Date(savedAt).toLocaleDateString()}` : ""}. Until this is on, nobody is asked to pay.
            </span>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

export function SharedEmail({ connected, from, fromEnv, domains, gmail }: { connected: boolean; from: string | null; fromEnv: boolean; domains: { id: string; name: string; status: string }[]; gmail: string | null }) {
  const [records, setRecords] = useState<DnsRecord[]>([]);
  const sending = from?.split("@")[1]?.replace(/>.*$/, "").toLowerCase();
  const verified = domains.some((d) => d.name === sending && d.status === "verified");
  return (
    <Card>
      <CardHeader
        title="Squall email"
        description="Sends sign-in emails, team invitations and alerts to staff, and delivers for each business's own verified domain. Businesses can't email customers from Squall's address."
        actions={connected ? verified || fromEnv ? <Badge tone="success">Sending</Badge> : <Badge tone="warning">Domain not verified</Badge> : gmail ? <Badge tone="success">Sending from Gmail</Badge> : <Badge tone="warning">Not connected</Badge>}
      />
      <CardBody className="space-y-4 text-[13.5px]">
        {connected && (
          <p>
            Sending as <span className="font-medium">{from}</span>
            {fromEnv && <span className="text-muted-foreground"> (from the server settings)</span>}
          </p>
        )}
        {(connected || gmail) && (
          <RunButton run={sendTestEmailAction} variant="secondary">
            Send me a test email
          </RunButton>
        )}
        {!connected && gmail && (
          <p>
            Sign-in emails, invitations and staff alerts go out from <span className="font-medium">{gmail}</span> through Gmail
            <span className="text-muted-foreground"> (from the server settings). Gmail allows about 500 a day. Connect Resend below to send from your own domain instead.</span>
          </p>
        )}
        {!fromEnv && (
          <ActionForm action={connectEmailAction} resetOnSuccess className="space-y-3">
            <FormError />
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>
                Open{" "}
                <a href="https://resend.com/api-keys" target="_blank" rel="noreferrer" className="text-primary underline-offset-4 hover:underline">
                  Resend API keys
                </a>{" "}
                (make a free account if you need one).
              </li>
              <li>Create a key with Full access and paste it here. Squall does the rest.</li>
            </ol>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField name="apiKey" label="Resend API key" placeholder="re_…" autoComplete="off" spellCheck={false} required />
              <TextField name="from" label="Send from" placeholder="hello@squall.app" defaultValue={from ?? ""} required />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {connected && (
                <RunButton run={disconnectEmailAction} variant="danger-ghost" confirm="Disconnect the shared email? Businesses without their own domain stop sending emails.">
                  Disconnect
                </RunButton>
              )}
              <SubmitButton>{connected ? "Replace key" : "Connect"}</SubmitButton>
            </div>
          </ActionForm>
        )}
        {connected && !verified && (
          <div className="space-y-3 border-t border-border pt-4">
            <p>
              Add these records where {sending ?? "your domain"} is registered, then check again. It can take a few minutes.
            </p>
            <RunButton run={addEmailDomainAction} variant="secondary" onDone={(s) => s.ok && setRecords(((s.data as { records?: DnsRecord[] }) ?? {}).records ?? [])}>
              {records.length ? "Check again" : "Show DNS records"}
            </RunButton>
            <DnsRecords records={records} />
          </div>
        )}
      </CardBody>
    </Card>
  );
}

export function EmailProblems({ canSend, on, replies }: { canSend: boolean; on: boolean; replies: boolean }) {
  return (
    <Card>
      <CardHeader
        title="Emails that come back"
        description="Squall stops emailing an address that doesn't work, or somebody who marked an email as spam. That keeps your emails, and those of every business on Squall, out of spam folders."
        actions={on ? <Badge tone="success">On</Badge> : <Badge tone={canSend ? "warning" : "neutral"}>Off</Badge>}
      />
      <CardBody className="space-y-3 text-[13.5px]">
        {!canSend ? (
          <p className="text-muted-foreground">Connect Resend above first. It&apos;s the one that notices.</p>
        ) : (
          <>
            {!on && <p>This sets up a connection in your Resend account. It uses the one webhook that Resend&apos;s free plan covers, together with email replies, and needs a key with Full access.</p>}
            {on ? (
              !replies && (
                <RunButton run={stopWatchingEmailsAction} variant="secondary" confirm="Turn this off? Squall will keep emailing addresses that don't work.">
                  Turn off
                </RunButton>
              )
            ) : (
              <RunButton run={watchEmailsAction}>Turn on</RunButton>
            )}
          </>
        )}
        <p className="text-[12.5px] text-muted-foreground">Businesses that send from their own Gmail aren&apos;t covered. Those notices land in their Gmail inbox.</p>
      </CardBody>
    </Card>
  );
}

/** Looks for the test email every few seconds, for as long as somebody is likely to be watching. */
function useWaiting(waiting: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!waiting) return;
    let left = 30;
    const t = setInterval(() => {
      if (--left <= 0) clearInterval(t);
      if (!document.hidden) router.refresh();
    }, 4000);
    return () => clearInterval(t);
  }, [waiting, router]);
}

export function EmailReplies({ canSend, state }: { canSend: boolean; state: { domain: string; test: string; on: boolean } | null }) {
  useWaiting(!!state && !state.on);
  return (
    <Card>
      <CardHeader
        title="Email replies"
        description="When a prospect answers an email you sent from Squall, the answer shows on their page, stops workflows that wait for a reply, and still reaches your own mailbox."
        actions={state?.on ? <Badge tone="success">On</Badge> : state ? <Badge tone="warning">Waiting for the test</Badge> : <Badge tone="neutral">Off</Badge>}
      />
      <CardBody className="space-y-4 text-[13.5px]">
        {state ? (
          <>
            <p>
              {state.on ? (
                <>
                  Emails to prospects list <span className="font-medium">{state.domain}</span> as a second reply address, after your own. Emails sent before you switched this on don&apos;t have it.
                </>
              ) : (
                <>
                  A test email is on its way to <span className="break-all font-medium">{state.test}</span>. When it comes back, replies are on. If nothing happens within a few minutes, check the address in Resend, or send any email there yourself.
                </>
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              {!state.on && (
                <RunButton run={testRepliesAction} variant="secondary">
                  Send another test
                </RunButton>
              )}
              <RunButton run={turnOffRepliesAction} variant={state.on ? "secondary" : "ghost"} confirm="Turn off email replies? Answers still reach your own mailbox, but not Squall.">
                Turn off
              </RunButton>
            </div>
          </>
        ) : !canSend ? (
          <p className="text-muted-foreground">Connect Resend above first. It receives the replies, on its free plan too.</p>
        ) : (
          <ActionForm action={turnOnRepliesAction} className="space-y-3">
            <FormError />
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>
                Open{" "}
                <a href="https://resend.com/emails" target="_blank" rel="noreferrer" className="text-primary underline-offset-4 hover:underline">
                  Emails in Resend
                </a>{" "}
                and pick the Receiving tab.
              </li>
              <li>Under the button with three dots, choose Receiving address. Copy it and paste it here.</li>
            </ol>
            <TextField name="address" label="Receiving address" placeholder="anything@yourid.resend.app" autoComplete="off" spellCheck={false} required />
            <p className="text-[12.5px] text-muted-foreground">Resend counts every email that comes in like one that goes out. Its free plan covers 100 a day and 3,000 a month together. When those are used up, Squall&apos;s own emails don&apos;t go out either until the next day or month. It also covers one webhook, which this shares with the notices about emails that come back.</p>
            <div className="flex justify-end">
              <SubmitButton>Turn on replies</SubmitButton>
            </div>
          </ActionForm>
        )}
      </CardBody>
    </Card>
  );
}

export function DemoBusinesses({ demos, currentId }: { demos: { id: string; name: string; createdAt: string }[]; currentId: string }) {
  return (
    <Card>
      <CardHeader title="Demo businesses" description="A full business with made-up customers, a year of jobs and sales, leads, plans and a team, to see Squall fully loaded. Free, and only you can open it." />
      {demos.length > 0 && (
        <ul className="divide-y divide-border border-b border-border">
          {demos.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 px-5 py-3 text-[14px]">
              <span className="min-w-0 flex-1 truncate font-medium">{d.name}</span>
              {d.id === currentId ? (
                <Badge tone="success">Open now</Badge>
              ) : (
                <>
                  <RunButton size="sm" variant="secondary" run={async () => ((await switchBusinessAction(d.id)) ?? { ok: true, at: Date.now() }) as never}>
                    Open
                  </RunButton>
                  <RunButton size="sm" variant="danger-ghost" run={() => deleteDemoAction(d.id)} confirm={`Remove ${d.name} and everything in it? This can't be undone.`}>
                    Remove
                  </RunButton>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <CardBody className="flex flex-wrap items-center gap-3">
        <RunButton run={createDemoAction}>Create demo business</RunButton>
        <span className="text-[12.5px] text-muted-foreground">Takes a few seconds. It opens when it&apos;s ready and stays in your business switcher.</span>
      </CardBody>
    </Card>
  );
}
