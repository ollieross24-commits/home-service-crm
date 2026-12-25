import type { ReactNode } from "react";
import { KeepClick } from "@/components/keep-click";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <KeepClick />
    </>
  );
}
