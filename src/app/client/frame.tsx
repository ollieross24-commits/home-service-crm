import type { ReactNode } from "react";
import { HEADLINE } from "@/components/landing/fonts";
import { LearnFrame } from "@/components/learn/frame";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

export type AgencyFace = { name: string; slug: string; phone: string | null; email: string | null; logoUrl: string | null; accent: string | null };

export const wrap = "mx-auto w-full max-w-[1000px] px-5 py-10 sm:px-8 sm:py-14";

/** The agency's name, logo and color around everything a client opens here. */
export const ClientFrame = ({ org, children }: { org: AgencyFace; children: ReactNode }) => (
  <LearnFrame org={org}>
    <main className={wrap}>{children}</main>
  </LearnFrame>
);

export const Title = ({ children }: { children: ReactNode }) => <h1 className={cn(HEADLINE.plain.face, "text-balance break-words text-[30px] leading-[1.12] sm:text-[40px]")}>{children}</h1>;
export const Lead = ({ children }: { children: ReactNode }) => <p className="mt-3 max-w-[60ch] text-[17px] leading-relaxed text-muted-foreground">{children}</p>;

/** Ways to reach the agency, each one big enough for a thumb. */
export function Reach({ org }: { org: AgencyFace }) {
  if (!org.phone && !org.email) return null;
  const link = "flex min-h-11 items-center break-all text-[16px] font-medium underline-offset-4 hover:underline";
  return (
    <div>
      {org.phone && (
        <a href={`tel:+1${org.phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")}`} className={cn(link, "tabular-nums")}>
          {formatPhone(org.phone)}
        </a>
      )}
      {org.email && (
        <a href={`mailto:${org.email}`} className={link}>
          {org.email}
        </a>
      )}
    </div>
  );
}
