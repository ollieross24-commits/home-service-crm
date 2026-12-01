import type { ReactNode } from "react";

export default function QuoteLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-dvh bg-background px-3 py-6 sm:px-6 sm:py-10">{children}</div>;
}
