"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHAT_MAX, starters } from "@/lib/ai-chat";
import type { BusinessKind } from "@/lib/industries";
import { ASK_EVENT } from "./ask-squall";

const ask = (q: string) => window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: q }));

/** The assistant on a business's home page. It opens the Ask Squall panel, where the answer shows up. */
export function AskBox({ kind, name, taught }: { kind: BusinessKind; name: string; taught: { done: number; of: number } | null }) {
  const [text, setText] = useState("");
  return (
    <section aria-labelledby="ask-box" className="mb-5 rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-sm)] sm:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="ask-box" className="text-body font-semibold">
          Ask Squall about {name}
        </h2>
        {taught && (
          <Link href="/settings/ai" className="text-small font-medium text-primary hover:underline">
            {taught.done < taught.of ? `Train your AI, ${taught.done} of ${taught.of} answered` : "Train your AI"}
          </Link>
        )}
      </div>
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
          placeholder="Ask or tell it something"
          className="h-9 min-w-0 flex-1 bg-transparent px-2.5 text-lead placeholder:text-subtle-foreground focus:outline-none sm:text-body"
        />
        <Button type="submit" size="icon" aria-label="Ask">
          <ArrowUp />
        </Button>
      </form>
      <ul className="mt-3 flex flex-wrap gap-2">
        {starters(kind).map((s) => (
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
