import type { ReactNode } from "react";

/** Sign-up gets the whole screen: one question at a time, no card around it. */
export default function OnboardLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-dvh bg-background">{children}</div>;
}
