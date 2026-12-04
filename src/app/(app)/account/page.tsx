import type { Metadata } from "next";
import { headers } from "next/headers";
import { requireActor, getSession } from "@/server/auth/context";
import { auth } from "@/server/auth/auth";
import { PageHeader } from "@/components/ui/misc";
import { AccountView } from "./account-view";
import { NotificationPrefs } from "./notification-prefs";
import { NOTIFICATION_TYPES } from "@/lib/notification-types";
import { myNotificationPreferences } from "@/server/domain/notifications";
import { canAny } from "@/server/domain/_core/actor";
import { emailStatus } from "@/server/integrations/email";
import type { Permission } from "@/server/auth/permissions";

export const metadata: Metadata = { title: "Account & security" };

export default async function AccountPage() {
  const actor = await requireActor();
  const [sessions, current, prefs] = await Promise.all([auth.api.listSessions({ headers: await headers() }), getSession(), myNotificationPreferences(actor)]);
  const types = NOTIFICATION_TYPES.filter((t) => !t.perm || canAny(actor, t.perm as Permission[]));
  const list = sessions.map((s) => ({
    id: s.id,
    token: s.token,
    userAgent: s.userAgent ?? null,
    ipAddress: s.ipAddress ?? null,
    updatedAt: new Date(s.updatedAt).toISOString(),
  }));
  return (
    <>
      <PageHeader title="Account & security" description="Your profile, password, signed-in devices and notifications." />
      <div className="space-y-5">
        <AccountView name={actor.userName} email={actor.userEmail ?? ""} sessions={list} currentToken={current?.session.token ?? null} />
        <NotificationPrefs types={types} initial={Object.fromEntries(prefs.map((p) => [p.type, { inApp: p.inApp, email: p.email }]))} emailConnected={(await emailStatus(actor.organizationId)).connected} />
      </div>
    </>
  );
}
