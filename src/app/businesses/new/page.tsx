import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getActor, getSession } from "@/server/auth/context";
import { getOrganization } from "@/server/domain/organizations";
import { listMyBusinesses } from "@/server/domain/organizations";
import { AddBusinessForm } from "./add-business-form";
import { extraBusinessQuote } from "@/server/domain/billing";
import { staffRole } from "@/server/domain/platform";

export const metadata: Metadata = { title: "Add a business" };

export default async function AddBusinessPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const mine = await listMyBusinesses(session.user.id);
  if (!mine.some((b) => b.roleKey === "owner")) redirect("/dashboard");
  // Start from the current business's address: a second business is often run from the same place.
  const actor = await getActor();
  const org = actor ? await getOrganization(actor) : null;
  return (
    <div className="min-h-dvh bg-background px-4 py-10">
      <div className="mx-auto max-w-md space-y-5">
        <div>
          <h1 className="text-[22px] font-semibold">Add a business</h1>
          <p className="mt-1 text-[14px] text-muted-foreground">A separate brand: it gets its own customers, money, team and settings. Switch between your businesses from the top of the menu.</p>
        </div>
        <AddBusinessForm address={org ?? undefined} charge={await extraBusinessQuote(session.user.id)} agency={(await staffRole(session.user.id)) === "owner"} />
        <Link href="/dashboard" className="block text-center text-[13.5px] text-primary hover:underline">
          Cancel
        </Link>
      </div>
    </div>
  );
}
