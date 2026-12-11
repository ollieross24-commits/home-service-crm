"use client";
import { useState } from "react";
import { Check, Copy, Gift, Share2 } from "lucide-react";

/** The customer sharing their own link from their own phone: nothing is sent by Squall. */
export function ReferCard({ url, reward, company }: { url: string; reward: string | null; company: string }) {
  const [copied, setCopied] = useState(false);
  const text = `${company} did a great job for me. Ask them for a quote here:`;
  async function share() {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: company, text, url });
        return;
      }
    } catch {
      return; // closed the share sheet
    }
    await copy();
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the link is shown below to copy by hand */
    }
  }
  return (
    <section aria-label="Refer a neighbour" className="rounded-xl border border-primary/30 bg-primary/5 p-4">
      <p className="flex items-center gap-2 text-[15px] font-semibold">
        <Gift className="size-4 text-primary" aria-hidden /> Refer a neighbour
      </p>
      <p className="mt-0.5 text-[13.5px] text-muted-foreground">
        Know someone who needs {company}? Send them your link.
        {reward ? <> When they become a customer, you get <strong className="font-medium text-foreground">{reward}</strong>.</> : null}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={share} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-[14px] font-medium text-primary-foreground hover:bg-primary/90">
          <Share2 className="size-4" aria-hidden /> Share my link
        </button>
        <a href={`sms:?&body=${encodeURIComponent(`${text} ${url}`)}`} className="inline-flex h-10 items-center rounded-lg border border-border bg-surface px-4 text-[14px] font-medium hover:bg-surface-2">
          Text it
        </a>
        <button type="button" onClick={copy} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-[14px] font-medium hover:bg-surface-2">
          {copied ? <Check className="size-4 text-success" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="mt-2 break-all text-[12px] text-subtle-foreground">{url}</p>
    </section>
  );
}
