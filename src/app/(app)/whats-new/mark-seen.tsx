"use client";
import { useEffect } from "react";
import { LATEST_WHATS_NEW_ID } from "@/lib/whats-new";
import { SEEN_KEY } from "@/components/shell/whats-new-dot";

/** Opening the page counts as having seen everything on it. */
export function MarkWhatsNewSeen() {
  useEffect(() => {
    try {
      localStorage.setItem(SEEN_KEY, LATEST_WHATS_NEW_ID);
      window.dispatchEvent(new Event("whats-new-seen"));
    } catch {
      // Private windows can block storage; the dot just stays.
    }
  }, []);
  return null;
}
