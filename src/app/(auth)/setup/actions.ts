"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { count } from "drizzle-orm";
import { auth, publicSignupOpen } from "@/server/auth/auth";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import { getSession } from "@/server/auth/context";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { setupOrganization } from "@/server/domain/organizations";
import { formObject, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import { zodFieldErrors } from "@/server/domain/_core/command";
import { readAddress } from "@/server/actions/address";

const accountSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(120),
  email: z.email("Enter a valid email"),
  password: z.string().min(10, "Use at least 10 characters").max(128),
});

export async function createOwnerAccountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const [{ n }] = await systemDb().select({ n: count() }).from(organizations);
    if (n > 0 && !publicSignupOpen()) return { ok: false, message: "New accounts are by invitation only. Ask a business owner to invite you.", at: Date.now() };
    if (!(await rateLimit(`signup:${(await clientIp()) ?? "unknown"}`, 5, 3600))) return { ok: false, message: "Too many sign-ups from this network. Try again later.", at: Date.now() };
    const parsed = accountSchema.safeParse(formObject(fd));
    if (!parsed.success) return { ok: false, message: "Please check the highlighted fields.", fieldErrors: zodFieldErrors(parsed.error), at: Date.now() };
    await auth.api.signUpEmail({ body: parsed.data, headers: await headers() });
    redirect("/signup");
  });
}

export async function createBusinessAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const session = await getSession();
    if (!session) redirect("/login");
    const o = formObject(fd);
    const addr = readAddress(o);
    if (String(o.name ?? "").trim().length < 2) addr.fieldErrors.name = ["Enter your business name"];
    if (!addr.ok || addr.fieldErrors.name) return { ok: false, message: "Please check the highlighted fields.", fieldErrors: addr.fieldErrors, at: Date.now() };
    await setupOrganization(session.user.id, {
      name: String(o.name ?? ""),
      ...addr.value,
      timezone: String(o.timezone ?? "America/Halifax"),
      phone: String(o.phone ?? ""),
      email: String(o.email ?? ""),
      industries: ([o.industries ?? []].flat() as string[]).filter(Boolean) as never,
    });
    redirect("/dashboard");
  });
}
