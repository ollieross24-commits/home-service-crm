import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonVariants } from "./button";
import { cn } from "@/lib/utils";

export function Pagination({ page, pageSize, total, hrefFor }: { page: number; pageSize: number; total: number; hrefFor: (page: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return <p className="px-5 py-3 text-[12.5px] text-muted-foreground">{total} total</p>;
  return (
    <div className="flex items-center justify-between border-t border-border px-5 py-2.5 text-[13px]">
      <span className="text-muted-foreground">
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
      </span>
      <div className="flex gap-1">
        <Link aria-disabled={page <= 1} href={hrefFor(Math.max(1, page - 1))} className={cn(buttonVariants({ variant: "secondary", size: "sm" }), page <= 1 && "pointer-events-none opacity-50")}>
          <ChevronLeft /> Prev
        </Link>
        <Link aria-disabled={page >= pages} href={hrefFor(Math.min(pages, page + 1))} className={cn(buttonVariants({ variant: "secondary", size: "sm" }), page >= pages && "pointer-events-none opacity-50")}>
          Next <ChevronRight />
        </Link>
      </div>
    </div>
  );
}
