"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHAT_MAX, mainStarters, starters, type Who } from "@/lib/ai-chat";
import type { BusinessKind } from "@/lib/industries";
import { openAsk, WhoPicker } from "./ask-squall";

/** The assistant on a business's home page. It opens the Ask Squall panel, where the answer shows up. */
export function AskBox({ kind, name, taught, main }: { kind: BusinessKind; name: string; taught: { done: number; of: number } | null; main: boolean }) {
  const [text, setText] = useState("");
  const [who, setWho] = useState<Who>("business");
  const all = who === "main";
  const ask = (q: string) => openAsk(who, q);
  return (
    <section aria-labelledby="ask-box" className="mb-5 rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-sm)] sm:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="ask-box" className="text-body font-semibold">
          Ask Squall about {all ? "all your businesses" : name}
        </h2>
        {all ? (
          <Link href="/settings/main-ai" className="text-small font-medium text-primary hover:underline">
            Your main AI
          </Link>
        ) : taught && (
          <Link href="/settings/ai" className="text-small font-medium text-primary hover:underline">
            {taught.done < taught.of ? `Train your AI, ${taught.done} of ${taught.of} answered` : "Train your AI"}
          </Link>
        )}
      </div>
      {main && <WhoPicker who={who} name={name} onPick={setWho} className="mt-3 sm:inline-flex sm:max-w-full" />}
      <form
        className="mt-3 flex items-center gap-2 rounded-lg border border-border-strong bg-surface p-1 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25"
        onSubmit={(e) => {
          e.preventDefault();
          ask(text.trim());
          setText("");
        }}
      >
        <input
          value={text}
          maxLength={CHAT_MAX}
          onChange={(e) => setText(e.target.value)}
          aria-label="Ask Squall a question"
          placeholder={all ? "Ask about any of them" : "Ask or tell it something"}
          className="h-9 min-w-0 flex-1 bg-transparent px-2.5 text-lead placeholder:text-subtle-foreground focus:outline-none sm:text-body"
        />
        <Button type="submit" size="icon" aria-label="Ask">
          <ArrowUp />
        </Button>
      </form>
      <ul className="mt-3 flex flex-wrap gap-2">
        {(all ? mainStarters : starters(kind)).map((s) => (
          <li key={s}>
            <button type="button" onClick={() => ask(s)} className="min-h-9 rounded-full border border-border px-3 text-small text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground">
              {s}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
