"use client";
import { Dialog as D } from "radix-ui";
import { X } from "lucide-react";
import { useRef, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useSheetDrag } from "./use-sheet-drag";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
  size = "md",
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: ComponentProps<typeof D.Content> & { title: ReactNode; description?: ReactNode; size?: "sm" | "md" | "lg" | "xl" }) {
  const width = { sm: "sm:max-w-sm", md: "sm:max-w-lg", lg: "sm:max-w-2xl", xl: "sm:max-w-4xl" }[size];
  const close = useRef<HTMLButtonElement>(null);
  /** Most dialogs here open without a DialogTrigger, so we remember what to go back to for people using a keyboard. */
  const opener = useRef<Element | null>(null);
  const sheet = useSheetDrag<HTMLDivElement>(() => close.current?.click());
  return (
    <D.Portal>
      {/* The content sits inside the scrim so a drag can dim the scrim as the sheet moves. */}
      <D.Overlay className="dlg-scrim fixed inset-0 z-50">
        <D.Content
          ref={sheet}
          className={cn(
            // Phones: a sheet that rises from the bottom edge and can be pulled back down. Wider screens: a centred card.
            "dlg fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] w-full flex-col rounded-t-[22px] border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] shadow-lg focus:outline-none",
            "sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-[8vh] sm:max-h-[84vh] sm:w-[calc(100%-2rem)] sm:-translate-x-1/2 sm:rounded-xl sm:border sm:pb-0",
            width,
            className,
          )}
          onOpenAutoFocus={(e) => {
            opener.current = document.activeElement;
            onOpenAutoFocus?.(e);
          }}
          onCloseAutoFocus={(e) => {
            onCloseAutoFocus?.(e);
            const back = opener.current;
            if (e.defaultPrevented || !(back instanceof HTMLElement) || back === document.body || !back.isConnected) return;
            e.preventDefault();
            back.focus({ preventScroll: true });
          }}
          {...props}
        >
        <div data-sheet-handle className="touch-none select-none pt-2 sm:hidden" aria-hidden>
          <div className="mx-auto h-1.5 w-10 rounded-full bg-border-strong" />
        </div>
        <div data-sheet-handle className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 max-sm:touch-none max-sm:pt-2">
          <div>
            <D.Title className="text-[15px] font-semibold">{title}</D.Title>
            {description ? <D.Description className="mt-1 text-[13px] text-muted-foreground">{description}</D.Description> : <D.Description className="sr-only">{typeof title === "string" ? title : "Dialog"}</D.Description>}
          </div>
          <D.Close ref={close} className="-m-2 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-surface-2 hover:text-foreground sm:size-9" aria-label="Close">
            <X className="size-[18px]" />
          </D.Close>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain">{children}</div>
        </D.Content>
      </D.Overlay>
    </D.Portal>
  );
}

export function DialogBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("space-y-4 px-5 py-4", className)} {...props} />;
}

export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  // Stays pinned to the bottom of a long form so the main action is always in reach.
  return <div className={cn("sticky bottom-0 z-10 flex items-center justify-end gap-2 border-t border-border bg-surface px-5 py-3 sm:rounded-b-xl", className)} {...props} />;
}

export function Sheet({ children, ...props }: ComponentProps<typeof D.Root>) {
  return <D.Root {...props}>{children}</D.Root>;
}

export function SheetContent({ title, children, side = "right", className }: { title: ReactNode; children: ReactNode; side?: "left" | "right"; className?: string }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-black/40" />
      <D.Content
        className={cn(
          "fixed inset-y-0 z-50 flex w-[min(92vw,440px)] flex-col bg-surface shadow-lg focus:outline-none",
          side === "right" ? "right-0 border-l border-border" : "left-0 border-r border-border",
          className,
        )}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <D.Title className="text-[15px] font-semibold">{title}</D.Title>
          <D.Description className="sr-only">{typeof title === "string" ? title : "Panel"}</D.Description>
          <D.Close className="rounded p-1 text-muted-foreground hover:bg-surface-2" aria-label="Close">
            <X className="size-4" />
          </D.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </D.Content>
    </D.Portal>
  );
}
