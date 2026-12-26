"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/** Not in TypeScript's own list yet. https://developer.mozilla.org/docs/Web/API/Document_Picture-in-Picture_API */
type FloatingWindows = { window: Window | null; requestWindow(options?: { width?: number; height?: number }): Promise<Window> };
const floating = () => (window as Window & { documentPictureInPicture?: FloatingWindows }).documentPictureInPicture;

const KEY = "squall:dialer-on-top";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const readWanted = () => {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
};
const readSupport = (): "yes" | "no" | "other-browser" => (floating() ? "yes" : matchMedia("(hover: hover) and (pointer: fine)").matches ? "other-browser" : "no");

/** Gives the floating window the page's look. It starts out as an empty document. */
function dress(win: Window) {
  const from = document.documentElement;
  const to = win.document.documentElement;
  to.className = from.className;
  to.lang = from.lang;
  to.style.colorScheme = from.style.colorScheme;
  win.document.title = "Squall call";
  for (const node of document.querySelectorAll('link[rel="stylesheet"], style')) win.document.head.append(win.document.importNode(node, true));
  win.document.body.className = "bg-background font-sans text-body text-foreground";
}

/**
 * A small window that stays above every other app, so the script and the result buttons aren't covered by the
 * Mac's phone app. Phones and Safari don't have it; there the call works as it always did.
 */
export function useCallWindow() {
  const support = useSyncExternalStore(subscribe, readSupport, () => "no" as const);
  const wanted = useSyncExternalStore(subscribe, readWanted, () => true);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const win = useRef<Window | null>(null);

  // Leaving the dialer closes it: nothing would be left to fill it.
  useEffect(() => () => win.current?.close(), []);

  const open = async () => {
    const api = floating();
    if (!api || win.current) return;
    try {
      const w = await api.requestWindow({ width: 400, height: 680 });
      win.current = w;
      dress(w);
      w.addEventListener("pagehide", () => {
        win.current = null;
        setBody(null);
      });
      setBody(w.document.body);
    } catch {
      // Refused by the browser. The call itself still goes ahead.
    }
  };

  const setWanted = (on: boolean) => {
    try {
      localStorage.setItem(KEY, on ? "on" : "off");
    } catch {
      // Private browsing: it stays on.
    }
    if (!on) win.current?.close();
    listeners.forEach((fn) => fn());
  };

  return { support, wanted, setWanted, open, body };
}
