"use client";
import { useRouter } from "next/navigation";
import { SignForm } from "@/components/crm/sign-form";
import { signStaffAction } from "./actions";

export function StaffSign({ token, name, minor, guardianName }: { token: string; name: string; minor: boolean; guardianName: string }) {
  const router = useRouter();
  return (
    <SignForm
      defaultName={name}
      signerLabel="the employee signs"
      minor={minor}
      guardianName={guardianName}
      agreeText={minor ? "We have read and agree to this agreement." : "I have read and agree to this agreement."}
      submit={(v) => signStaffAction({ token, ...v })}
      onDone={() => router.refresh()}
    />
  );
}
