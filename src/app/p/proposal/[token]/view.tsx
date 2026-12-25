"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PrintDocButton } from "@/components/crm/print-doc-button";
import { ProposalDocument, SignatureBlock, type ProposalDoc } from "@/components/crm/proposal-document";
import { SignForm } from "@/components/crm/sign-form";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { formatMoney } from "@/lib/money";
import { dueAtSigning } from "@/lib/proposals";
import { ProposalPayment, type ProposalBill } from "./pay";
import { declineProposalAction, openedAction, signProposalAction } from "./actions";

type Props = { token: string; status: "sent" | "signed" | "declined" | "withdrawn" | "expired"; version: string; start: string[]; phone: string | null; doc: ProposalDoc; bill: ProposalBill | null; canPay: boolean; back: "success" | "cancelled" | null; signature: { name: string; image: string | null; when: string } | null };

export function PublicProposalView({ token, status, version, start, phone, doc, bill, canPay, back, signature }: Props) {
  const router = useRouter();
  const [chosen, setChosen] = useState(start);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, go] = useTransition();
  const open = status === "sent";
  const us = doc.org.name;
  const due = open ? dueAtSigning(doc.body, chosen).now : 0;
  const call = phone ? `Call ${us} at ${phone}` : `Ask ${us}`;

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => void openedAction(token), 2500);
    return () => clearTimeout(t);
  }, [open, token]);

  if (status === "withdrawn")
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Alert title="This proposal isn't open any more">{call} for a new one.</Alert>
      </div>
    );
  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-8 [&>*:not(article)]:print:hidden">
      {status === "signed" && bill && <ProposalPayment token={token} bill={bill} canPay={canPay} back={back} us={us} call={call} />}
      {status === "signed" && !bill && <Alert tone="success" title="Signed. Thank you">{us} will be in touch about what happens next. This page stays here as your copy.</Alert>}
      {status === "declined" && <Alert title="You turned this proposal down">{call} if you change your mind.</Alert>}
      {status === "expired" && <Alert tone="warning" title="This proposal has expired">{call} for an up-to-date one.</Alert>}
      <ProposalDocument doc={doc} chosen={chosen} onChoose={open ? (id, on) => setChosen((c) => (on ? [...c, id] : c.filter((x) => x !== id))) : undefined}>
        {signature && <SignatureBlock {...signature} />}
      </ProposalDocument>
      {open && (
        <SignForm
          title="Sign to go ahead"
          button={due && canPay ? `Sign, then pay ${formatMoney(due, doc.org.currency)}` : "Sign proposal"}
          defaultName={doc.contactName ?? ""}
          signerLabel="You"
          agreeText={`I agree to this proposal and its terms for ${doc.company}, and I'm signing electronically.`}
          submit={({ signerName, signatureImage, agree }) => signProposalAction(token, { version, chosen, signerName, signatureImage, agree })}
          onDone={() => {
            router.refresh();
            window.scrollTo({ top: 0 });
          }}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PrintDocButton />
        {open && !declining && (
          <Button variant="ghost" size="sm" onClick={() => setDeclining(true)}>
            Not for us
          </Button>
        )}
      </div>
      {open && declining && (
        <div className="space-y-3 rounded-lg border border-border bg-surface p-4 sm:p-6">
          <Field label="What would need to change?" htmlFor="pr-why" hint={`You don't have to say. ${us} will see your answer.`}>
            <Textarea id="pr-why" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className="text-[16px]" />
          </Field>
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              loading={pending}
              onClick={() =>
                go(async () => {
                  const r = await declineProposalAction(token, reason);
                  if (r.ok) router.refresh();
                  else setError(r.message ?? "That didn't work. Try again.");
                })
              }
            >
              Turn it down
            </Button>
            <Button variant="ghost" onClick={() => setDeclining(false)}>
              Keep it open
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
