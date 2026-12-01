import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { count } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { getActor, getSession } from "@/server/auth/context";
import { SetupForms } from "./setup-forms";
import { publicSignupOpen } from "@/server/auth/auth";

export const metadata: Metadata = { title: "Create your account" };

/** Sign-up: create your login, then your business. Each business is separate from every other. */
export default async function SetupPage() {
  const session = await getSession();
  if (session && (await getActor())) redirect("/dashboard");
  const [{ n }] = await systemDb().select({ n: count() }).from(organizations);
  if (n > 0 && !publicSignupOpen()) redirect(session ? "/no-access" : "/login");
  return <SetupForms step={session ? "business" : "account"} defaultEmail={session?.user.email} />;
}
