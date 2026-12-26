"use client";
import { useState } from "react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { RunButton } from "@/components/run-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { formatPhone } from "@/lib/phone";
import { checkOwnNumberAction, connectVoiceAction, disconnectVoiceAction, refreshVoiceAction } from "./actions";

const LINK = "text-primary underline";

/** Calls inside Squall, through the business's own Twilio account. Without it the dialer uses the person's own phone. */
export function CallsConnect({ connected, numbers, canManage }: { connected: boolean; numbers: { e164: string; name: string | null; own: boolean }[]; canManage: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Card id="calls">
      <CardHeader
        title="Calls inside Squall (Twilio)"
        description="Talk to prospects right in the dialer. Without this, it calls through your Mac or phone, for free."
        actions={numbers.length ? <Badge tone="success">Connected</Badge> : connected ? <Badge tone="warning">No numbers yet</Badge> : <Badge tone="neutral">Off</Badge>}
      />
      <CardBody className="space-y-3 text-body">
        {numbers.length > 0 && (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {numbers.map((n) => (
              <li key={n.e164} className="flex flex-wrap items-center gap-x-3 px-3 py-2.5">
                <span className="font-medium tabular">{formatPhone(n.e164)}</span>
                {n.name && <span className="text-muted-foreground">{n.name}</span>}
                <span className="ml-auto text-small text-muted-foreground">{n.own ? "Your own number" : "Bought at Twilio"}</span>
              </li>
            ))}
          </ul>
        )}
        {!connected && <p className="text-muted-foreground">Twilio charges your account for each minute, about 2 US cents to a Canadian number. Squall adds nothing.</p>}
        {numbers.some((n) => !n.own) && <p className="text-small text-muted-foreground">When somebody calls a number you bought at Twilio back, Squall doesn&apos;t ring. Have Twilio send those calls to your phone, or call from your own number.</p>}
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {connected && <AddOwnNumber />}
            {connected && (
              <RunButton run={refreshVoiceAction} variant="secondary">
                Get numbers from Twilio
              </RunButton>
            )}
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button variant={connected ? "ghost" : "primary"}>{connected ? "Reconnect" : "Connect Twilio"}</Button>
              </DialogTrigger>
              <DialogContent title="Connect Twilio" description="Squall brings in your numbers and sets up the rest.">
                <ActionForm action={connectVoiceAction} onSuccess={() => setOpen(false)}>
                  <DialogBody className="space-y-4 text-body">
                    <FormError />
                    <ol className="list-decimal space-y-1.5 pl-5">
                      <li>
                        Sign in at{" "}
                        <a href="https://console.twilio.com" target="_blank" rel="noreferrer" className={LINK}>
                          console.twilio.com
                        </a>
                        , or make an account there. A trial account can only call numbers you&apos;ve checked, so add a card before calling prospects.
                      </li>
                      <li>Copy the Account SID and the Auth Token from the first page.</li>
                      <li>Paste both here. You can add your own number after that, so you don&apos;t have to buy one.</li>
                    </ol>
                    <TextField name="accountSid" label="Account SID" autoComplete="off" spellCheck={false} required />
                    <TextField name="authToken" label="Auth Token" type="password" autoComplete="off" spellCheck={false} required />
                    <div className="flex justify-end">
                      <SubmitButton>Connect</SubmitButton>
                    </div>
                  </DialogBody>
                </ActionForm>
              </DialogContent>
            </Dialog>
            {connected && (
              <RunButton run={disconnectVoiceAction} variant="danger-ghost" confirm="Disconnect Twilio? The dialer goes back to calling through your own phone.">
                Disconnect
              </RunButton>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/** Twilio rings the number and asks for a code, so nobody can show a number that isn't theirs. */
function AddOwnNumber() {
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState<{ e164: string; code: string } | null>(null);
  const [missing, setMissing] = useState(false);
  const toggle = (on: boolean) => {
    setOpen(on);
    setCheck(null);
    setMissing(false);
  };
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger asChild>
        <Button>Add your own number</Button>
      </DialogTrigger>
      <DialogContent title="Add your own number" description="People you call from Squall see this number, and call it back.">
        {check ? (
          <DialogBody className="space-y-4 text-body">
            <p>Twilio is calling {formatPhone(check.e164)}. Answer it and type this code on the phone:</p>
            <p className="text-figure font-semibold tabular-nums">{check.code}</p>
            {missing && (
              <p role="alert" className="text-small text-danger">
                Twilio hasn&apos;t confirmed that number yet. Wait a few seconds and press the button again, or close this and start over for a new call.
              </p>
            )}
            <div className="flex justify-end">
              <RunButton
                run={refreshVoiceAction}
                onDone={(s) => {
                  if (!s.ok) return;
                  if ((s.data as string[]).includes(check.e164)) toggle(false);
                  else setMissing(true);
                }}
              >
                I typed the code
              </RunButton>
            </div>
          </DialogBody>
        ) : (
          <ActionForm action={checkOwnNumberAction} onSuccess={(s) => setCheck(s.data as { e164: string; code: string })}>
            <DialogBody className="space-y-4 text-body">
              <FormError />
              <p className="text-muted-foreground">Have that phone with you. Twilio calls it once to check that it&apos;s yours.</p>
              <TextField name="phone" label="Phone number" type="tel" placeholder="(902) 555-0100" required />
              <div className="flex justify-end">
                <SubmitButton>Call it now</SubmitButton>
              </div>
            </DialogBody>
          </ActionForm>
        )}
      </DialogContent>
    </Dialog>
  );
}
