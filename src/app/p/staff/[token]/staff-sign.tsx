"use client";
import { useRouter } from "next/navigation";
import { SignForm } from "@/components/crm/sign-form";
import { signStaffAction } from "./actions";

export function StaffSign({ token, name, minor, guardianName, ids }: { token: string; name: string; minor: boolean; guardianName: string; ids: string[] }) {
  const router = useRouter();
  return (
    <SignForm
      defaultName={name}
      signerLabel="the employee signs"
      minor={minor}
      guardianName={guardianName}
      printName
      agreeText={`${minor ? "We have" : "I have"} read and ${minor ? "agree" : "agree"} to ${ids.length > 1 ? `all ${ids.length} of these documents` : "this agreement"}.`}
      submit={(v) => signStaffAction({ token, ids, ...v })}
      onDone={() => router.refresh()}
    />
  );
}
