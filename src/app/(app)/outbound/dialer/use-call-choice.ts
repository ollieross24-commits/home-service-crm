"use client";
import { useSyncExternalStore } from "react";

export type CallNumber = { e164: string; name: string | null };
type How = "device" | "squall";

const HOW = "squall:call-with";
const FROM = "squall:call-from";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing: the choice lasts as long as the default does.
  }
  listeners.forEach((fn) => fn());
};

const deviceName = () => {
  const ua = navigator.userAgent;
  if (/iPhone|Android.*Mobile/.test(ua)) return "My phone";
  // An iPad says it is a Mac, but only the iPad has a touch screen.
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints < 2) return "My Mac";
  return "My device";
};
const onComputer = () => matchMedia("(hover: hover) and (pointer: fine)").matches;

/**
 * How this person calls on this device: through its own phone app, or inside Squall. A computer goes through its own
 * app until numbers are imported, and then through Squall. A phone keeps using itself, because it stops a call in a
 * web page when the screen goes dark. Whatever they pick themselves wins.
 */
export function useCallChoice(numbers: CallNumber[]) {
  const picked = useSyncExternalStore(subscribe, () => read(HOW), () => null);
  const pickedFrom = useSyncExternalStore(subscribe, () => read(FROM), () => null);
  const computer = useSyncExternalStore(subscribe, onComputer, () => false);
  const device = useSyncExternalStore(subscribe, deviceName, () => "My device");
  const how: How = !numbers.length ? "device" : picked === "device" || picked === "squall" ? picked : computer ? "squall" : "device";
  const from = numbers.find((n) => n.e164 === pickedFrom)?.e164 ?? numbers[0]?.e164 ?? "";
  return { how, device, numbers, from, setHow: (v: How) => write(HOW, v), setFrom: (v: string) => write(FROM, v) };
}
export type CallChoice = ReturnType<typeof useCallChoice>;
