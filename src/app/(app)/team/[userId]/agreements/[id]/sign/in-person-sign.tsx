"use client";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { SignForm } from "@/components/crm/sign-form";
import { signStaffInPersonAction } from "../../../agreements-actions";

export function InPersonSign({ userId, id, name, minor, guardianName }: { userId: string; id: string; name: string; minor: boolean; guardianName: string }) {
  const router = useRouter();
  return (
    <SignForm
      defaultName={name}
      signerLabel="the employee signs"
      minor={minor}
      guardianName={guardianName}
      agreeText={minor ? "We have read and agree to this agreement." : "I have read and agree to this agreement."}
      submit={(v) => signStaffInPersonAction(userId, { id, ...v })}
      onDone={() => {
        toast.success("Signed. A PDF copy is saved on their profile and emailed to them.");
        router.push(`/team/${userId}`);
      }}
    />
  );
}
