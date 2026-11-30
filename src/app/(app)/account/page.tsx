import type { Metadata } from "next";
import { headers } from "next/headers";
import { requireActor, getSession } from "@/server/auth/context";
import { auth } from "@/server/auth/auth";
import { PageHeader } from "@/components/ui/misc";
import { AccountView } from "./account-view";

export const metadata: Metadata = { title: "Account & security" };

export default async function AccountPage() {
  const actor = await requireActor();
  const [sessions, current] = await Promise.all([auth.api.listSessions({ headers: await headers() }), getSession()]);
  const list = sessions.map((s) => ({
    id: s.id,
    token: s.token,
    userAgent: s.userAgent ?? null,
    ipAddress: s.ipAddress ?? null,
    updatedAt: new Date(s.updatedAt).toISOString(),
  }));
  return (
    <>
      <PageHeader title="Account & security" description="Your profile, password and signed-in devices." />
      <AccountView name={actor.userName} email={actor.userEmail ?? ""} sessions={list} currentToken={current?.session.token ?? null} />
    </>
  );
}
