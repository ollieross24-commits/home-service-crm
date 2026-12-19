"use server";
import { requireActor } from "@/server/auth/context";
import {
  emailStaffAgreement,
  prepareStaffAgreement,
  signStaffInPerson,
  voidStaffAgreement,
} from "@/server/domain/staff-agreements";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const path = (u: string) => `/team/${u}`;

export async function prepareStaffAgreementAction(input: Record<string, unknown> & { userId: string }): Promise<ActionState> {
  return safeAction(async () =>
    fromResult(await prepareStaffAgreement(await requireActor(), input as never), "Agreement ready", path(input.userId)),
  );
}

export async function emailStaffAgreementAction(userId: string, id: string): Promise<ActionState> {
  return safeAction(async () => {
    const r = await emailStaffAgreement(await requireActor(), id);
    return { ok: r.ok, message: r.message, at: Date.now() };
  });
}

export async function voidStaffAgreementAction(userId: string, id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await voidStaffAgreement(await requireActor(), { id }), "Withdrawn", path(userId)));
}

export async function signStaffInPersonAction(
  userId: string,
  input: { id: string; ids?: string[]; signerName: string; signatureImage?: string; guardianName?: string; guardianSignature?: string; agree: boolean },
): Promise<ActionState> {
  return safeAction(async () =>
    fromResult(await signStaffInPerson(await requireActor(), input as never), "Signed", path(userId)),
  );
}
