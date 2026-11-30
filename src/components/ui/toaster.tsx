"use client";
import { Toaster as Sonner } from "sonner";
import { useTheme } from "next-themes";

export function Toaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Sonner
      theme={(resolvedTheme as "light" | "dark") ?? "light"}
      position="bottom-right"
      toastOptions={{
        classNames: {
          toast: "!bg-surface !text-foreground !border-border !shadow-lg !rounded-md",
          description: "!text-muted-foreground",
        },
      }}
    />
  );
}
