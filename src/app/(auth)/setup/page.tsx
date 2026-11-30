import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { count } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { getActor, getSession } from "@/server/auth/context";
import { SetupForms } from "./setup-forms";

export const metadata: Metadata = { title: "Set up your business" };

export default async function SetupPage() {
  const session = await getSession();
  if (session && (await getActor())) redirect("/dashboard");
  const [{ n }] = await systemDb().select({ n: count() }).from(organizations);
  if (n > 0 && process.env.ALLOW_MULTIPLE_ORGS !== "true") redirect(session ? "/no-access" : "/login");
  return <SetupForms step={session ? "business" : "account"} defaultEmail={session?.user.email} />;
}
