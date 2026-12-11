import type { Metadata } from "next";
import { headers } from "next/headers";
import { requireActor, getSession } from "@/server/auth/context";
import { auth } from "@/server/auth/auth";
import { PageHeader } from "@/components/ui/misc";
import { AccountView } from "./account-view";
import { ProfileCard } from "./profile-card";
import { myTeamProfile } from "@/server/domain/team/profile";
import { NotificationPrefs } from "./notification-prefs";
import { DeleteAccount } from "./delete-account";
import { CalendarCard } from "./calendar-card";
import { myCalendarFeed } from "@/server/domain/calendar/feed";
import { accountDeletionPreview } from "@/server/domain/account";
import { NOTIFICATION_TYPES } from "@/lib/notification-types";
import { myNotificationPreferences } from "@/server/domain/notifications";
import { canAny } from "@/server/domain/_core/actor";
import { emailStatus } from "@/server/integrations/email";
import type { Permission } from "@/server/auth/permissions";

export const metadata: Metadata = { title: "Account & security" };

export default async function AccountPage() {
  const actor = await requireActor();
  const [sessions, current, prefs, profile, deletion, feed] = await Promise.all([auth.api.listSessions({ headers: await headers() }), getSession(), myNotificationPreferences(actor), myTeamProfile(actor), accountDeletionPreview(actor), canAny(actor, ["calendar.view"]) ? myCalendarFeed(actor) : null]);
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
        <ProfileCard name={actor.userName} profile={profile ?? { title: null, bio: null, yearsExperience: null, photoUrl: null }} />
        <AccountView name={actor.userName} email={actor.userEmail ?? ""} sessions={list} currentToken={current?.session.token ?? null} />
        {canAny(actor, ["calendar.view"]) && <CalendarCard initialUrl={feed?.url ?? null} technician={!canAny(actor, ["jobs.view"])} />}
        <NotificationPrefs types={types} initial={Object.fromEntries(prefs.map((p) => [p.type, { inApp: p.inApp, email: p.email }]))} emailConnected={(await emailStatus(actor.organizationId, "notification.any")).connected} />
        <DeleteAccount {...deletion} />
      </div>
    </>
  );
}
