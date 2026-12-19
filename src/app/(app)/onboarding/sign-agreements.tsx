"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { SignForm } from "@/components/crm/sign-form";
import { Checkbox } from "@/components/ui/switch";
import { signOnboardingAgreementsAction } from "./actions";

/** Everything still waiting for a signature. Tick what you've read, print your name once, and it signs them all. */
export function SignAgreements({ items, name }: { items: { id: string; title: string }[]; name: string }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>(items.map((i) => i.id));
  const chosen = items.filter((i) => picked.includes(i.id));
  return (
    <div className="space-y-4">
      {items.length > 1 && (
        <fieldset className="space-y-2 rounded-lg border border-border bg-surface p-4">
          <legend className="px-1 text-[14px] font-semibold">Sign these {items.length} agreements together</legend>
          {items.map((i) => (
            <label key={i.id} className="flex min-h-10 items-center gap-3 text-[14.5px]">
              <Checkbox checked={picked.includes(i.id)} onCheckedChange={(v) => setPicked((p) => (v === true ? [...p, i.id] : p.filter((x) => x !== i.id)))} />
              {i.title}
            </label>
          ))}
        </fieldset>
      )}
      <SignForm
        defaultName={name}
        signerLabel="you sign"
        printName
        agreeText={chosen.length > 1 ? `I have read and agree to all ${chosen.length} of these agreements.` : `I have read and agree to ${chosen[0]?.title ?? "this agreement"}.`}
        submit={async (v) => {
          if (chosen.length === 0) return { ok: false, message: "Tick at least one agreement to sign." };
          return signOnboardingAgreementsAction({ itemIds: chosen.map((i) => i.id), signerName: v.signerName, signatureImage: v.signatureImage });
        }}
        onDone={() => {
          toast.success(chosen.length > 1 ? `Signed ${chosen.length} agreements` : "Signed");
          router.refresh();
        }}
      />
    </div>
  );
}
