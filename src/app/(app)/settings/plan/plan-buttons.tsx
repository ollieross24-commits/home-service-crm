"use client";
import { RunButton } from "@/components/run-button";
import { choosePlanAction, cancelPlanAction, resumePlanAction } from "./actions";

export function CancelButton({ until }: { until: string | null }) {
  return (
    <RunButton run={cancelPlanAction} variant="danger-ghost" confirm={`Cancel your Squall plan? You keep everything${until ? ` until ${until}` : " until the end of this billing period"}, then it stops renewing. Your records stay to look at.`}>
      Cancel plan
    </RunButton>
  );
}

export function ResumeButton() {
  return <RunButton run={resumePlanAction}>Keep my plan</RunButton>;
}

export function ChoosePlanButton({ planKey, name }: { planKey: string; name: string }) {
  return (
    <RunButton run={() => choosePlanAction(planKey)} variant="secondary" size="sm" className="mt-3 w-full">
      Switch to {name}
    </RunButton>
  );
}
