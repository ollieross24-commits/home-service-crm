"use client";
import { RunButton } from "@/components/run-button";
import { Alert } from "@/components/ui/misc";
import type { ActionState } from "@/lib/action-state";
import type { AddressProblem } from "@/lib/email-problems";

/** Why emails to somebody stopped, and the way out when the address may be fine after all. */
export function EmailProblem({ problem, retry }: { problem: AddressProblem; retry?: () => Promise<ActionState> }) {
  const spam = problem.kind === "spam";
  return (
    <Alert tone="warning" title={spam ? "They marked an email from you as spam" : <>Emails to <span className="break-all">{problem.address}</span> come back</>}>
      <p>{spam ? "Squall won't email them again. Call or text them instead." : `${problem.reason} Squall stopped emailing it, because mail services trust you less when you keep trying.`}</p>
      {!spam && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          {problem.canRetry ? (
            <>
              {retry && (
                <RunButton size="sm" variant="secondary" run={retry}>
                  Try this address again
                </RunButton>
              )}
              <span>Got a new address? Change it in their details.</span>
            </>
          ) : (
            <span>It came back several times, so ask them for another address.</span>
          )}
        </div>
      )}
    </Alert>
  );
}
