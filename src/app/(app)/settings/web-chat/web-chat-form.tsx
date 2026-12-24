"use client";
import Link from "next/link";
import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { inkOn } from "@/lib/referral-cards";
import type { WebChatSettings } from "@/lib/web-chat";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import { CopyField } from "../quote-form/copy-field";
import { saveWebChatAction } from "./actions";

type V = Required<WebChatSettings>;

export function WebChatForm({ initial, canEdit, name, code, link }: { initial: V; canEdit: boolean; name: string; code: string; link: string }) {
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const { pending, run } = useRun();
  const set = (x: Partial<V>) => setV((s) => ({ ...s, ...x }));
  const changed = JSON.stringify(v) !== JSON.stringify(saved);
  const fill = { backgroundColor: v.color, color: inkOn(/^#[0-9a-f]{6}$/i.test(v.color) ? v.color : "#0f6b6b") };
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Website chat"
          description="A chat button for your website. Messages land in your Inbox, and what you write back shows up on their screen."
          actions={<Switch checked={v.enabled} onCheckedChange={(enabled) => set({ enabled })} disabled={!canEdit} aria-label="Show the chat on my website" />}
        />
        <CardBody>
          <div className="grid gap-6 md:grid-cols-[1fr_260px]">
            <fieldset disabled={!canEdit} className="space-y-4">
              <Field label="Title">
                <Input value={v.title} onChange={(e) => set({ title: e.target.value })} maxLength={40} />
              </Field>
              <Field label="First message while you're open">
                <Textarea rows={2} value={v.greeting} onChange={(e) => set({ greeting: e.target.value })} maxLength={300} />
              </Field>
              <Field label="First message while you're closed">
                <Textarea rows={2} value={v.away} onChange={(e) => set({ away: e.target.value })} maxLength={300} />
              </Field>
              <p className="text-[12.5px] text-muted-foreground">
                Open and closed follow your <Link href="/settings/hours" className="text-primary hover:underline">hours and holidays</Link>.
              </p>
              <div className="flex flex-wrap gap-4">
                <Field label="Colour">
                  <input type="color" value={v.color} onChange={(e) => set({ color: e.target.value })} className="h-9 w-16 cursor-pointer rounded-md border border-border bg-surface p-1" />
                </Field>
                <Field label="Corner">
                  <Select value={v.side} onChange={(e) => set({ side: e.target.value as V["side"] })}>
                    <option value="right">Bottom right</option>
                    <option value="left">Bottom left</option>
                  </Select>
                </Field>
              </div>
            </fieldset>
            <div aria-hidden="true" className={cn("flex flex-col justify-end gap-3 self-start", v.side === "left" ? "items-start" : "items-end")}>
              <div className="w-full overflow-hidden rounded-xl border border-border bg-surface">
                <div className="px-3.5 py-2.5" style={fill}>
                  <p className="truncate text-[14px] font-semibold">{v.title || "Title"}</p>
                  <p className="truncate text-[12px] opacity-90">{name}</p>
                </div>
                <div className="space-y-2 p-3 text-[13px]">
                  <p className="w-fit max-w-[88%] break-words rounded-xl rounded-bl-sm bg-surface-2 px-3 py-1.5">{v.greeting}</p>
                  <p className="ml-auto w-fit max-w-[88%] rounded-xl rounded-br-sm px-3 py-1.5" style={fill}>Do you have time this week?</p>
                </div>
              </div>
              <span className="grid size-12 place-items-center rounded-full" style={fill}>
                <MessageCircle className="size-5.5" />
              </span>
            </div>
          </div>
        </CardBody>
        {canEdit && (
          <CardFooter>
            <Button loading={pending} disabled={!changed} onClick={() => run(() => saveWebChatAction(v), () => setSaved(v))}>
              Save
            </Button>
          </CardFooter>
        )}
      </Card>
      <Card>
        <CardHeader title="Put it on your website" description={saved.enabled ? "Paste this once, just before the closing body tag or in your site builder's custom code box." : "Switch the chat on and save first. Until then this code shows nothing."} />
        <CardBody className="space-y-4">
          <CopyField label="Code for your website" value={code} multiline />
          <CopyField label="Or share a link to the chat" value={link} openable={saved.enabled} />
        </CardBody>
      </Card>
    </div>
  );
}
