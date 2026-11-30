"use client";
export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="rounded-md bg-black px-4 py-2 text-[13px] font-medium text-white">
      Print
    </button>
  );
}
