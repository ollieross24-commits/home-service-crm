"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import {
  addRevenue, adjustStock, createPayout, deleteRoute, importRevenueCsv, payPayout, previewPayout, receiveStock, recordVisit, resolveReport, saveMachine,
  saveProduct, saveRoute, saveSite, saveSlots, sellMachine, setMachineStatus, setRouteStatus, voidPayout,
} from "@/server/domain/vending";
import { rotateFeedToken } from "@/server/domain/vending/card-feed";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import { parseCsv } from "@/lib/csv";
import type { ActionState } from "@/lib/action-state";

const P = ["/vending", "/vending/machines", "/vending/locations", "/vending/products", "/vending/routes", "/vending/payouts", "/vending/profit"];

function formAction<T>(cmd: (a: Awaited<ReturnType<typeof requireActor>>, o: never) => Promise<import("@/server/domain/_core/errors").Result<T>>, msg: string, then?: (data: T, o: Record<string, unknown>) => string | null) {
  return async (_: ActionState, fd: FormData): Promise<ActionState> => {
    let go: string | null = null;
    const st = await safeAction(async () => {
      const o = formObject(fd);
      const r = await cmd(await requireActor(), o as never);
      if (r.ok && then) go = then(r.data, o);
      return fromResult(r, msg, P);
    });
    if (go) redirect(go);
    return st;
  };
}

export const saveSiteAction = async (s: ActionState, fd: FormData) => formAction(saveSite, "Location saved", (d, o) => (o.id ? null : `/vending/locations/${d.id}`))(s, fd);
export const saveMachineAction = async (s: ActionState, fd: FormData) => formAction(saveMachine, "Machine saved", (d, o) => (o.id ? null : `/vending/machines/${d.id}`))(s, fd);
export async function saveProductAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd);
    // checkbox: absent means off when editing; new products start active
    const active = o.id ? o.active === true : true;
    return fromResult(await saveProduct(await requireActor(), { ...o, active } as never), "Product saved", P);
  });
}
export const receiveStockAction = async (s: ActionState, fd: FormData) => formAction(receiveStock, "Stock received")(s, fd);
export const adjustStockAction = async (s: ActionState, fd: FormData) => formAction(adjustStock, "Count saved")(s, fd);
export const addRevenueAction = async (s: ActionState, fd: FormData) => formAction(addRevenue, "Sales recorded")(s, fd);
export const createPayoutAction = async (s: ActionState, fd: FormData) => formAction(createPayout, "Payout created")(s, fd);
export const payPayoutAction = async (s: ActionState, fd: FormData) => formAction(payPayout, "Payout recorded as paid")(s, fd);

export async function sellMachineAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let go: string | null = null;
  const st = await safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    const r = await sellMachine(await requireActor(), { machineId: String(o.machineId), customerId: String(o.customerId ?? ""), price: String(o.price ?? ""), soldOn: String(o.soldOn), chargeTax: o.chargeTax === true, note: String(o.note ?? "") || undefined });
    if (r.ok) go = `/invoices/${r.data.invoiceId}`;
    return fromResult(r, "Machine sold — invoice created", P);
  });
  if (go) redirect(go);
  return st;
}

export async function saveSlotsAction(machineId: string, slots: { code: string; productId: string | null; capacity: number; price: string }[]) {
  return fromResult(await saveSlots(await requireActor(), { machineId, slots }), "Slots saved", [`/vending/machines/${machineId}`]);
}
export async function recordVisitAction(input: { machineId: string; lines: { slotId: string; counted: number; removed: number; added: number }[]; cashCollected: string; notes: string; routeStopId?: string | null }) {
  revalidatePath("/vending/routes/[id]", "page");
  return fromResult(await recordVisit(await requireActor(), input), "Visit saved", [...P, `/vending/machines/${input.machineId}`]);
}
export async function setMachineStatusAction(id: string, status: "in_storage" | "deployed" | "maintenance" | "retired") {
  return fromResult(await setMachineStatus(await requireActor(), { id, status }), "Status updated", [...P, `/vending/machines/${id}`]);
}
export async function resolveReportAction(id: string, resolution: string) {
  return fromResult(await resolveReport(await requireActor(), { id, resolution }), "Marked resolved", P);
}
export async function createRouteAction(input: { name: string; date: string; assignedTo: string | null; machineIds: string[] }) {
  const r = await saveRoute(await requireActor(), input);
  if (r.ok) redirect(`/vending/routes/${r.data.id}`);
  return fromResult(r);
}
export async function setRouteStatusAction(id: string, status: "planned" | "in_progress" | "done") {
  return fromResult(await setRouteStatus(await requireActor(), { id, status }), "Route updated", [`/vending/routes/${id}`, "/vending/routes"]);
}
export async function deleteRouteAction(id: string) {
  const r = await deleteRoute(await requireActor(), { id });
  if (r.ok) redirect("/vending/routes");
  return fromResult(r);
}
export async function previewPayoutAction(siteId: string, periodStart: string, periodEnd: string) {
  try {
    return { ok: true as const, data: await previewPayout(await requireActor(), { siteId, periodStart, periodEnd }) };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : "Couldn't calculate" };
  }
}
export async function voidPayoutAction(id: string) {
  return fromResult(await voidPayout(await requireActor(), { id }), "Payout voided", P);
}
export async function importRevenueAction(channel: "card" | "rental", text: string) {
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  const res = await importRevenueCsv(await requireActor(), channel, rows);
  return res;
}

export async function rotateFeedTokenAction(): Promise<ActionState> {
  return safeAction(async () => fromResult(await rotateFeedToken(await requireActor(), {}), "New feed URL made", ["/vending"]));
}
