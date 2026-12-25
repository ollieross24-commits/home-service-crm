import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { portalFinder } from "@/server/domain/outbound/portal";
import { ClientFrame, Lead, Reach, Title } from "../../frame";
import { AskAgain } from "../../parts";

type Props = { params: Promise<{ slug: string }> };
const load = cache(portalFinder);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const org = await load((await params).slug);
  return { title: { absolute: org ? `Find your page | ${org.name}` : "Page not found" } };
}

export default async function FindClientPage({ params }: Props) {
  const org = await load((await params).slug);
  if (!org) notFound();
  return (
    <ClientFrame org={org}>
      <div className="max-w-[32rem]">
        <Title>Find your page</Title>
        <Lead>Your proposals, payments, meetings and files with {org.name} are on one private page. Enter your email and the link comes to you again.</Lead>
        <div className="mt-8">
          <AskAgain slug={org.slug} name={org.name} />
        </div>
        <div className="mt-10 border-t border-border pt-5">
          <p className="text-[15px] text-muted-foreground">Can&apos;t find it? Get in touch:</p>
          <Reach org={org} />
        </div>
      </div>
    </ClientFrame>
  );
}
