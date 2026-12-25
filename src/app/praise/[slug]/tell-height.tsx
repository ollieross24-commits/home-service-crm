"use client";
import { useEffect } from "react";

/** Tells the website this sits in how tall the reviews are, so there's no scroll bar inside the page. */
export function TellHeight({ of }: { of: string }) {
  useEffect(() => {
    const el = document.getElementById(of);
    if (!el || window.parent === window) return;
    const tell = () => window.parent.postMessage({ squallReviews: el.offsetHeight }, "*");
    const ro = new ResizeObserver(tell);
    ro.observe(el);
    tell();
    return () => ro.disconnect();
  }, [of]);
  return null;
}
