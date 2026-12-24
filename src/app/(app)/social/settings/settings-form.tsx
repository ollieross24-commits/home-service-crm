"use client";
import { useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/misc";
import { namesOf, NETWORKS, type Network } from "@/lib/social";
import { useRun } from "@/lib/use-run";
import { connectHookAction, disconnectHookAction, saveSettingsAction, testHookAction } from "../actions";
import { NetPicker, NetTile } from "../net";

type Props = { networks: Network[]; pages: Partial<Record<Network, string>>; hook: { service: "Make" | "Zapier"; networks: Network[] } | null; canConnect: boolean };
/** What arrives in Make or Zapier, by the names people will look for there. */
const FIELDS = [
  ["network", "Which page it's for, like facebook"],
  ["text", "The words, with the link where that network allows it"],
  ["picture", "Address of the first picture"],
  ["pictures", "All of them, as a list"],
  ["link", "The link by itself, for Google's button"],
  ["test", "true when it's only a test"],
];

export function SocialSettingsForm({ networks, pages, hook, canConnect }: Props) {
  const { pending, run } = useRun();
  const [nets, setNets] = useState(networks);
  const [urls, setUrls] = useState(pages);
  const [address, setAddress] = useState("");
  const [auto, setAuto] = useState<Network[]>(hook?.networks ?? networks.filter((n) => n !== "nextdoor"));
  return (
    <>
      <PageHeader
        title="Social post settings"
        description={
          <Link href="/social" className="underline underline-offset-4 hover:text-foreground">
            Back to social posts
          </Link>
        }
      />
      <div className="max-w-3xl space-y-6">
        <Card>
          <CardHeader title="Where you post" description="These are picked for you on a new post. With your page's address, the posting buttons open the right page." />
          <CardBody className="space-y-5">
            <NetPicker value={nets} onChange={setNets} />
            {nets.length > 0 && (
              <div className="space-y-3">
                {NETWORKS.filter((n) => nets.includes(n.key) && n.key !== "x").map((n) => (
                  <Field key={n.key} label={<span className="flex items-center gap-2"><NetTile n={n.key} size={16} /> <span aria-hidden>{n.hint}</span></span>}>
                    <Input type="url" value={urls[n.key] ?? ""} onChange={(e) => setUrls((u) => ({ ...u, [n.key]: e.target.value }))} placeholder={n.example} aria-label={`${n.name} address`} />
                  </Field>
                ))}
              </div>
            )}
            <Button loading={pending} onClick={() => run(() => saveSettingsAction({ networks: nets, pages: urls }))}>
              Save
            </Button>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Post by itself, through Make or Zapier"
            description="Optional. Without it you get a reminder and post by hand."
            actions={hook ? <Badge tone="success">{hook.service} connected</Badge> : <Badge>Off</Badge>}
          />
          <CardBody className="space-y-5 text-[13.5px]">
            <p className="max-w-[68ch] text-muted-foreground">
              Facebook, Instagram and the others only let approved apps post for you. Make and Zapier are approved, so Squall hands them the post and they put it on your page. Make has a free plan. Zapier&apos;s webhooks need a paid one.
            </p>
            <ol className="max-w-[68ch] list-decimal space-y-2 pl-5 marker:text-muted-foreground">
              <li>In Make, start a new scenario with Webhooks, then Custom webhook, and copy its address. In Zapier it&apos;s Webhooks by Zapier, then Catch Hook.</li>
              <li>Paste the address below, pick the pages, connect, and send a test so it learns what a post looks like.</li>
              <li>Add a step for each page, like Facebook Pages, Create a post. Let it run only when network is that page and test is false.</li>
              <li>Turn the scenario on. From then on, a post marked &ldquo;Post it by itself&rdquo; goes out at its time.</li>
            </ol>
            <details className="max-w-[68ch]">
              <summary className="cursor-pointer font-medium">What each post contains</summary>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
                {FIELDS.map(([k, what]) => (
                  <div key={k} className="contents">
                    <dt className="font-mono text-[12.5px]">{k}</dt>
                    <dd className="text-muted-foreground">{what}</dd>
                  </div>
                ))}
              </dl>
            </details>
            {canConnect ? (
              <div className="space-y-4 border-t border-border pt-5">
                <Field label="Webhook address" hint={hook ? "Saved and kept private. Paste a new one only to change it." : "Anyone with this address can send to it, so we store it encrypted and never show it again."}>
                  <Input type="url" autoComplete="off" spellCheck={false} value={address} onChange={(e) => setAddress(e.target.value)} placeholder={hook ? "••••••••••••" : "https://hook.us1.make.com/..."} />
                </Field>
                <div>
                  <p className="mb-2 text-[13px] font-medium">Pages it posts to</p>
                  <NetPicker value={auto} onChange={setAuto} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button loading={pending} disabled={!auto.length || (!hook && !address.trim())} onClick={() => run(() => connectHookAction({ url: address, networks: auto }), () => setAddress(""))}>
                    {hook ? "Save" : "Connect"}
                  </Button>
                  {hook && (
                    <>
                      <Button variant="secondary" disabled={pending} onClick={() => run(testHookAction)}>
                        Send a test
                      </Button>
                      <Button variant="ghost" disabled={pending} onClick={() => run(disconnectHookAction)}>
                        Disconnect
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <p className="border-t border-border pt-4 text-muted-foreground">{hook ? `It posts to ${namesOf(hook.networks)}. ` : ""}Only someone who can send campaigns can change this.</p>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
