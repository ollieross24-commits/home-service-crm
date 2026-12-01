import type { Metadata } from "next";
import { Suspense } from "react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listExpenseCategories, listExpenses } from "@/server/domain/expenses";
import { PageHeader } from "@/components/ui/misc";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { formatInTz } from "@/lib/dates";
import { ExpensesView } from "./expenses-view";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ q?: string; category?: string; month?: string; page?: string; new?: string }> }) {
  const actor = await requirePagePermission("expenses.view");
  const sp = await searchParams;
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : formatInTz(new Date(), actor.timezone, "yyyy-MM");
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  const [d, cats] = await Promise.all([
    listExpenses(actor, { q: sp.q, categoryId: sp.category, from: sp.month === "all" ? undefined : `${month}-01`, to: sp.month === "all" ? undefined : `${next}-01`, page: Number(sp.page) || 1 }),
    listExpenseCategories(actor),
  ]);
  const months = Array.from({ length: 12 }, (_, i) => {
    const dt = new Date(Date.UTC(y, m - 1 - i + (formatInTz(new Date(), actor.timezone, "yyyy-MM") === month ? 0 : 0), 1));
    return dt.toISOString().slice(0, 7);
  });
  return (
    <>
      <PageHeader title="Expenses" description="What the business spends, with receipts and the HST you can claim back." />
      <div className="mb-3 flex flex-wrap gap-2">
        <Suspense>
          <UrlSearchInput placeholder="Search vendor or note" className="min-w-52 flex-1" />
          <UrlSelect param="month" label="Month" options={[...months.map((mo) => ({ value: mo === formatInTz(new Date(), actor.timezone, "yyyy-MM") ? "" : mo, label: new Date(`${mo}-15`).toLocaleString("en-CA", { month: "long", year: "numeric" }) })), { value: "all", label: "All time" }]} />
          <UrlSelect param="category" label="Category" options={[{ value: "", label: "All categories" }, ...cats.map((c) => ({ value: c.id, label: c.name }))]} />
        </Suspense>
      </div>
      <ExpensesView
        rows={d.rows.map((r) => ({
          id: r.expense.id,
          vendor: r.expense.vendor,
          description: r.expense.description,
          categoryId: r.expense.categoryId,
          categoryName: r.categoryName,
          amountCents: r.expense.amountCents,
          taxCents: r.expense.taxCents,
          totalCents: r.expense.totalCents,
          incurredOn: r.expense.incurredOn,
          paymentMethod: r.expense.paymentMethod,
          paidFrom: r.expense.paidFrom,
          receiptFileId: r.expense.receiptFileId,
        }))}
        categories={cats.filter((c) => c.active).map((c) => ({ id: c.id, name: c.name }))}
        totals={{ amountCents: d.amountCents, taxCents: d.taxCents, count: d.total }}
        byCategory={d.byCategory}
        perms={{ create: can(actor, "expenses.create"), edit: can(actor, "expenses.edit"), del: can(actor, "expenses.delete"), manage: can(actor, "accounting.manage") }}
        openNew={sp.new === "1"}
        today={formatInTz(new Date(), actor.timezone, "yyyy-MM-dd")}
      />
    </>
  );
}
