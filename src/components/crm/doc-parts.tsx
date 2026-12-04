import type { CSSProperties, ReactNode } from "react";
import { formatMoney } from "@/lib/money";
import type { ResolvedDocStyle } from "@/lib/doc-style";
import { cn } from "@/lib/utils";

/** Building blocks shared by invoices and estimates, so both follow the business's chosen look. */

export type DocOrg = {
  name: string;
  phone: string | null;
  email: string | null;
  website?: string | null;
  logoUrl: string | null;
  taxNumber: string | null;
  addressLine1?: string | null;
  city?: string | null;
  province?: string | null;
  postalCode?: string | null;
};

export type DocLine = { id: string; name: string; description: string | null; quantity: number; unitPriceCents?: number | null; lineTotalCents: number };

const accentVar = (s: ResolvedDocStyle) => ({ "--doc-accent": s.accent, "--doc-on-accent": s.onAccent }) as CSSProperties;

export function DocFrame({ s, children }: { s: ResolvedDocStyle; children: ReactNode }) {
  return (
    <article
      style={accentVar(s)}
      className={cn(
        "overflow-hidden rounded-xl border border-border bg-white text-[#1f2937] shadow-sm print:rounded-none print:border-0 print:shadow-none",
        s.font === "serif" && "font-serif",
        s.layout === "bold" && "border-t-[6px] border-t-[var(--doc-accent)]",
        s.layout === "minimal" && "shadow-none",
      )}
    >
      {children}
    </article>
  );
}

/** Business on the left, document title and its dates on the right. Modern puts both on a band of colour. */
export function DocHeader({ s, org, title, number, meta }: { s: ResolvedDocStyle; org: DocOrg; title: string; number: number; meta: string[] }) {
  const band = s.layout === "modern";
  const place = [org.addressLine1, [org.city, org.province].filter(Boolean).join(", "), org.postalCode].filter(Boolean).join(" · ");
  const muted = band ? "opacity-85" : "text-[#6b7280]";
  return (
    <header className={cn("flex flex-col justify-between gap-5 px-5 pt-6 sm:flex-row sm:px-9 sm:pt-9", band && "bg-[var(--doc-accent)] pb-6 text-[var(--doc-on-accent)] sm:pb-8")}>
      <div className="min-w-0">
        {org.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={org.logoUrl} alt={org.name} className={cn("mb-2 w-auto max-w-[220px] object-contain", s.layout === "bold" ? "h-16" : "h-12", band && "rounded bg-white p-1")} />
        ) : (
          <p className={cn("font-bold tracking-tight", s.layout === "bold" ? "text-[24px]" : "text-[19px]", !band && s.layout !== "minimal" && "text-[var(--doc-accent)]")}>{org.name}</p>
        )}
        {org.logoUrl && <p className="text-[14px] font-semibold">{org.name}</p>}
        {place && <p className={cn("text-[12.5px]", muted)}>{place}</p>}
        <p className={cn("text-[12.5px]", muted)}>{[org.phone, org.email, org.website?.replace(/^https?:\/\//, "")].filter(Boolean).join(" · ")}</p>
        {s.showTaxNumber && org.taxNumber && <p className={cn("text-[12px]", muted)}>GST/HST {org.taxNumber}</p>}
      </div>
      <div className="shrink-0 sm:text-right">
        <p className={cn("font-semibold tracking-tight", s.layout === "bold" ? "text-[34px] leading-none text-[var(--doc-accent)]" : "text-[22px]", band && "text-[var(--doc-on-accent)]")}>{title}</p>
        <p className={cn("mt-1 text-[14px] font-medium tabular", muted)}>No. {number}</p>
        {meta.map((m) => (
          <p key={m} className={cn("text-[12.5px]", muted)}>
            {m}
          </p>
        ))}
      </div>
    </header>
  );
}

export function DocBody({ children }: { children: ReactNode }) {
  return <div className="px-5 pb-6 sm:px-9 sm:pb-9">{children}</div>;
}

export function DocLabel({ s, children }: { s: ResolvedDocStyle; children: ReactNode }) {
  return <p className={cn("text-[11.5px] font-semibold", s.layout === "minimal" ? "text-[#6b7280]" : "text-[var(--doc-accent)]")}>{children}</p>;
}

export function DocItems({ s, items, first = "Description", children }: { s: ResolvedDocStyle; items: DocLine[]; first?: string; children?: ReactNode }) {
  const unit = s.showUnitPrice && items.some((i) => i.unitPriceCents !== undefined && i.unitPriceCents !== null);
  const head = s.layout === "minimal" ? "border-b border-[#e5e7eb] text-[#6b7280]" : s.layout === "modern" ? "bg-[color-mix(in_srgb,var(--doc-accent)_10%,white)] text-[#374151]" : "border-b-2 border-[var(--doc-accent)] text-[#374151]";
  return (
    <table className="mt-6 w-full text-[13.5px]">
      <thead>
        <tr className={cn("text-left text-[12px]", head)}>
          <th className="py-2 pl-2 font-semibold">{first}</th>
          {s.showQuantity && <th className="w-14 py-2 text-right font-semibold">Qty</th>}
          {unit && <th className="hidden w-24 py-2 text-right font-semibold sm:table-cell">Price</th>}
          <th className="w-28 py-2 pr-2 text-right font-semibold">Amount</th>
        </tr>
      </thead>
      <tbody>
        {items.map((i) => (
          <tr key={i.id} className="border-b border-[#eef0f3] align-top">
            <td className="py-3 pl-2">
              <p className="font-medium">{i.name}</p>
              {i.description && <p className="whitespace-pre-wrap text-[12.5px] text-[#6b7280]">{i.description}</p>}
            </td>
            {s.showQuantity && <td className="py-3 text-right tabular">{i.quantity}</td>}
            {unit && <td className="hidden py-3 text-right tabular sm:table-cell">{i.unitPriceCents !== null && i.unitPriceCents !== undefined ? formatMoney(i.unitPriceCents) : ""}</td>}
            <td className="py-3 pr-2 text-right tabular">{formatMoney(i.lineTotalCents)}</td>
          </tr>
        ))}
        {children}
      </tbody>
    </table>
  );
}

export function DocTotals({ s, rows, total, due }: { s: ResolvedDocStyle; rows: { label: string; value: string }[]; total: { label: string; value: string }; due?: { label: string; value: string } | null }) {
  return (
    <div className="ml-auto mt-5 w-full max-w-xs space-y-1 text-[13.5px]">
      {rows.map((r) => (
        <div key={r.label} className="flex justify-between">
          <span className="text-[#6b7280]">{r.label}</span>
          <span className="tabular">{r.value}</span>
        </div>
      ))}
      <div className="flex justify-between border-t border-[#e5e7eb] pt-2 text-[16px] font-semibold">
        <span>{total.label}</span>
        <span className="tabular">{total.value}</span>
      </div>
      {due && (
        <div className={cn("mt-1 flex justify-between rounded-md px-2.5 py-2 text-[15px] font-semibold", s.layout === "minimal" ? "bg-[#f3f4f6]" : "bg-[var(--doc-accent)] text-[var(--doc-on-accent)]")}>
          <span>{due.label}</span>
          <span className="tabular">{due.value}</span>
        </div>
      )}
    </div>
  );
}

export function DocSection({ s, title, children, boxed }: { s: ResolvedDocStyle; title: string; children: ReactNode; boxed?: boolean }) {
  return (
    <section className={cn("mt-6", boxed ? "rounded-lg border border-[#e5e7eb] p-3.5" : "border-t border-[#e5e7eb] pt-4")}>
      <DocLabel s={s}>{title}</DocLabel>
      <div className="mt-1 whitespace-pre-wrap text-[12.5px] text-[#4b5563]">{children}</div>
    </section>
  );
}

export function DocFooter({ s }: { s: ResolvedDocStyle }) {
  if (!s.thankYou && !s.footer) return null;
  return (
    <footer className="mt-8 text-center">
      {s.thankYou && <p className={cn("text-[14px] font-medium", s.layout !== "minimal" && "text-[var(--doc-accent)]")}>{s.thankYou}</p>}
      {s.footer && <p className="mt-2 whitespace-pre-wrap text-[11.5px] text-[#9ca3af]">{s.footer}</p>}
    </footer>
  );
}
