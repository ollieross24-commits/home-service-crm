import { AgreementText } from "@/components/crm/agreement-text";
import { Checkbox } from "@/components/ui/switch";
import { formatMoney } from "@/lib/money";
import { dueAtSigning, payWords, proposalTotals, type ProposalBody, type ProposalItem } from "@/lib/proposals";
import { cn } from "@/lib/utils";
import { formatDay } from "@/lib/dates";

export type ProposalDoc = {
  number: number | null;
  title: string;
  body: ProposalBody;
  company: string;
  contactName: string | null;
  owner: string | null;
  /** Already written out, like "December 24, 2026". */
  date: string | null;
  validUntil: string | null;
  org: { name: string; logoUrl: string | null; phone: string | null; email: string | null; currency: string };
};

/** The proposal itself. The editor's preview, the page a prospect signs and the signed copy are all this. */
export function ProposalDocument({ doc: d, chosen, onChoose, children }: { doc: ProposalDoc; chosen: string[]; onChoose?: (id: string, on: boolean) => void; children?: React.ReactNode }) {
  const t = proposalTotals(d.body, chosen);
  const money = (c: number) => formatMoney(c, d.org.currency);
  const groups = [
    { key: "once", title: "One time", items: d.body.items.filter((i) => !i.monthly), sum: t.once, unit: "once" },
    { key: "month", title: "Every month", items: d.body.items.filter((i) => i.monthly), sum: t.monthly, unit: "a month" },
  ].filter((g) => g.items.length);
  const due = dueAtSigning(d.body, chosen).now;
  const tax = d.body.taxBps ? `${d.body.taxName || "Tax"} (${d.body.taxBps / 100}%)` : null;
  return (
    <article className="rounded-lg border border-border bg-surface px-5 py-7 sm:px-10 sm:py-10 print:border-0 print:p-0">
      <header className="flex items-start justify-between gap-6">
        {d.org.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={d.org.logoUrl} alt={d.org.name} className="max-h-12 max-w-44 object-contain object-left" />
        ) : (
          <p className="text-title font-semibold">{d.org.name}</p>
        )}
        <div className="text-right text-small leading-5 text-muted-foreground">
          {d.number !== null && <p>Proposal {d.number}</p>}
          {d.date && <p>{d.date}</p>}
        </div>
      </header>

      <h1 className="mt-12 max-w-[20ch] text-[30px] font-semibold leading-[1.12] tracking-[-0.02em] text-balance sm:text-[40px]">{d.title || "Untitled"}</h1>
      <p className="mt-4 text-lead text-muted-foreground">
        For {d.contactName ? `${d.contactName} at ${d.company}` : d.company}
        {d.owner ? `, from ${d.owner}` : ""}
      </p>

      {d.body.sections.map((s) => (
        <section key={s.id} className="mt-9">
          {s.heading && <h2 className="mb-2 text-heading font-semibold">{s.heading}</h2>}
          <div className="max-w-[68ch] [&>div]:text-lead">
            <AgreementText body={s.text} />
          </div>
        </section>
      ))}

      {groups.length > 0 && (
        <section className="mt-10 break-inside-avoid">
          <h2 className="text-heading font-semibold">What it costs</h2>
          {groups.map((g) => (
            <div key={g.key} className="mt-5">
              <h3 className="border-b border-border-strong pb-2 text-body font-medium text-muted-foreground">{g.title}</h3>
              <ul>
                {g.items.map((i) => (
                  <Line key={i.id} item={i} on={!i.optional || chosen.includes(i.id)} onChoose={i.optional ? onChoose : undefined} money={money} />
                ))}
              </ul>
              {tax && g.sum.tax > 0 && (
                <dl className="space-y-1 border-t border-border pt-3 text-body">
                  <Sum label="Subtotal" value={money(g.sum.subtotal)} />
                  <Sum label={tax} value={money(g.sum.tax)} />
                </dl>
              )}
            </div>
          ))}
          <dl aria-live="polite" className={cn("mt-6 grid gap-x-8 gap-y-4 rounded-md bg-surface-2 px-5 py-5", groups.length > 1 && "sm:grid-cols-2")}>
            {groups.map((g) => (
              <div key={g.key}>
                <dt className="text-small text-muted-foreground">{g.key === "once" ? "One time" : d.body.months ? `Every month, for at least ${d.body.months} ${d.body.months === 1 ? "month" : "months"}` : "Every month"}</dt>
                <dd className="mt-0.5 text-figure font-semibold leading-tight tabular-nums tracking-[-0.01em]">{money(g.sum.total)}</dd>
              </div>
            ))}
            {due > 0 && (
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-border-strong pt-4 sm:col-span-full">
                <dt className="text-body">
                  <span className="font-medium">Due when you sign</span>
                  <span className="block text-small text-muted-foreground">{payWords(d.body)}</span>
                </dt>
                <dd className="text-heading font-semibold tabular-nums">{money(due)}</dd>
              </div>
            )}
          </dl>
        </section>
      )}

      {d.body.terms && (
        <section className="mt-10">
          <h2 className="mb-1 text-heading font-semibold">Terms</h2>
          <div className="max-w-[72ch] text-muted-foreground [&_h3]:text-foreground">
            <AgreementText body={d.body.terms} />
          </div>
        </section>
      )}
      {d.validUntil && <p className="mt-8 text-body text-muted-foreground">You can sign this until {formatDay(d.validUntil)}.</p>}
      {children}
    </article>
  );
}

function Line({ item: i, on, onChoose, money }: { item: ProposalItem; on: boolean; onChoose?: (id: string, on: boolean) => void; money: (c: number) => string }) {
  const words = (
    <span className="min-w-0 flex-1">
      <span className="block text-lead font-medium">
        {i.name || "Unnamed line"}
        {i.quantity > 1 && <span className="font-normal text-muted-foreground"> × {i.quantity}</span>}
      </span>
      {i.details && <span className="mt-0.5 block whitespace-pre-line text-body leading-5 text-muted-foreground">{i.details}</span>}
      {i.optional && !onChoose && <span className="mt-0.5 block text-small text-muted-foreground">{on ? "Extra, added" : "Extra, not added"}</span>}
    </span>
  );
  const price = <span className={cn("shrink-0 text-lead tabular-nums", !on && "text-muted-foreground")}>{i.cents ? money(i.quantity * i.cents) : "Included"}</span>;
  if (!onChoose) return <li className="flex items-baseline justify-between gap-6 border-b border-border py-3.5 last:border-b-0">{words}{price}</li>;
  return (
    <li className="border-b border-border last:border-b-0">
      <label className="flex cursor-pointer items-start gap-3 py-3.5">
        <Checkbox checked={on} onCheckedChange={(v) => onChoose(i.id, v === true)} className="mt-1" aria-label={`Add ${i.name}`} />
        {words}
        {price}
      </label>
    </li>
  );
}

function Sum({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-6 text-muted-foreground">
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** The signature under a signed proposal. */
export function SignatureBlock({ name, image, when, note }: { name: string; image: string | null; when: string; note?: string }) {
  return (
    <div className="mt-10 break-inside-avoid border-t border-border pt-5">
      {image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt={`Signature of ${name}`} className="h-16 max-w-64 object-contain object-left dark:rounded dark:bg-white dark:p-1" />
      )}
      <p className="mt-2 text-body font-medium">{name}</p>
      <p className="text-small text-muted-foreground">
        Signed {when}
        {note ? `. ${note}` : ""}
      </p>
    </div>
  );
}
