import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/context";
import { listMyBusinesses } from "@/server/domain/organizations";
import { AddBusinessForm } from "./add-business-form";

export const metadata: Metadata = { title: "Add a business" };

export default async function AddBusinessPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const mine = await listMyBusinesses(session.user.id);
  if (!mine.some((b) => b.roleKey === "owner")) redirect("/dashboard");
  return (
    <div className="min-h-dvh bg-background px-4 py-10">
      <div className="mx-auto max-w-md space-y-5">
        <div>
          <h1 className="text-[22px] font-semibold">Add a business</h1>
          <p className="mt-1 text-[14px] text-muted-foreground">It gets its own customers, money, team and settings. Switch between your businesses from the top of the menu.</p>
        </div>
        <AddBusinessForm />
        <Link href="/dashboard" className="block text-center text-[13.5px] text-primary hover:underline">
          Cancel
        </Link>
      </div>
    </div>
  );
}
