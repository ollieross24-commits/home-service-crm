import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { and, count, eq, gt, isNull } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import * as schema from "@/server/db/schema";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";
import { hashToken } from "@/server/auth/tokens";

/** Anyone may create an account to start their own business unless PUBLIC_SIGNUP=false. */
export const publicSignupOpen = () => process.env.PUBLIC_SIGNUP !== "false";

/**
 * Sign-up is allowed when:
 *   1. no organization exists yet (first-run setup), or
 *   2. public sign-up is open (new accounts create their own, separate business), or
 *   3. the request carries a valid, unexpired invitation token for the same email.
 */
async function assertSignupAllowed(body: { email?: string; inviteToken?: string } | undefined) {
  const db = systemDb();
  const [{ n }] = await db.select({ n: count() }).from(schema.organizations);
  if (n === 0) return;
  const email = body?.email?.toLowerCase().trim();
  const token = body?.inviteToken;
  if (!token && publicSignupOpen()) return;
  if (!email || !token) throw new APIError("FORBIDDEN", { message: "Sign-up is by invitation only." });
  const [inv] = await db
    .select({ id: schema.invitations.id })
    .from(schema.invitations)
    .where(
      and(
        eq(schema.invitations.tokenHash, hashToken(token)),
        eq(schema.invitations.email, email),
        isNull(schema.invitations.acceptedAt),
        isNull(schema.invitations.revokedAt),
        gt(schema.invitations.expiresAt, new Date()),
      ),
    )
    .limit(1);
  if (!inv) throw new APIError("FORBIDDEN", { message: "This invitation is invalid or has expired." });
}

export const auth = betterAuth({
  appName: "Squall",
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(systemDb(), {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
      rateLimit: schema.rateLimit,
    },
  }),
  advanced: {
    database: { generateId: "uuid" },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    autoSignIn: true,
    revokeSessionsOnPasswordReset: true,
    resetPasswordTokenExpiresIn: 60 * 60,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({
        organizationId: null,
        to: user.email,
        subject: "Reset your password",
        category: "auth.password_reset",
        html: emailLayout({
          businessName: "Squall",
          heading: "Reset your password",
          bodyHtml: `<p>Hi ${escapeHtml(user.name)},</p><p>Someone asked to reset the password for this account. If it was you, use the button below. The link expires in 1 hour.</p><p>If you didn't ask for this, you can ignore this email.</p>`,
          action: { label: "Choose a new password", url },
        }),
        text: `Reset your password: ${url}`,
      });
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: Number(process.env.AUTH_SIGNIN_LIMIT_PER_MIN ?? 8) },
      "/sign-up/email": { window: 60, max: 5 },
      "/request-password-reset": { window: 300, max: 5 },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-in/email") {
        const email = String((ctx.body as { email?: string } | undefined)?.email ?? "").toLowerCase().trim();
        const [u] = email ? await systemDb().select({ bannedAt: schema.user.bannedAt }).from(schema.user).where(eq(schema.user.email, email)) : [];
        if (u?.bannedAt) throw new APIError("FORBIDDEN", { message: "This account has been suspended. Contact Squall support." });
      }
      if (ctx.path === "/sign-up/email") {
        await assertSignupAllowed(ctx.body as { email?: string; inviteToken?: string });
      }
    }),
  },
  plugins: [nextCookies()],
});

export type AuthSession = typeof auth.$Infer.Session;
