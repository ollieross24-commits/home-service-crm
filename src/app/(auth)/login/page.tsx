import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/context";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string; deleted?: string }> }) {
  if (await getSession()) redirect("/dashboard");
  const sp = await searchParams;
  return <LoginForm next={sp.next} resetDone={sp.reset === "1"} deleted={sp.deleted === "account"} />;
}
