"use client";
import Link from "next/link";
import { useTransition } from "react";
import { Receipt } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { invoiceFromJobAction } from "../../invoices/actions";

export function JobInvoiceButton({
  jobId,
  invoice,
}: {
  jobId: string;
  invoice: { id: string; number: number } | null;
}) {
  const [pending, start] = useTransition();
  if (invoice)
    return (
      <Link
        href={`/invoices/${invoice.id}`}
        className={buttonVariants({ variant: "secondary", size: "lg" })}
      >
        <Receipt /> Invoice #{invoice.number}
      </Link>
    );
  return (
    <Button
      variant="secondary"
      size="lg"
      loading={pending}
      onClick={() =>
        start(async () => {
          const r = await invoiceFromJobAction(jobId);
          if (r && !r.ok) toast.error(r.message);
        })
      }
    >
      <Receipt /> Create invoice
    </Button>
  );
}
