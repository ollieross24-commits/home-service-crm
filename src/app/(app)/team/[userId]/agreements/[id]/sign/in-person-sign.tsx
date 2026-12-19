"use client";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { SignForm } from "@/components/crm/sign-form";
import { signStaffInPersonAction } from "../../../agreements-actions";

export function InPersonSign({ userId, id, ids, name, minor, guardianName }: { userId: string; id: string; ids: string[]; name: string; minor: boolean; guardianName: string }) {
  const router = useRouter();
  return (
    <SignForm
      defaultName={name}
      signerLabel="the employee signs"
      minor={minor}
      guardianName={guardianName}
      printName
      agreeText={`${minor ? "We have" : "I have"} read and agree to ${ids.length > 1 ? `all ${ids.length} of these documents` : "this agreement"}.`}
      submit={(v) => signStaffInPersonAction(userId, { id, ids, ...v })}
      onDone={() => {
        toast.success("Signed. PDF copies are saved on their profile and emailed to them.");
        router.push(`/team/${userId}`);
      }}
    />
  );
}
