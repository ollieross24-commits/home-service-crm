"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/server/auth/auth";
import { getSession } from "@/server/auth/context";
import { acceptInvitation, getInvitationByToken } from "@/server/domain/team";
import { formObject, safeAction } from "@/server/actions/run";
import { zodFieldErrors } from "@/server/domain/_core/command";
import type { ActionState } from "@/lib/action-state";

const schema = z.object({
  token: z.string().min(10),
  name: z.string().trim().min(2, "Enter your name").max(120),
  password: z.string().min(10, "Use at least 10 characters").max(128),
  province: z.enum(["PE", "NS", "NB", "NL", "ON", "MB", "SK", "AB", "BC", "YT", "NT", "NU"], { error: "Choose your province" }),
});

export async function signUpWithInviteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const parsed = schema.safeParse(formObject(fd));
    if (!parsed.success) return { ok: false, message: "Please check the highlighted fields.", fieldErrors: zodFieldErrors(parsed.error), at: Date.now() };
    const inv = await getInvitationByToken(parsed.data.token);
    if (!inv || inv.state !== "valid") return { ok: false, message: "This invitation is invalid or has expired.", at: Date.now() };
    const res = await auth.api.signUpEmail({
      body: { email: inv.email, name: parsed.data.name, password: parsed.data.password, inviteToken: parsed.data.token } as never,
      headers: await headers(),
    });
    await acceptInvitation(res.user.id, res.user.email, parsed.data.token, parsed.data.province);
    redirect("/dashboard");
  });
}

export async function acceptInviteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const session = await getSession();
    if (!session) redirect("/login");
    await acceptInvitation(session.user.id, session.user.email, String(fd.get("token")), String(fd.get("province") || "") || undefined);
    redirect("/dashboard");
  });
}
