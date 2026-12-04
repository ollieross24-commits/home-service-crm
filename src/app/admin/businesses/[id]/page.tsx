import Link from "next/link";
import { notFound } from "next/navigation";
import { getBusiness } from "@/server/domain/platform/admin";
import { roleAtLeast } from "@/server/domain/platform";
import { DomainError } from "@/server/domain/_core/errors";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/money";
import { requireStaffPage } from "../../session";
import { StatusBadge, describe, fmtDate } from "../../labels";
import { extendTrialAction, removeDiscountAction, setCompedAction, setDiscountAction, suspendAction, unsuspendAction, updateBusinessAction } from "../../actions";
import { DiscountForm, EditBusiness, ExtendTrial, ReasonButton, RunButton } from "./panels";

export const metadata = { title: "Business" };

export default async function BusinessPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaffPage();
  const { id } = await params;
  const d = await getBusiness(me, id).catch((e) => {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const o = d.org;
  const support = roleAtLeast(me.role, "support");
  const admin = roleAtLeast(me.role, "admin");
  const free = o.billingStatus === "exempt" || o.billingStatus === "comped";
  const paying = o.billingStatus === "active" || o.billingStatus === "past_due";
  const discountLive = o.discountPercent && (!o.discountUntil || o.discountUntil > new Date());
  return (
    <div className="space-y-5">
      <div>
        <Link href="/admin/businesses" className="text-[13px] text-muted-foreground hover:text-foreground">
          Businesses
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 break-words text-[21px] font-semibold tracking-tight">{o.name}</h1>
          <StatusBadge status={o.billingStatus} suspended={Boolean(o.suspendedAt)} />
          {o.settings.demo && <Badge>Demo</Badge>}
        </div>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Joined {fmtDate(o.createdAt)} · {d.customers} customers · {d.jobs} jobs · {o.industries.join(", ").replace("exterior_cleaning", "service")}
        </p>
      </div>

      {o.suspendedAt && (
        <Alert tone="danger" title={`Suspended ${fmtDate(o.suspendedAt)}`}>
          {o.suspendedReason}
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Subscription" />
          <CardBody className="space-y-4 text-[13.5px]">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              <dt className="text-muted-foreground">Plan</dt>
              <dd>
                {d.plan.name} · {formatMoney(d.plan.cents)}/mo
              </dd>
              {o.billingStatus === "trialing" && (
                <>
                  <dt className="text-muted-foreground">Trial ends</dt>
                  <dd>{fmtDate(o.trialEndsAt)}</dd>
                </>
              )}
              {o.billingPeriodEnd && (
                <>
                  <dt className="text-muted-foreground">Paid until</dt>
                  <dd>{fmtDate(o.billingPeriodEnd)}</dd>
                </>
              )}
              <dt className="text-muted-foreground">Discount</dt>
              <dd>{discountLive ? `${o.discountPercent}% off${o.discountUntil ? ` until ${fmtDate(o.discountUntil)}` : ""}${o.discountNote ? ` · ${o.discountNote}` : ""}` : "None"}</dd>
              {o.billingCustomerId && (
                <>
                  <dt className="text-muted-foreground">Stripe customer</dt>
                  <dd className="break-all text-[12.5px]">{o.billingCustomerId}</dd>
                </>
              )}
            </dl>
            {support && !free && !paying && <ExtendTrial action={extendTrialAction.bind(null, id)} />}
            {admin && !free && <DiscountForm action={setDiscountAction.bind(null, id)} remove={removeDiscountAction.bind(null, id)} current={discountLive ? { percent: o.discountPercent!, until: o.discountUntil?.toISOString() ?? null, note: o.discountNote } : null} />}
            {admin && o.billingStatus !== "exempt" && (
              <div className="border-t border-border pt-3">
                {o.billingStatus === "comped" ? (
                  <RunButton run={setCompedAction.bind(null, id, false)} variant="secondary" confirm="Put them back on a 14-day trial? After it they'll need to subscribe.">
                    Stop giving it free
                  </RunButton>
                ) : (
                  <RunButton run={setCompedAction.bind(null, id, true)} variant="secondary" confirm={`Make ${o.name} free for good? They won't be asked to pay.`}>
                    Make it free for good
                  </RunButton>
                )}
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Details" />
          <CardBody>
            <EditBusiness action={updateBusinessAction.bind(null, id)} canEdit={support} values={{ name: o.name, email: o.email ?? "", phone: o.phone ?? "", adminNote: o.adminNote ?? "" }} />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title={`People · ${d.members.length}`} />
        <ul className="divide-y divide-border">
          {d.members.map((m) => (
            <li key={m.userId}>
              <Link href={`/admin/people/${m.userId}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-surface-2 sm:px-5">
                <span className="min-w-0 flex-1 basis-56">
                  <span className="block truncate text-[14px] font-medium">{m.name}</span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">{m.email}</span>
                </span>
                <span className="text-[12.5px] text-muted-foreground">
                  {m.role}
                  {m.status !== "active" ? ` · ${m.status}` : ""} · last seen {fmtDate(m.lastSeen)}
                </span>
                {m.bannedAt && <Badge tone="danger">Banned</Badge>}
              </Link>
            </li>
          ))}
        </ul>
      </Card>

      {admin && o.billingStatus !== "exempt" && (
        <Card>
          <CardHeader title="Suspend" description="A suspended business can still sign in and see everything, but can't add or change anything until you lift it." />
          <CardBody>
            {o.suspendedAt ? (
              <RunButton run={unsuspendAction.bind(null, id)} confirm="Lift the suspension? They can use Squall normally again.">
                Lift suspension
              </RunButton>
            ) : (
              <ReasonButton action={suspendAction.bind(null, id)} label="Suspend business" title={`Suspend ${o.name}`} description="They can sign in and look, but can't change anything. To stop one person signing in, ban them from their page instead." confirmLabel="Suspend" />
            )}
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader title="Staff changes" />
        {d.history.length === 0 ? (
          <CardBody className="text-[13.5px] text-muted-foreground">No staff changes yet.</CardBody>
        ) : (
          <ul className="divide-y divide-border">
            {d.history.map((h) => (
              <li key={h.id} className="px-5 py-3 text-[13.5px]">
                {describe(h.action, h.detail)}
                <span className="block text-[12.5px] text-muted-foreground">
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
