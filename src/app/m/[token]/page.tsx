import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicMachine } from "@/server/domain/vending";
import { ReportForm } from "./report-form";

export const metadata: Metadata = { title: "Report a problem", robots: { index: false } };

export default async function PublicMachinePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const m = await getPublicMachine(token);
  if (!m) notFound();
  return (
    <div className="min-h-dvh bg-background px-3 py-6 sm:py-10">
      <div className="mx-auto max-w-md">
        <header className="mb-4 text-center">
          <h1 className="text-xl font-semibold">{m.orgName}</h1>
          <p className="text-muted-foreground">
            Machine {m.code}
            {m.site ? ` · ${m.site}` : ""}
          </p>
        </header>
        <ReportForm token={token} kiosk={m.kind === "rental_kiosk"} products={m.products} phone={m.orgPhone} />
      </div>
    </div>
  );
}
