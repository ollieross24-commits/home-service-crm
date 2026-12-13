"use client";
import { useRef, useState, useTransition } from "react";
import { CheckCircle2 } from "lucide-react";
import { SignaturePad, type SignaturePadHandle } from "@/components/crm/signature-pad";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/switch";
import { Alert } from "@/components/ui/misc";

export type SignValues = {
  signerName: string;
  signatureImage: string;
  guardianName?: string;
  guardianSignature?: string;
  agree: true;
};

/**
 * Name, signature pad and agree box. For a minor it asks for the parent or guardian first, then the signer.
 * Used for emailed links and for signing in person on the owner's device.
 */
export function SignForm({
  defaultName,
  signerLabel,
  minor,
  guardianName: guardianDefault,
  agreeText,
  submit,
  onDone,
}: {
  defaultName: string;
  signerLabel: string;
  minor?: boolean;
  guardianName?: string;
  agreeText: string;
  submit: (v: SignValues) => Promise<{ ok: boolean | null; message?: string }>;
  onDone: () => void;
}) {
  const pad = useRef<SignaturePadHandle>(null);
  const gpad = useRef<SignaturePadHandle>(null);
  const [name, setName] = useState(defaultName);
  const [gname, setGname] = useState(guardianDefault ?? "");
  const [agree, setAgree] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-5 rounded-lg border border-border bg-surface p-5 sm:p-6">
      <h2 className="text-[17px] font-semibold">Sign the agreement</h2>
      {minor && (
        <div className="space-y-3 rounded-md border border-border bg-muted/40 p-4">
          <div>
            <p className="text-[14px] font-medium">Step 1: parent or guardian co-signer</p>
            <p className="text-[12.5px] text-muted-foreground">An adult with legal authority over the employee signs first.</p>
          </div>
          <Field label="Parent or guardian's full name" required>
            <Input value={gname} onChange={(e) => setGname(e.target.value)} autoComplete="off" />
          </Field>
          <SignaturePad ref={gpad} />
        </div>
      )}
      <div className="space-y-3">
        {minor && <p className="text-[14px] font-medium">Step 2: {signerLabel}</p>}
        <Field label={minor ? "Employee's full name" : "Your full name"} required>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </Field>
        <SignaturePad ref={pad} />
      </div>
      <label className="flex items-start gap-2 text-[13.5px]">
        <Checkbox checked={agree} onCheckedChange={(v) => setAgree(v === true)} className="mt-0.5" />
        <span>{agreeText}</span>
      </label>
      {err && <Alert tone="danger">{err}</Alert>}
      <Button
        size="lg"
        className="w-full"
        loading={pending}
        onClick={() => {
          if (minor) {
            if (gname.trim().length < 2) return setErr("Type the parent or guardian's full name.");
            if (gpad.current?.isEmpty()) return setErr("The parent or guardian needs to sign in their box.");
          }
          if (name.trim().length < 2) return setErr("Type the full name.");
          if (pad.current?.isEmpty()) return setErr("Please sign in the box.");
          if (!agree) return setErr("Please tick the box to agree.");
          setErr(null);
          start(async () => {
            const r = await submit({
              signerName: name,
              signatureImage: pad.current!.toDataUrl(),
              guardianName: minor ? gname : undefined,
              guardianSignature: minor ? gpad.current!.toDataUrl() : undefined,
              agree: true,
            });
            if (r.ok) onDone();
            else setErr(r.message ?? "That didn't work. Try again.");
          });
        }}
      >
        <CheckCircle2 /> Sign agreement
      </Button>
    </div>
  );
}
