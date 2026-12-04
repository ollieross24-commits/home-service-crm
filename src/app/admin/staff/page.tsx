import Link from "next/link";
import { listStaff } from "@/server/domain/platform/admin";
import { roleAtLeast } from "@/server/domain/platform";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { requireStaffPage } from "../session";
import { AddStaff, StaffRow } from "./staff-panels";

export const metadata = { title: "Staff" };

const WHAT = [
  ["Owner", "Everything, including staff and Squall's Stripe and email setup."],
  ["Admin", "Make businesses free, give discounts, suspend businesses, ban people, add support and viewers."],
  ["Support", "Edit business and person details, extend trials, sign people out, write private notes."],
  ["Viewer", "Look at everything, change nothing."],
];

export default async function Staff() {
  const me = await requireStaffPage();
  const staff = await listStaff(me);
  const admin = roleAtLeast(me.role, "admin");
  const owner = me.role === "owner";
  return (
    <div className="space-y-5">
      <h1 className="text-[20px] font-semibold tracking-tight">Staff</h1>
      {admin && (
        <Card>
          <CardHeader title="Add someone" />
          <CardBody>
            <AddStaff canGiveOwner={owner} />
          </CardBody>
        </Card>
      )}
      <Card>
        <CardHeader title={`Squall staff · ${staff.length}`} />
        <ul className="divide-y divide-border">
          {staff.map((s) => {
            const canEdit = owner || (admin && (s.role === "support" || s.role === "viewer"));
            return (
              <li key={s.userId} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                <Link href={`/admin/people/${s.userId}`} className="min-w-0 flex-1 basis-56">
                  <span className="block truncate text-[14px] font-medium">
                    {s.name}
                    {s.userId === me.userId ? " (you)" : ""}
                  </span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">{s.email}</span>
                </Link>
                <StaffRow userId={s.userId} role={s.role} canEdit={canEdit} self={s.userId === me.userId} />
              </li>
            );
          })}
        </ul>
      </Card>
      <Card>
        <CardHeader title="What each role can do" />
        <dl className="divide-y divide-border text-[13.5px]">
          {WHAT.map(([r, d]) => (
            <div key={r} className="px-5 py-3">
              <dt className="font-medium">{r}</dt>
              <dd className="text-muted-foreground">{d}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}
