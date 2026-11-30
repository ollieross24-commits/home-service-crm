import type { getJob } from "@/server/domain/jobs";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { fmtTz } from "@/lib/tz-input";

type JobData = Awaited<ReturnType<typeof getJob>>;

export function JobSheet({ data, tz, orgName }: { data: JobData; tz: string; orgName: string }) {
  const { job, customer, address } = data;
  return (
    <section className="break-after-page border border-black/20 p-5 text-[13px] [&:last-child]:break-after-auto">
      <div className="flex justify-between border-b border-black/20 pb-3">
        <div>
          <p className="text-[11px] uppercase tracking-wider">{orgName} · Job sheet</p>
          <p className="text-[18px] font-bold">
            #{job.number} · {customer.displayName}
          </p>
          <p>{job.title}</p>
        </div>
        <div className="text-right">
          <p className="font-semibold">{job.startsAt ? fmtTz(job.startsAt, tz, "EEE MMM d, yyyy") : "Unscheduled"}</p>
          {job.startsAt && (
            <p>
              {fmtTz(job.startsAt, tz, "h:mm a")} – {fmtTz(job.endsAt!, tz, "h:mm a")}
            </p>
          )}
          <p>{data.assignees.filter((a) => a.active).map((a) => a.name).join(", ") || "Unassigned"}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 py-3">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-black/60">Address</p>
          <p>{address ? [address.line1, address.line2, address.city, address.postalCode].filter(Boolean).join(", ") : "—"}</p>
          {address?.accessNotes && <p className="font-semibold">Access: {address.accessNotes}</p>}
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-wider text-black/60">Contact</p>
          <p>{customer.phone ? formatPhone(customer.phone) : "—"}</p>
          <p>{customer.email}</p>
        </div>
      </div>
      {job.instructions && (
        <div className="mb-3 border border-black/30 p-2">
          <p className="font-semibold">Instructions</p>
          <p className="whitespace-pre-wrap">{job.instructions}</p>
        </div>
      )}
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-black/30 text-left">
            <th className="py-1">Service</th>
            <th className="py-1 text-right">Qty</th>
            {data.showPrices && <th className="py-1 text-right">Amount</th>}
          </tr>
        </thead>
        <tbody>
          {data.items.map((i) => (
            <tr key={i.id} className="border-b border-black/10">
              <td className="py-1">
                {i.name}
                {i.description ? ` — ${i.description}` : ""}
              </td>
              <td className="py-1 text-right">{i.quantity}</td>
              {data.showPrices && <td className="py-1 text-right">{formatMoney(i.lineTotalCents)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {data.showPrices && <p className="mt-2 text-right font-semibold">Total (incl. tax): {formatMoney(job.totalCents)}</p>}
      {data.checklist.length > 0 && (
        <div className="mt-3">
          <p className="font-semibold">Checklist</p>
          <ul className="mt-1 columns-2">
            {data.checklist.map((c) => (
              <li key={c.id}>☐ {c.label}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-6 grid grid-cols-2 gap-6 text-[12px]">
        <p className="border-t border-black/40 pt-1">Technician signature</p>
        <p className="border-t border-black/40 pt-1">Customer signature</p>
      </div>
    </section>
  );
}
