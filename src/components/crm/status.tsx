import { Badge } from "@/components/ui/badge";

const JOB: Record<string, { label: string; tone: "neutral" | "primary" | "success" | "warning" | "danger" | "info" }> = {
  unscheduled: { label: "Unscheduled", tone: "warning" },
  scheduled: { label: "Scheduled", tone: "primary" },
  rescheduled: { label: "Rescheduled", tone: "info" },
  en_route: { label: "En route", tone: "info" },
  started: { label: "In progress", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

const ESTIMATE: Record<string, { label: string; tone: "neutral" | "primary" | "success" | "warning" | "danger" | "info" }> = {
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "info" },
  viewed: { label: "Viewed", tone: "primary" },
  accepted: { label: "Accepted", tone: "success" },
  converted: { label: "Converted", tone: "success" },
  declined: { label: "Declined", tone: "danger" },
  expired: { label: "Expired", tone: "warning" },
};

const PAYMENT: Record<string, { label: string; tone: "neutral" | "success" | "warning" | "danger" }> = {
  unpaid: { label: "Unpaid", tone: "neutral" },
  partial: { label: "Partly paid", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  refunded: { label: "Refunded", tone: "danger" },
};

export function JobStatusBadge({ status }: { status: string }) {
  const s = JOB[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function EstimateStatusBadge({ status }: { status: string }) {
  const s = ESTIMATE[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function PaymentBadge({ status }: { status: string }) {
  const s = PAYMENT[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export const JOB_STATUS_LABEL = Object.fromEntries(Object.entries(JOB).map(([k, v]) => [k, v.label]));

const INVOICE: Record<string, { label: string; tone: "neutral" | "primary" | "success" | "warning" | "danger" | "info" }> = {
  draft: { label: "Draft", tone: "neutral" },
  open: { label: "Unpaid", tone: "info" },
  partially_paid: { label: "Partly paid", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  void: { label: "Void", tone: "neutral" },
};

export function InvoiceStatusBadge({ status, overdue }: { status: string; overdue?: boolean }) {
  if (overdue) return <Badge tone="danger">Overdue</Badge>;
  const s = INVOICE[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
