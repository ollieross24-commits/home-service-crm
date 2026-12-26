import Link from "next/link";
import { notFound } from "next/navigation";
import { getPerson } from "@/server/domain/platform/admin";
import { roleAtLeast } from "@/server/domain/platform";
import { DomainError } from "@/server/domain/_core/errors";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { requireStaffPage } from "../../session";
import { StatusBadge, describe, fmtDate } from "../../labels";
import { banAction, giveAiToAction, signOutEverywhereAction, takeAiAction, unbanAction, updatePersonAction } from "../../actions";
import { ReasonButton, RunButton } from "../../businesses/[id]/panels";

export const metadata = { title: "Person" };

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaffPage();
  const { id } = await params;
  const d = await getPerson(me, id).catch((e) => {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const u = d.user;
  const support = roleAtLeast(me.role, "support");
  const admin = roleAtLeast(me.role, "admin");
  return (
    <div className="space-y-5">
      <div>
        <Link href="/admin/people" className="text-small text-muted-foreground hover:text-foreground">
          People
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 break-words text-page font-semibold tracking-tight">{u.name}</h1>
          {u.staffRole && <Badge tone="primary">Staff · {u.staffRole}</Badge>}
          {u.aiSince && <Badge tone="info">Has the AI</Badge>}
          {u.bannedAt && <Badge tone="danger">Banned</Badge>}
        </div>
        <p className="mt-1 break-all text-small text-muted-foreground">
          {u.email} {u.emailVerified ? "· verified" : "· not verified"} · joined {fmtDate(u.createdAt)}
        </p>
      </div>

      {u.bannedAt && (
        <Alert tone="danger" title={`Banned ${fmtDate(u.bannedAt)}`}>
          {u.banReason}
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title={`Businesses · ${d.businesses.length}`} />
          {d.businesses.length === 0 ? (
            <CardBody className="text-body text-muted-foreground">Not in any business.</CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {d.businesses.map((b) => (
                <li key={b.id}>
                  <Link href={`/admin/businesses/${b.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-medium">{b.name}</span>
                      <span className="block text-small text-muted-foreground">
                        {b.role}
                        {b.status !== "active" ? ` · ${b.status}` : ""}
                      </span>
                    </span>
                    <StatusBadge status={b.billingStatus} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Account" />
          <CardBody className="space-y-4 text-body">
            {support && (
              <ActionForm action={updatePersonAction.bind(null, id)} className="flex flex-wrap items-end gap-2">
                <FormError />
                <TextField name="name" label="Name" defaultValue={u.name} className="min-w-0 flex-1" required />
                <SubmitButton variant="secondary">Save</SubmitButton>
              </ActionForm>
            )}
            <div>
              <p className="font-medium">Signed in on</p>
              {d.sessions.length === 0 ? (
                <p className="text-muted-foreground">Not signed in anywhere.</p>
              ) : (
                <ul className="mt-1 space-y-1 text-small text-muted-foreground">
                  {d.sessions.map((s, i) => (
                    <li key={i} className="truncate">
                      {fmtDate(s.updatedAt)} · {device(s.userAgent)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              {support && d.sessions.length > 0 && (
                <RunButton run={signOutEverywhereAction.bind(null, id)} variant="secondary" confirm={`Sign ${u.name} out on every device?`}>
                  Sign out everywhere
                </RunButton>
              )}
              {me.role === "owner" &&
                (u.aiSince ? (
                  <RunButton run={takeAiAction.bind(null, id)} variant="secondary" confirm={`Take the AI away from ${u.name}? It stops for them right away. What they taught it is kept, in case you give it back.`}>
                    Take the AI away
                  </RunButton>
                ) : (
                  u.staffRole !== "owner" &&
                  !u.bannedAt && (
                    <RunButton run={giveAiToAction.bind(null, id)} variant="secondary">
                      Give the AI
                    </RunButton>
                  )
                ))}
              {admin &&
                id !== me.userId &&
                !u.staffRole &&
                (u.bannedAt ? (
                  <RunButton run={unbanAction.bind(null, id)} confirm={`Lift the ban? ${u.name} can sign in again.`}>
                    Lift ban
                  </RunButton>
                ) : (
                  <ReasonButton action={banAction.bind(null, id)} label="Ban" title={`Ban ${u.name}`} description="They're signed out everywhere right away and can't sign back in. Their business and records stay as they are." confirmLabel="Ban" />
                ))}
            </div>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Staff changes" />
        {d.history.length === 0 ? (
          <CardBody className="text-body text-muted-foreground">No staff changes yet.</CardBody>
        ) : (
          <ul className="divide-y divide-border">
            {d.history.map((h) => (
              <li key={h.id} className="px-5 py-3 text-body">
                {describe(h.action, h.detail)}
                <span className="block text-small text-muted-foreground">
                  {h.by ?? "Someone"} · {fmtDate(h.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function device(ua: string | null) {
  if (!ua) return "Unknown device";
  const os = /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Other";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "browser";
  return `${br} on ${os}`;
}
