"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { SignaturePad, type SignaturePadHandle } from "@/components/crm/signature-pad";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/switch";
import { Alert } from "@/components/ui/misc";
import { signPlanAction } from "./actions";

export function SignPanel({ token, defaultName }: { token: string; defaultName: string }) {
  const router = useRouter();
  const pad = useRef<SignaturePadHandle>(null);
  const [name, setName] = useState(defaultName);
  const [agree, setAgree] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6">
      <h2 className="text-[17px] font-semibold">Sign the agreement</h2>
      <Field label="Your full name" required>
        <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </Field>
      <SignaturePad ref={pad} />
      <label className="flex items-start gap-2 text-[13.5px]">
        <Checkbox checked={agree} onCheckedChange={(v) => setAgree(v === true)} className="mt-0.5" />
        <span>I have read and agree to this maintenance agreement.</span>
      </label>
      {err && <Alert tone="danger">{err}</Alert>}
      <Button
        size="lg"
        className="w-full"
        loading={pending}
        onClick={() => {
          if (name.trim().length < 2) return setErr("Type your full name.");
          if (pad.current?.isEmpty()) return setErr("Please sign in the box.");
          if (!agree) return setErr("Please tick the box to agree.");
          setErr(null);
          start(async () => {
            const r = await signPlanAction({ token, signerName: name, signatureImage: pad.current!.toDataUrl(), agree });
            if (r.ok) router.refresh();
            else setErr(r.message);
          });
        }}
      >
        <CheckCircle2 /> Sign agreement
      </Button>
    </div>
  );
}
