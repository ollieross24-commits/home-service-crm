"use client";
import { Sparkles } from "lucide-react";
import { RunButton } from "@/components/run-button";
import { openMyDemoAction } from "../settings/platform/actions";

/** For new owners: a fully loaded made-up business to see what Squall looks like with a year of work in it. */
export function DemoPrompt({ hasDemo }: { hasDemo: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3">
      <Sparkles className="size-5 shrink-0 text-primary" aria-hidden />
      <p className="min-w-0 flex-1 text-[13.5px]">
        <span className="font-medium">See Squall fully loaded.</span> <span className="text-muted-foreground">A made-up business with a year of jobs, customers, sales and payroll. Nothing in it is sent to anyone.</span>
      </p>
      <RunButton run={openMyDemoAction} variant="secondary" size="sm">
        {hasDemo ? "Open demo" : "Open a demo"}
      </RunButton>
    </div>
  );
}
