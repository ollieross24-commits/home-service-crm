"use client";
import { useEffect } from "react";

/**
 * Puts the current business type on <html> so the whole app, including menus and dialogs rendered outside the
 * shell, takes that business's accent colour.
 */
export function BizAccent({ kind }: { kind: string }) {
  useEffect(() => {
    document.documentElement.dataset.biz = kind;
  }, [kind]);
  return null;
}
