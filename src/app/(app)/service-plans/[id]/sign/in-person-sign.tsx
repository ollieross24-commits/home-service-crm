"use client";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { SignForm } from "@/components/crm/sign-form";
import { signPlanInPersonAction } from "../../actions";

export function PlanInPersonSign({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <SignForm
      defaultName={name}
      signerLabel="the customer signs"
      agreeText="I have read and agree to this maintenance agreement."
      submit={(v) => signPlanInPersonAction(id, v)}
      onDone={() => {
        toast.success("Signed. A PDF copy is saved on their profile and emailed to them.");
        router.push(`/service-plans/${id}`);
      }}
    />
  );
}
