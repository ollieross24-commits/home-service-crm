"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { cancelAction, deleteAction, launchAction } from "../actions";

export function LaunchPanel({ id, canDelete }: { id: string; canDelete: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [when, setWhen] = useState("");
  const [ok, setOk] = useState(false);
  return (
    <Card>
      <CardHeader title="Send" description="The audience is locked in when sending starts. Anyone who unsubscribes before their message goes out is skipped." />
      <CardBody className="space-y-3">
        <Field label="Send later (optional)" htmlFor="c-when">
          <Input id="c-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="max-w-60" />
        </Field>
        <label className="flex items-center gap-2 text-[13.5px]">
          <Checkbox checked={ok} onCheckedChange={(v) => setOk(v === true)} aria-label="I've checked the message and audience" /> I&apos;ve checked the message and audience
        </label>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!ok}
            loading={pending}
            onClick={() =>
              start(async () => {
                const r = await launchAction(id, when ? new Date(when).toISOString() : null);
                r.ok ? toast.success(r.message) : toast.error(r.message);
                router.refresh();
              })
            }
          >
            <Send /> {when ? "Schedule" : "Send now"}
          </Button>
          {canDelete && (
            <Button
              variant="ghost"
              loading={pending}
              onClick={() => {
                if (confirm("Delete this draft?")) start(async () => void (await deleteAction(id)));
              }}
            >
              <Trash2 /> Delete draft
            </Button>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

export function StopButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="danger"
      loading={pending}
      onClick={() => {
        if (confirm("Stop this campaign? Messages not yet sent won't go out."))
          start(async () => {
            const r = await cancelAction(id);
            r.ok ? toast.success(r.message) : toast.error(r.message);
            router.refresh();
          });
      }}
    >
      <Square /> Stop
    </Button>
  );
}
