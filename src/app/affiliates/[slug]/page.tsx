import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { publicProgram } from "@/server/domain/affiliates";
import { AskForm } from "./ask-form";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await publicProgram((await params).slug);
  return { title: { absolute: p ? `Become an affiliate | ${p.name}` : "Page not found" }, robots: { index: false } };
}

/** Where people ask to become an affiliate. */
export default async function AffiliateProgramPage({ params }: Props) {
  const { slug } = await params;
  const p = await publicProgram(slug);
  if (!p) notFound();
  return (
    <main className="mx-auto max-w-lg px-5 py-10 sm:py-16">
      <div className="mb-8 flex items-center gap-3">
        {p.logoUrl && <Image src={p.logoUrl} alt="" width={40} height={40} unoptimized className="size-10 rounded-md object-contain" />}
        <p className="text-[15px] font-medium">{p.name}</p>
      </div>
      <h1 className="text-balance text-[30px] font-semibold leading-tight tracking-tight">Send us clients and earn {p.deal.charAt(0).toLowerCase() + p.deal.slice(1)}</h1>
      {p.intro && <p className="mt-3 whitespace-pre-line text-[16px] text-muted-foreground">{p.intro}</p>}
      <ul className="mt-6 space-y-2 border-t border-border pt-6 text-[15px]">
        <li>You get your own link, and a page that shows what you&apos;ve earned.</li>
        <li>People count as yours if they sign up within {p.cookieDays} {p.cookieDays === 1 ? "day" : "days"} of using it.</li>
        <li>{p.holdDays ? `Each commission is owed to you ${p.holdDays} days after the client pays, once a refund is unlikely.` : "Each commission is owed to you as soon as the client pays."}</li>
      </ul>
      <AskForm slug={slug} rules={p.rules} name={p.name} />
    </main>
  );
}
