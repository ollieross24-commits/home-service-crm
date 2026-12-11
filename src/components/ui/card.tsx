import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("rounded-lg border border-border bg-surface shadow-sm", className)} {...props} />;
}

export function CardHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    // A description needs room to read as a sentence, so only then does the title hold a wide minimum. A bare title
    // keeps its buttons on the same line, centred with it, instead of pushing them onto a second row on a phone.
    <div className={cn("flex flex-wrap justify-between gap-x-4 gap-y-2 border-b border-border px-5 py-3.5", description ? "items-start" : "items-center", className)}>
      <div className={cn("flex-1", description ? "min-w-[min(100%,14rem)]" : "min-w-[min(100%,8rem)]")}>
        <h2 className="text-[14.5px] font-semibold leading-6">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("px-5 py-4", className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex items-center justify-end gap-2 border-t border-border bg-surface-2/50 px-5 py-3 rounded-b-lg", className)} {...props} />;
}
