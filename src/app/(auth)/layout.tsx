import type { ReactNode } from "react";
import { SquallMark } from "@/components/brand/squall-mark";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10">
      <div className="mb-6 flex items-center gap-2.5">
        <SquallMark size={36} />
        <span className="text-[18px] font-semibold tracking-tight">Squall</span>
      </div>
      <div className="w-full max-w-[400px] rounded-lg border border-border bg-surface p-6 shadow-sm sm:p-7">{children}</div>
    </div>
  );
}
