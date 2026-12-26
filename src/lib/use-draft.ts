"use client";
import { toast } from "sonner";
import type { ActionState } from "./action-state";
import { checkWords } from "./ai-check";

/** The words of an AI draft. Says so when there's something in it the AI wasn't told. */
export function draftText(r: ActionState): string {
  const d = r.data as { text: string; check?: string[] };
  const words = checkWords(d.check ?? []);
  if (words) toast.warning(words, { duration: 15_000 });
  return d.text;
}
