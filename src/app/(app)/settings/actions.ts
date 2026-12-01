"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import {
  addHoliday,
  addStatutoryHolidays,
  removeHoliday,
  updateBusinessHours,
  updateCompanyProfile,
  updateOperationalSettings,
  upsertTaxRate,
  updateIndustries,
} from "@/server/domain/organizations";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function saveCompanyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => fromResult(await updateCompanyProfile(await requireActor(), formObject(fd) as never), "Company details saved", "/settings"));
}

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

export async function saveHoursAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    const hours = Object.fromEntries(
      DAYS.map((d) => [d, o[`${d}_open_flag`] ? { open: String(o[`${d}_open`]), close: String(o[`${d}_close`]) } : null]),
    );
    return fromResult(await updateBusinessHours(await requireActor(), hours as never), "Business hours saved", "/settings/hours");
  });
}

export async function saveOperationsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    const minPrice = Math.round(Number(o.minJobPrice || 0) * 100);
    return fromResult(
      await updateOperationalSettings(await requireActor(), { ...o, minJobPriceCents: minPrice } as never),
      "Settings saved",
      "/settings/operations",
    );
  });
}

export async function saveTaxAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    return fromResult(
      await upsertTaxRate(await requireActor(), {
        id: (o.id as string) || undefined,
        name: String(o.name ?? ""),
        ratePercent: Number(o.ratePercent),
        isDefault: o.isDefault === true,
        active: o.active === true,
      }),
      "Tax rate saved",
      "/settings/taxes",
    );
  });
}

export async function addHolidayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    return fromResult(await addHoliday(await requireActor(), { date: o.date, name: o.name, closed: true }), "Holiday added", "/settings/hours");
  });
}

export async function removeHolidayAction(id: string) {
  return fromResult(await removeHoliday(await requireActor(), { id }), "Holiday removed", "/settings/hours");
}

export async function addStatutoryAction(year: number) {
  return fromResult(await addStatutoryHolidays(await requireActor(), { year }), `Statutory holidays for ${year} added`, "/settings/hours");
}

export async function saveIndustriesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const industries = fd.getAll("industries[]").map(String);
    const r = await updateIndustries(await requireActor(), { industries: industries as never });
    if (r.ok) revalidatePath("/", "layout");
    return fromResult(r, "Business type saved");
  });
}
