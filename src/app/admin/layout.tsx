import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStaffPage } from "./session";
import { AdminNav } from "./nav";

export const metadata: Metadata = { title: { template: "%s · Squall admin", default: "Squall admin" }, robots: { index: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await requireStaffPage();
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 pt-3">
          <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-small text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden /> Squall
          </Link>
          <span className="text-lead font-semibold tracking-tight">Admin</span>
          <span className="ml-auto truncate text-small text-muted-foreground">
            {me.name} · <span className="capitalize">{me.role}</span>
          </span>
        </div>
        <AdminNav owner={me.role === "owner"} />
      </header>
      <main className="mx-auto max-w-6xl px-4 py-5 pb-16">{children}</main>
    </div>
  );
}
