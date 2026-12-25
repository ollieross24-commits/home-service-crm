"use client";
import Script from "next/script";
import { useEffect, useRef } from "react";

/** A landing page at its own address, drawn by the same script that draws it on the business's website. */
export function HostedLanding({ publicId, framed, page, dark, by }: { publicId: string; framed: boolean; page: string | null; dark: boolean; by: string }) {
  const root = useRef<HTMLDivElement>(null);
  // In a frame, the website around it is told how tall this is.
  useEffect(() => {
    if (!framed || !root.current) return;
    const post = () => window.parent.postMessage({ type: "crm-form-height", form: publicId, height: root.current!.scrollHeight }, "*");
    const ro = new ResizeObserver(post);
    ro.observe(root.current);
    post();
    return () => ro.disconnect();
  }, [framed, publicId]);
  // Its colours are the owner's choice, so they don't follow the visitor's own dark mode.
  const paper = dark ? "bg-[#0c0f15] text-[#eef1f6]" : "bg-[#f3f5f7] text-[#1a1d24]";
  return (
    <main ref={root} className={framed ? `${dark ? "text-[#eef1f6]" : "text-[#1a1d24]"} p-1` : `min-h-dvh px-4 py-8 sm:px-8 sm:py-14 ${paper}`}>
      <div className="mx-auto max-w-6xl">
        {!framed && <p className="mb-8 text-title font-semibold sm:mb-12">{by}</p>}
        <div data-crm-form={publicId} data-page={page ?? undefined} data-framed={framed ? "" : undefined} />
      </div>
      <Script src="/embed.js" strategy="afterInteractive" />
    </main>
  );
}
