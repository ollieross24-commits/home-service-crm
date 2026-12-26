import { Badge } from "@/components/ui/badge";

export const STATUS_LABEL: Record<string, string> = {
  trialing: "Trial",
  active: "Paying",
  past_due: "Payment failed",
  canceled: "Cancelled",
  comped: "Free (comped)",
  exempt: "Platform owner",
};

const TONE: Record<string, "success" | "primary" | "warning" | "danger" | "neutral"> = {
  active: "success",
  trialing: "primary",
  past_due: "warning",
  canceled: "neutral",
  comped: "success",
  exempt: "neutral",
};

export function StatusBadge({ status, suspended }: { status: string; suspended?: boolean }) {
  if (suspended) return <Badge tone="danger">Suspended</Badge>;
  return <Badge tone={TONE[status] ?? "neutral"}>{STATUS_LABEL[status] ?? status}</Badge>;
}

/** What happened, in words, for the activity log. */
export function describe(action: string, detail: Record<string, unknown>): string {
  const d = detail as Record<string, never>;
  switch (action) {
    case "business.edit":
      return `Edited ${Object.keys(detail).join(", ").replace("adminNote", "private note")}`;
    case "business.extend_trial":
      return `Added ${d.days} trial day${d.days === 1 ? "" : "s"}`;
    case "business.comp":
      return "Made free for good";
    case "business.uncomp":
      return "Put back on a trial";
    case "business.discount":
      return `Gave ${d.percent}% off ${d.months ? `for ${d.months} month${d.months === 1 ? "" : "s"}` : "for good"}${d.note ? ` (${d.note})` : ""}`;
    case "business.discount_removed":
      return `Removed the ${d.percent}% discount`;
    case "business.suspend":
      return `Suspended: ${d.reason}`;
    case "business.unsuspend":
      return "Lifted the suspension";
    case "business.client_created":
      return `Client account made${d.plan ? ` on ${d.plan}` : ""}`;
    case "person.edit":
      return "Edited their name";
    case "person.ban":
      return `Banned: ${d.reason}`;
    case "person.unban":
      return "Lifted the ban";
    case "person.sign_out":
      return `Signed out everywhere (${d.sessions})`;
    case "staff.add":
      return `Added to staff as ${d.role}`;
    case "staff.role":
      return `Changed role from ${d.from} to ${d.to}`;
    case "staff.remove":
      return `Removed from staff (was ${d.role})`;
    case "ai.give":
      return "Gave them the AI";
    case "ai.take":
      return "Took the AI away";
    default:
      return action;
  }
}

export const fmtDate = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }) : "—");
