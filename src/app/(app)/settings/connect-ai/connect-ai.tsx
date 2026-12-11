"use client";
import { useState, useTransition } from "react";
import { formatDistanceToNow } from "date-fns";
import { Plug, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { CopyField } from "../quote-form/copy-field";
import { createMcpLinkAction, revokeMcpLinkAction, setMcpLinkChangesAction } from "./actions";

type Link = { id: string; name: string; allowChanges: boolean; lastUsedAt: string | null; createdAt: string };

/** Connect Claude or ChatGPT to the business. A link acts as you, with your access; the full link is shown only once. */
export function ConnectAi({ links, appUrl }: { links: Link[]; appUrl: string }) {
  const [name, setName] = useState("Claude");
  const [allow, setAllow] = useState(false);
  const [fresh, setFresh] = useState<{ name: string; url: string } | null>(null);
  const [pending, start] = useTransition();
  const make = () =>
    start(async () => {
      const r = await createMcpLinkAction(name, allow);
      const url = (r.data as { url?: string } | undefined)?.url;
      if (r.ok && url) {
        setFresh({ name, url });
        setAllow(false);
      } else toast.error(r.message ?? "Couldn't make the link");
    });
  const revoke = (l: Link) =>
    start(async () => {
      if (!confirm(`Turn off "${l.name}"? Anything using this link stops working.`)) return;
      const r = await revokeMcpLinkAction(l.id);
      if (r.ok) toast.success(r.message ?? "Done");
      else toast.error(r.message ?? "Couldn't turn it off");
    });
  const toggle = (l: Link, v: boolean) =>
    start(async () => {
      const r = await setMcpLinkChangesAction(l.id, v);
      if (!r.ok) toast.error(r.message ?? "Couldn't save");
    });
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Claude & ChatGPT" description="Ask Claude or ChatGPT about your business: today's jobs, who owes you, new leads. They read your CRM through a private link and never message customers." actions={<Plug className="size-5 text-muted-foreground" aria-hidden />} />
        <CardBody className="space-y-4 text-[13.5px]">
          {fresh && (
            <div className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3" role="status">
              <p className="font-medium">Copy your link for “{fresh.name}” now. For your safety it is only shown this once.</p>
              <CopyField label="Link" value={fresh.url} />
              <Button size="sm" variant="ghost" onClick={() => setFresh(null)}>
                I&apos;ve copied it
              </Button>
            </div>
          )}
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
            <Field label="Name this link" htmlFor="mcp-name">
              <Input id="mcp-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
            </Field>
            <label className="flex items-center gap-2 pb-2 text-[13.5px]">
              <Switch checked={allow} onCheckedChange={setAllow} aria-label="Allow adding notes" /> Let it add notes
            </label>
            <Button onClick={make} loading={pending}>
              Make a link
            </Button>
          </div>
          <p className="text-muted-foreground">It sees what you can see in Squall, and prices only if you can. Turning on notes lets it save notes on customers, leads, jobs and estimates. It can never send messages, take payments, delete anything or change settings.</p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Your links" />
        {links.length === 0 ? (
          <CardBody>
            <p className="text-[13.5px] text-muted-foreground">No links yet.</p>
          </CardBody>
        ) : (
          <ul className="divide-y divide-border">
            {links.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13.5px]">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{l.name}</p>
                  <p className="text-[12px] text-muted-foreground">
                    Made {formatDistanceToNow(new Date(l.createdAt), { addSuffix: true })}. {l.lastUsedAt ? `Last used ${formatDistanceToNow(new Date(l.lastUsedAt), { addSuffix: true })}.` : "Not used yet."}
                  </p>
                </div>
                <label className="flex items-center gap-2 text-[13px]">
                  <Switch checked={l.allowChanges} onCheckedChange={(v) => toggle(l, v)} aria-label={`Let ${l.name} add notes`} /> Can add notes
                </label>
                <Button size="icon-sm" variant="ghost" aria-label={`Turn off ${l.name}`} onClick={() => revoke(l)}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader title="How to connect" />
        <CardBody className="space-y-3 text-[13.5px]">
          <div>
            <p className="font-medium">Claude</p>
            <p className="text-muted-foreground">Settings, Connectors, Add custom connector. Paste your link and choose no sign-in.</p>
          </div>
          <div>
            <p className="font-medium">ChatGPT</p>
            <p className="text-muted-foreground">Settings, Apps, Advanced settings, turn on Developer mode, then create an app with your link and No authentication. Which plans can do this changes, so check ChatGPT.</p>
          </div>
          <div>
            <p className="font-medium">Claude Code</p>
            <pre className="mt-1 overflow-auto rounded-lg bg-surface-2 p-3 text-[12px]">claude mcp add --transport http squall {appUrl}/api/mcp/YOUR-LINK-SECRET</pre>
          </div>
          <p className="text-muted-foreground">Treat the link like a password. If it leaks, turn it off here and make a new one.</p>
        </CardBody>
      </Card>
    </div>
  );
}
