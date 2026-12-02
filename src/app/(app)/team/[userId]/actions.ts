"use server";
import { requireActor } from "@/server/auth/context";
import {
  decideTimeOff,
  endPayRate,
  requestTimeOff,
  saveEmployeeProfile,
  setAvailability,
  setPayRate,
} from "@/server/domain/people";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const path = (u: unknown) => `/team/${String(u)}`;

export async function saveProfileAction(
  _: ActionState,
  fd: FormData,
): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd);
    return fromResult(
      await saveEmployeeProfile(await requireActor(), o as never),
      "Saved",
      path(o.userId),
    );
  });
}

export async function setRateAction(
  _: ActionState,
  fd: FormData,
): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd);
    return fromResult(
      await setPayRate(await requireActor(), o as never),
      "Pay rate saved",
      path(o.userId),
    );
  });
}

export async function endRateAction(
  userId: string,
  rateId: string,
  endDate: string,
) {
  return fromResult(
    await endPayRate(await requireActor(), { rateId, endDate }),
    "Rate ended",
    path(userId),
  );
}

export async function availabilityAction(
  _: ActionState,
  fd: FormData,
): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    const slots = [0, 1, 2, 3, 4, 5, 6]
      .filter((d) => o[`on${d}`] === true)
      .map((d) => ({
        weekday: d,
        start: String(o[`start${d}`]),
        end: String(o[`end${d}`]),
      }));
    return fromResult(
      await setAvailability(await requireActor(), {
        userId: String(o.userId),
        slots,
      }),
      "Availability saved",
      path(o.userId),
    );
  });
}

export async function timeOffAction(
  _: ActionState,
  fd: FormData,
): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    return fromResult(
      await requestTimeOff(await requireActor(), {
        userId: o.userId,
        startsOn: o.startsOn,
        endsOn: o.endsOn,
        reason: o.reason,
      }),
      "Time off saved",
      path(o.userId),
    );
  });
}

export async function decideTimeOffAction(
  userId: string,
  id: string,
  approve: boolean,
) {
  return fromResult(
    await decideTimeOff(await requireActor(), { id, approve }),
    approve ? "Approved" : "Declined",
    path(userId),
  );
}
