"use client";
import { useEffect, useState } from "react";
import { LATEST_WHATS_NEW_ID } from "@/lib/whats-new";

export const SEEN_KEY = "squall.whatsNewSeen";

/** True until this person has opened "What's new" since the newest entry was added. Remembered per device. */
export function useHasNewUpdates() {
  const [has, setHas] = useState(false);
  useEffect(() => {
    const read = () => {
      try {
        setHas(localStorage.getItem(SEEN_KEY) !== LATEST_WHATS_NEW_ID);
      } catch {
        setHas(false);
      }
    };
    read();
    window.addEventListener("whats-new-seen", read);
    return () => window.removeEventListener("whats-new-seen", read);
  }, []);
  return has;
}

export function NewDot({ className = "" }: { className?: string }) {
  return <span aria-hidden className={`size-2 rounded-full bg-primary ${className}`} />;
}
