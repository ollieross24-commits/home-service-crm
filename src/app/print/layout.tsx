import type { ReactNode } from "react";
import { PrintButton } from "./print-button";

export const metadata = { title: "Job sheet", robots: { index: false } };

export default function PrintLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-white text-black">
      <div className="mx-auto max-w-[800px] p-6 print:p-0">
        <div className="mb-4 flex justify-end print:hidden">
          <PrintButton />
        </div>
        {children}
      </div>
    </div>
  );
}
