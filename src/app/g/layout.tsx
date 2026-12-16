import type { ReactNode } from "react";

export const metadata = { robots: { index: false } };

export default function GiftLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-dvh bg-background px-3 py-6 sm:px-6 sm:py-10 print:bg-white print:p-0">{children}</div>;
}
