"use client";
import { RunButton } from "@/components/run-button";
import { Alert } from "@/components/ui/misc";
import type { ActionState } from "@/lib/action-state";
import { betterEmail } from "@/lib/email-typo";
import type { AddressProblem } from "@/lib/email-problems";

/** Why emails to somebody stopped, and the way out when the address may be fine after all. */
export function EmailProblem({ problem, retry }: { problem: AddressProblem; retry?: () => Promise<ActionState> }) {
  const spam = problem.kind === "spam";
  if (problem.kind === "nowhere") {
    const meant = betterEmail(problem.address);
    return (
      <Alert tone="warning" title={<><span className="break-words">{problem.address}</span> can&apos;t get email</>}>
        <p>
          {problem.reason} It&apos;s probably misspelled. {meant ? <>Did you mean <span className="break-words font-medium text-foreground">{meant}</span>? Change it in their details.</> : "Ask them for the right address."}
        </p>
        {retry && (
          <RunButton size="sm" variant="secondary" className="mt-2" run={retry}>
            Check it again
          </RunButton>
        )}
      </Alert>
    );
  }
  return (
    <Alert tone="warning" title={spam ? "They marked an email from you as spam" : <>Emails to <span className="break-words">{problem.address}</span> come back</>}>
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
