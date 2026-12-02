import type { ReactNode } from "react";
import { SquallMark } from "@/components/brand/squall-mark";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10">
      <div className="mb-6 flex items-center gap-2.5">
        <div className="flex size-9 items-center justify-center rounded-md bg-primary text-[15px] font-bold text-primary-foreground">R</div>
        <span className="text-[16px] font-semibold tracking-tight">Ross&apos; Washes CRM</span>
      </div>
      <div className="w-full max-w-[400px] rounded-lg border border-border bg-surface p-6 shadow-sm sm:p-7">{children}</div>
    </div>
  );
}
