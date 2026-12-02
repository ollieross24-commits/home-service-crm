"use server";
import { requireActor } from "@/server/auth/context";
import { createExpense, createExpenseCategory, deleteExpense, updateExpense } from "@/server/domain/expenses";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function saveExpenseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    const base = {
      vendor: o.vendor,
      description: o.description,
      categoryId: o.categoryId,
      amount: o.amount,
      tax: o.tax || "0",
      incurredOn: o.incurredOn,
      paymentMethod: (o.paymentMethod || "card") as "card",
      paidFrom: (o.paidFrom || "bank") as "bank",
      receiptFileId: o.receiptFileId || null,
      jobId: o.jobId || null,
    };
    const actor = await requireActor();
    return fromResult(o.id ? await updateExpense(actor, { ...base, id: o.id }) : await createExpense(actor, base), "Expense saved", o.jobId ? ["/expenses", `/jobs/${o.jobId}`] : "/expenses");
  });
}

export async function deleteExpenseAction(id: string) {
  return fromResult(await deleteExpense(await requireActor(), { id }), "Expense deleted", "/expenses");
}

export async function addCategoryAction(name: string) {
  return fromResult(await createExpenseCategory(await requireActor(), { name }), "Category added", "/expenses");
}
