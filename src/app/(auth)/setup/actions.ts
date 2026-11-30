"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { count } from "drizzle-orm";
import { auth } from "@/server/auth/auth";
import { getSession } from "@/server/auth/context";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { setupOrganization } from "@/server/domain/organizations";
import { formObject, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import { zodFieldErrors } from "@/server/domain/_core/command";

const accountSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(120),
  email: z.email("Enter a valid email"),
  password: z.string().min(10, "Use at least 10 characters").max(128),
});

export async function createOwnerAccountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const [{ n }] = await systemDb().select({ n: count() }).from(organizations);
    if (n > 0) return { ok: false, message: "This business is already set up. Ask the owner for an invitation.", at: Date.now() };
    const parsed = accountSchema.safeParse(formObject(fd));
    if (!parsed.success) return { ok: false, message: "Please check the highlighted fields.", fieldErrors: zodFieldErrors(parsed.error), at: Date.now() };
    await auth.api.signUpEmail({ body: parsed.data, headers: await headers() });
    redirect("/setup");
  });
}

export async function createBusinessAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const session = await getSession();
    if (!session) redirect("/login");
    const o = formObject(fd);
    await setupOrganization(session.user.id, {
      name: String(o.name ?? ""),
      province: String(o.province ?? "PE"),
      timezone: String(o.timezone ?? "America/Halifax"),
      phone: String(o.phone ?? ""),
      email: String(o.email ?? ""),
    });
    redirect("/dashboard");
  });
}
