"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { count, sql } from "drizzle-orm";
import { auth, publicSignupOpen } from "@/server/auth/auth";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import { getSession } from "@/server/auth/context";
import { systemDb } from "@/server/db/client";
import { organizations, user } from "@/server/db/schema";
import { setupOrganization } from "@/server/domain/organizations";
import { formObject, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import { zodFieldErrors } from "@/server/domain/_core/command";
import { readAddress } from "@/server/actions/address";
import { SERVICE_CHOICES, isGoal, isTeamSize } from "@/lib/onboarding";
import { homeFor, isIndustry } from "@/lib/industries";
import { joinPlan } from "@/server/domain/clients";
import { viaCode } from "@/server/security/affiliate-cookie";
import { PLAN_COOKIE } from "@/app/join/cookie";

const accountSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(120),
  // One account per email, whatever the capitals or stray spaces.
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email")),
  password: z.string().min(10, "Use at least 10 characters").max(128),
});

/** The last screen of sign-up: creates the login (unless they're already signed in) and the business in one go. */
export async function finishSignupAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd);
    const session = await getSession();
    const fieldErrors: Record<string, string[]> = {};

    const addr = readAddress(o);
    Object.assign(fieldErrors, addr.fieldErrors);
    if (String(o.name ?? "").trim().length < 2) fieldErrors.name = ["Enter your business name"];
    let account: z.infer<typeof accountSchema> | null = null;
    if (!session) {
      const parsed = accountSchema.safeParse({ name: o.ownerName, email: o.ownerEmail, password: o.password });
      if (!parsed.success) for (const [k, v] of Object.entries(zodFieldErrors(parsed.error))) fieldErrors[k === "name" ? "ownerName" : k === "email" ? "ownerEmail" : k] = v ?? [];
      else account = parsed.data;
    }
    if (Object.keys(fieldErrors).length) return { ok: false, message: "Please check the highlighted fields.", fieldErrors, at: Date.now() };

    let userId = session?.user.id;
    if (!userId) {
      const [{ n }] = await systemDb().select({ n: count() }).from(organizations);
      if (n > 0 && !publicSignupOpen()) return { ok: false, message: "New accounts are by invitation only. Ask a business owner to invite you.", at: Date.now() };
      if (!(await rateLimit(`signup:${(await clientIp()) ?? "unknown"}`, 5, 3600))) return { ok: false, message: "Too many sign-ups from this network. Try again later.", at: Date.now() };
      const taken = { ok: false, message: "That email already has an account. Sign in instead.", fieldErrors: { ownerEmail: ["That email already has an account"] }, at: Date.now() } satisfies ActionState;
      const [dupe] = await systemDb().select({ id: user.id }).from(user).where(sql`lower(${user.email}) = ${account!.email}`).limit(1);
      if (dupe) return taken;
      const res = await auth.api.signUpEmail({ body: account!, headers: await headers() }).catch((e: unknown) => {
        if (/exist/i.test(String((e as Error)?.message))) return null;
        throw e;
      });
      if (!res) return taken;
      userId = res.user.id;
    }
    const list = (k: string) => ([o[k] ?? []].flat() as string[]).filter(Boolean);
    const { organizationId } = await setupOrganization(userId, {
      name: String(o.name ?? ""),
      ...addr.value,
      timezone: String(o.timezone ?? "America/Halifax"),
      phone: String(o.phone ?? ""),
      email: String(o.email ?? account?.email ?? session?.user.email ?? ""),
      industries: list("industries").filter(isIndustry).length ? list("industries").filter(isIndustry) : undefined,
      goal: isGoal(o.goal) ? o.goal : undefined,
      teamSize: isTeamSize(o.teamSize) ? o.teamSize : undefined,
      trades: {
        lightingMode: ["seasonal", "permanent", "both"].includes(String(o.lightingMode)) ? (o.lightingMode as "seasonal") : undefined,
        binArea: String(o.binArea ?? "").trim().slice(0, 120) || undefined,
        detailingMode: ["mobile", "shop", "both"].includes(String(o.detailingMode)) ? (o.detailingMode as "mobile") : undefined,
      },
      services: list("services").filter((x): x is (typeof SERVICE_CHOICES)[number] => (SERVICE_CHOICES as readonly string[]).includes(x)),
    });
    // They came from an agency's plan page: that plan is theirs instead of a Squall one.
    const jar = await cookies();
    const slug = jar.get(PLAN_COOKIE)?.value;
    if (slug) {
      await joinPlan(organizationId, userId, slug, await viaCode());
      jar.delete(PLAN_COOKIE);
    }
    redirect(`${homeFor(list("industries"))}?guide=1`);
  });
}
