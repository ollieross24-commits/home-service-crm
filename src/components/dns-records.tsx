"use client";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";

export type DnsRecord = { type: string; name: string; value: string; priority?: number; status: string };

/** The DNS records to add at the domain's registrar, each with a copy button. */
export function DnsRecords({ records }: { records: DnsRecord[] }) {
  if (!records.length) return null;
  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => toast.success("Copied"), () => toast.error("Couldn't copy"));
  return (
    <ul className="divide-y divide-border rounded-lg border border-border text-[13px]">
      {records.map((r, i) => (
        <li key={i} className="grid gap-1.5 px-3 py-2.5 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto] sm:items-center sm:gap-3">
          <span className="font-medium">
            {r.type}
            {r.priority != null && <span className="text-subtle-foreground"> · {r.priority}</span>}
          </span>
          <div className="min-w-0 space-y-1">
            <button type="button" onClick={() => copy(r.name)} className="block max-w-full truncate text-left text-muted-foreground hover:text-foreground" title="Copy name">
              {r.name}
            </button>
            <button type="button" onClick={() => copy(r.value)} className="block max-w-full truncate text-left font-mono text-[12px] hover:text-primary" title="Copy value">
              {r.value}
            </button>
          </div>
          <Badge tone={r.status === "verified" ? "success" : r.status === "failed" ? "danger" : "warning"}>{r.status === "verified" ? "Found" : r.status === "failed" ? "Wrong" : "Waiting"}</Badge>
        </li>
      ))}
    </ul>
  );
}
