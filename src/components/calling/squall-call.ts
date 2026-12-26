"use client";
import { useSyncExternalStore } from "react";
import type { Call, Device } from "@twilio/voice-sdk";
import { callPassAction } from "@/app/(app)/outbound/actions";

/**
 * The call going on inside Squall. It lives outside React, so moving to another page doesn't hang up. There is one
 * at a time per tab.
 */
export type SquallCall = {
  prospectId: string;
  personId: string | null;
  name: string;
  phone: string;
  state: "connecting" | "ringing" | "live" | "ended";
  /** When they picked up. */
  since: number | null;
  muted: boolean;
  /** Why it stopped, when that wasn't a normal goodbye. */
  problem: string | null;
};

let now: SquallCall | null = null;
let device: Device | null = null;
let call: Call | null = null;
/** Counts calls, so an answer that comes late for an earlier one is dropped. */
let turn = 0;
const listeners = new Set<() => void>();

function set(next: SquallCall | null) {
  now = next;
  listeners.forEach((fn) => fn());
}
const change = (part: Partial<SquallCall>) => now && set({ ...now, ...part });

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const useSquallCall = () => useSyncExternalStore(subscribe, () => now, () => null);
export const isOnCall = (c: SquallCall | null) => !!c && c.state !== "ended";

function inWords(e: unknown): string {
  const { name, code, message } = (e ?? {}) as { name?: string; code?: number; message?: string };
  if (name === "NotAllowedError" || code === 31401 || code === 31208) return "Squall can't use your microphone. Allow it for this site in your browser, then call again.";
  if (name === "NotFoundError" || code === 31402) return "No microphone was found. Plug one in, then call again.";
  if (code === 31005 || code === 31009 || code === 53000 || code === 53405) return "The connection to Twilio dropped. Check your internet, then call again.";
  if (code === 20101 || code === 20104 || code === 31204 || code === 31205) return "Twilio didn't accept Squall's key. Connect Twilio again under Settings, Integrations.";
  return message ? `The call didn't go through: ${message}` : "The call didn't go through. Try again.";
}

function close() {
  call = null;
  device?.destroy();
  device = null;
}

function stop(problem: string | null) {
  turn++;
  close();
  change({ state: "ended", problem });
}

async function pass(): Promise<string> {
  const r = await callPassAction();
  if (!r.ok) throw new Error(r.message ?? "Squall couldn't start the call.");
  return r.data as string;
}

export async function startCall(to: { prospectId: string; personId?: string | null; name: string; phone: string; from: string }) {
  if (isOnCall(now)) return;
  const mine = ++turn;
  close();
  set({ prospectId: to.prospectId, personId: to.personId ?? null, name: to.name, phone: to.phone, state: "connecting", since: null, muted: false, problem: null });
  try {
    // Asked first, so a refused microphone costs nothing and says why.
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    mic.getTracks().forEach((t) => t.stop());
    const [{ Device: Phone }, token] = await Promise.all([import("@twilio/voice-sdk"), pass()]);
    if (mine !== turn) return;
    // closeProtection: the browser asks before a tab with a call in it is closed.
    const d = new Phone(token, { closeProtection: true, logLevel: "error" });
    device = d;
    d.on("error", (e) => mine === turn && stop(inWords(e)));
    d.on("tokenWillExpire", () => void pass().then((t) => d.updateToken(t), () => null));
    const c = await d.connect({ params: { prospectId: to.prospectId, personId: to.personId ?? "", callFrom: to.from } });
    if (mine !== turn) {
      c.disconnect();
      d.destroy();
      return;
    }
    call = c;
    c.on("ringing", () => mine === turn && change({ state: "ringing" }));
    // With answerOnBridge this comes when the other side picks up, not when Twilio does.
    c.on("accept", () => mine === turn && change({ state: "live", since: Date.now() }));
    c.on("mute", (muted: boolean) => mine === turn && change({ muted }));
    c.on("error", (e) => mine === turn && stop(inWords(e)));
    for (const done of ["disconnect", "cancel", "reject"] as const) c.on(done, () => mine === turn && stop(null));
  } catch (e) {
    if (mine === turn) stop(e instanceof Error && e.constructor === Error ? e.message : inWords(e));
  }
}

export function hangUp() {
  call?.disconnect();
  if (isOnCall(now)) stop(null);
}
export const toggleMute = () => call?.mute(!call.isMuted());
/** For "press 1 for sales". */
export const pressKey = (key: string) => call?.sendDigits(key);
export const dismissCall = () => !isOnCall(now) && set(null);
