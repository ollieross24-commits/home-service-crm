import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { KeepClick } from "@/components/keep-click";

export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };
// Unlike the app, a page people read can be zoomed.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true };

export default function LearnLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <KeepClick />
    </>
  );
}
