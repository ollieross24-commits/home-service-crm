import type { ReactNode } from "react";

export const metadata = { robots: { index: false } };

export default function RateLayout({ children }: { children: ReactNode }) {
  return <div className="grid min-h-dvh place-items-center bg-background px-4 py-10">{children}</div>;
}
