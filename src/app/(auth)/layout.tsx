import type { ReactNode } from "react";
import { Gust } from "@/components/brand/gust";
import { SquallMark } from "@/components/brand/squall-mark";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <div className="gust-panel relative flex h-36 shrink-0 items-start overflow-hidden px-5 pt-5 sm:px-8 lg:h-auto lg:min-h-dvh lg:flex-col lg:items-start lg:justify-between lg:p-10">
        <Gust className="absolute bottom-0 right-2 h-20 w-auto overflow-visible lg:bottom-auto lg:right-[6%] lg:top-1/2 lg:h-auto lg:w-[80%] lg:-translate-y-1/2" />
        <div className="relative flex items-center gap-2.5">
          <SquallMark size={36} />
          <span className="text-heading font-semibold tracking-tight">Squall</span>
        </div>
        <p className="relative hidden max-w-sm text-page font-medium leading-snug tracking-tight lg:block">Quotes, jobs, crews and invoices for home service businesses</p>
      </div>
      <div className="flex flex-1 justify-center px-5 py-10 sm:px-8 lg:items-center">
        <div className="w-full max-w-[400px]">{children}</div>
      </div>
    </div>
  );
}
