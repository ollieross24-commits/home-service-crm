"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import {
  addHoliday,
  addBookingBlock,
  removeBookingBlock,
  setOnlineBooking,
  addStatutoryHolidays,
  removeHoliday,
  updateBusinessHours,
  updateCompanyProfile,
  updateOperationalSettings,
  setWeatherRules,
  setChargeTax,
  setLogo,
  updateIndustries,
} from "@/server/domain/organizations";
import { isIndustry } from "@/lib/industries";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import { readAddress } from "@/server/actions/address";

export async function saveCompanyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd);
    const addr = readAddress(o);
    const blank = !addr.value.addressLine1 && !addr.value.city && !addr.value.postalCode;
    if (!blank && !addr.ok) return { ok: false, message: "Please check the highlighted fields.", fieldErrors: addr.fieldErrors, at: Date.now() };
    return fromResult(await updateCompanyProfile(await requireActor(), { ...o, ...addr.value } as never), "Company details saved", "/settings");
  });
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

/** Settings → Weather warnings. Blank thresholds mean "never warn about this". */
export async function saveWeatherAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const num = (k: string) => {
      const v = String(fd.get(k) ?? "").trim().replace(",", ".");
      return v === "" ? null : Number(v);
    };
    return fromResult(
      await setWeatherRules(await requireActor(), {
        on: fd.get("on") === "on",
        rainMm: num("rainMm"),
        windKmh: num("windKmh"),
        coldC: num("coldC"),
      }),
      "Weather settings saved",
      "/settings/operations",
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


export async function setChargeTaxAction(chargeTax: boolean) {
  return fromResult(await setChargeTax(await requireActor(), { chargeTax }), "Saved", "/settings/taxes");
}

export async function setLogoAction(dataUrl: string | null) {
  return safeAction(async () => fromResult(await setLogo(await requireActor(), { dataUrl }), dataUrl ? "Logo saved" : "Logo removed", "/settings"));
}

/** Settings → Services & trades: which trades this business runs. */
export async function saveTradesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const industries = fd.getAll("industries[]").map(String).filter(isIndustry);
    return fromResult(await updateIndustries(await requireActor(), { industries }), "Trades saved", "/settings");
  });
}

/** Settings → Online booking: the arrival window and how many times a day customers are shown. */
export async function saveOnlineBookingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    return fromResult(await setOnlineBooking(await requireActor(), { windowMinutes: o.windowMinutes, maxPerDay: o.maxPerDay } as never), "Online booking saved", "/settings/online-booking");
  });
}

export async function addBookingBlockAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    return fromResult(
      await addBookingBlock(await requireActor(), {
        dateFrom: o.dateFrom,
        dateTo: o.dateTo,
        allDay: o.part !== "on",
        startTime: o.startTime,
        endTime: o.endTime,
        note: o.note,
      } as never),
      "Blocked for online booking",
      "/settings/online-booking",
    );
  });
}

export async function removeBookingBlockAction(id: string) {
  return fromResult(await removeBookingBlock(await requireActor(), { id }), "Block removed", "/settings/online-booking");
}
