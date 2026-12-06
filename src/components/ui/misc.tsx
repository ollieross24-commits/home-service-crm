import type { ComponentProps, ReactNode } from "react";
import { cn, initials } from "@/lib/utils";

export function Avatar({ name, color, size = 28, className }: { name: string | null | undefined; color?: string | null; size?: number; className?: string }) {
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-primary-soft font-semibold text-primary-soft-foreground", className)}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38), ...(color ? { background: color, color: "#fff" } : {}) }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("animate-pulse rounded-md bg-surface-2", className)} {...props} />;
}

export function EmptyState({ icon, title, description, action, className }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      {icon && <div className="mb-3 rounded-full bg-surface-2 p-3 text-muted-foreground [&_svg]:size-5">{icon}</div>}
      <p className="text-[14.5px] font-medium">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, description, actions, children }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div data-tour="page-header" className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-[20px] font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-[13.5px] text-muted-foreground">{description}</p>}
        {children}
      </div>
      {actions && (
        <div data-tour="page-actions" className="flex flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </div>
  );
}

export function Alert({ tone = "info", title, children, className }: { tone?: "info" | "warning" | "danger" | "success"; title?: ReactNode; children?: ReactNode; className?: string }) {
  const tones = {
    info: "border-info/30 bg-info-soft text-foreground",
    warning: "border-warning/40 bg-warning-soft text-foreground",
    danger: "border-danger/30 bg-danger-soft text-foreground",
    success: "border-success/30 bg-success-soft text-foreground",
  };
  return (
    <div className={cn("rounded-md border px-3.5 py-2.5 text-[13.5px]", tones[tone], className)} role={tone === "danger" ? "alert" : "status"}>
      {title && <p className="font-medium">{title}</p>}
      {children && <div className={cn(title && "mt-0.5", "text-muted-foreground")}>{children}</div>}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{children}</kbd>;
}
