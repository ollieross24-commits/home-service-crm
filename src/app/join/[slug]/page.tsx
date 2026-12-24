import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { publicPlan } from "@/server/domain/clients";
import { startAction } from "../actions";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const f = await publicPlan((await params).slug);
  return { title: f ? `${f.p.name} from ${f.agency}` : "Plan", robots: { index: false } };
}

/** An agency's plan, with a way to start on it. */
export default async function JoinPage({ params }: Props) {
  const f = await publicPlan((await params).slug);
  if (!f) notFound();
  const { p, agency, logoUrl } = f;
  const cents = p.priceCents % 100 > 0;
  const seats = p.maxPeople ? `For ${p.maxPeople === 1 ? "one person" : `up to ${p.maxPeople} people`}` : "For a team of any size";
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-5 py-10">
      <div className="mb-8 flex items-center gap-3">
        {logoUrl && <Image src={logoUrl} alt="" width={40} height={40} unoptimized className="size-10 rounded-md object-contain" />}
        <p className="text-[15px] font-medium">{agency}</p>
      </div>
      <h1 className="text-[30px] font-semibold leading-tight tracking-tight">{p.name}</h1>
      {p.blurb && <p className="mt-2 text-[16px] text-muted-foreground">{p.blurb}</p>}
      <p className="mt-6">
        <span className="text-[40px] font-semibold leading-none tracking-tight tabular-nums">{formatMoney(p.priceCents, "CAD", { showCents: cents })}</span>
        <span className="text-[15px] text-muted-foreground"> CAD a month</span>
      </p>
      <p className="mt-2 text-[14.5px] text-muted-foreground">
        {seats}.{p.setupCents > 0 && ` Plus a one-time setup fee of ${formatMoney(p.setupCents, "CAD", { showCents: p.setupCents % 100 > 0 })}.`}
      </p>
      {p.includes.length > 0 && (
        <ul className="mt-6 space-y-2.5 border-t border-border pt-6 text-[15px]">
          {p.includes.map((x) => (
            <li key={x} className="flex gap-2.5">
              <Check className="mt-1 size-4 shrink-0 text-primary" aria-hidden /> {x}
            </li>
          ))}
        </ul>
      )}
      <form action={startAction.bind(null, p.slug)} className="mt-8">
        <Button type="submit" size="lg" className="w-full">
          {p.trialDays ? `Start ${p.trialDays} days free` : "Create your account"}
        </Button>
      </form>
      <p className="mt-3 text-center text-[13px] text-muted-foreground">{p.trialDays ? "No card needed to start." : "You add a card once your account is made."} Prices don&apos;t include tax.</p>
      <p className="mt-8 text-center text-[13.5px]">
        Already have an account?{" "}
        <Link href="/login" className="text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </main>
  );
}
