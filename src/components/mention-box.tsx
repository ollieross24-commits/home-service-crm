"use client";
import { useId, useRef, useState, type ComponentProps } from "react";
import { Avatar } from "@/components/ui/misc";
import { Textarea } from "@/components/ui/input";
import { findMentions, matching, typingMention, type Teammate } from "@/lib/mentions";
import { cn } from "@/lib/utils";

/** A text box that offers teammates once somebody types an @. The list opens above the box, or below it with `under`. */
export function MentionBox({ team, under, onChange, onKeyDown, onBlur, className, ...props }: Omit<ComponentProps<typeof Textarea>, "ref"> & { team: Teammate[]; under?: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useId();
  const [open, setOpen] = useState<{ from: number; typed: string } | null>(null);
  const [on, setOn] = useState(0);
  const found = open ? matching(open.typed, team) : [];
  // Nothing left to offer once the whole name is there.
  const shown = found.length === 1 && found[0].name.toLowerCase() === open?.typed.trim().toLowerCase() ? [] : found;
  const at = Math.min(on, shown.length - 1);
  const look = (el: HTMLTextAreaElement) => {
    const now = el.selectionStart === el.selectionEnd ? typingMention(el.value.slice(0, el.selectionStart)) : null;
    if (now?.from !== open?.from || now?.typed !== open?.typed) setOn(0);
    setOpen(now);
  };
  const pick = (m: Teammate) => {
    const el = box.current;
    if (!el || !open) return;
    const [before, after] = [el.value.slice(0, open.from), el.value.slice(open.from + 1 + open.typed.length)];
    const put = `${before}@${m.name}${/^\s/.test(after) ? "" : " "}`;
    // Typed for them, so forms that keep the value themselves hear about it too.
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, put + after);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.focus();
    el.setSelectionRange(put.length, put.length);
    setOpen(null);
  };
  return (
    <div className="relative min-w-0 flex-1">
      <Textarea
        {...props}
        ref={box}
        className={className}
        aria-autocomplete="list"
        aria-controls={shown.length ? list : undefined}
        aria-activedescendant={shown.length ? `${list}-${at}` : undefined}
        onChange={(e) => {
          onChange?.(e);
          look(e.currentTarget);
        }}
        onClick={(e) => look(e.currentTarget)}
        onBlur={(e) => {
          onBlur?.(e);
          setOpen(null);
        }}
        onKeyDown={(e) => {
          if (shown.length && !e.nativeEvent.isComposing) {
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (step) return e.preventDefault(), setOn((at + step + shown.length) % shown.length);
            if ((e.key === "Enter" && !e.metaKey && !e.ctrlKey) || e.key === "Tab") return e.preventDefault(), pick(shown[at]);
            if (e.key === "Escape") return e.stopPropagation(), e.preventDefault(), setOpen(null);
          }
          onKeyDown?.(e);
        }}
      />
      {shown.length > 0 && (
        <ul id={list} role="listbox" aria-label="Teammates" className={cn("absolute left-0 z-30 w-64 max-w-full rounded-lg border border-border bg-surface p-1 shadow-lg", under ? "top-full mt-1" : "bottom-full mb-1")}>
          {shown.map((m, i) => (
            // Pressing keeps the cursor in the box, so the list is still there when the finger or mouse comes up.
            // A mouse that just happens to lie where the list opens doesn't choose anybody.
            <li key={m.userId} id={`${list}-${i}`} role="option" aria-selected={i === at} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(m)} onPointerMove={(e) => void ((e.movementX || e.movementY) && setOn(i))} className={cn("flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-2 text-[14px]", i === at && "bg-surface-2")}>
              <Avatar name={m.name} size={24} />
              <span className="min-w-0 truncate">{m.name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A note's words, with the teammates in it standing out. */
export function WithMentions({ text, team }: { text: string; team: Teammate[] }) {
  const out: React.ReactNode[] = [];
  let from = 0;
  for (const h of findMentions(text, team)) {
    if (h.start < from) continue;
    out.push(text.slice(from, h.start), <span key={h.start} className="font-medium text-primary">{text.slice(h.start, h.end)}</span>);
    from = h.end;
  }
  return <>{out}{text.slice(from)}</>;
}
