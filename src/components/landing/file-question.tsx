"use client";
import { useRef, useState } from "react";
import { FileText, ImageIcon, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SEND_LIMIT } from "@/lib/file-requests";
import { MOST_FILES, type PageField } from "@/lib/landing-pages";
import { FILE_TYPES, fileSize } from "@/lib/shared-files";
import { cantFit } from "@/lib/shrink-photo";

/** A question that takes photos and PDFs. They stay on the visitor's own device until the form is sent. */
export function FileQuestion({ id, f, picked, onChange, error, busy }: { id: string; f: PageField; picked: File[]; onChange: (files: File[]) => void; error?: string; busy: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [left, setLeft] = useState<string | null>(null);
  const add = (list: File[]) => {
    const big = list.filter((x) => cantFit(x, SEND_LIMIT));
    const all = [...picked, ...list.filter((x) => !big.includes(x) && !picked.some((p) => p.name === x.name && p.size === x.size && p.lastModified === x.lastModified))];
    setLeft(big.length ? `${big.map((x) => x.name).join(", ")} ${big.length === 1 ? "is" : "are"} over 4 MB, so ${big.length === 1 ? "it wasn't" : "they weren't"} added.` : all.length > MOST_FILES ? `Only ${MOST_FILES} fit here. The first ${MOST_FILES} were kept.` : null);
    onChange(all.slice(0, MOST_FILES));
  };
  const said = error ?? left;
  return (
    <div role="group" aria-labelledby={`${id}-words`}>
      <p id={`${id}-words`} className="mb-1.5 text-[14.5px] font-medium">
        {f.label}
        {f.required && <span className="text-danger"> *</span>}
      </p>
      <input
        ref={input}
        type="file"
        multiple
        accept={FILE_TYPES}
        className="hidden"
        aria-label={f.label}
        onChange={(e) => {
          const list = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (list.length) add(list);
        }}
      />
      {picked.length > 0 && (
        <ul className="mb-2 divide-y divide-border rounded-md border border-border">
          {picked.map((x, i) => {
            const Icon = /pdf$/i.test(x.type || x.name) ? FileText : ImageIcon;
            return (
              <li key={`${x.name}-${x.size}-${x.lastModified}`} className="flex min-h-11 items-center gap-2.5 pl-3 text-[15px]">
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{x.name}</span>
                <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">{fileSize(x.size)}</span>
                <Button type="button" variant="ghost" size="icon" className="size-11" disabled={busy} aria-label={`Remove ${x.name}`} onClick={() => { setLeft(null); onChange(picked.filter((_, k) => k !== i)); button.current?.focus(); }}>
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <Button ref={button} id={id} type="button" variant="secondary" size="lg" disabled={busy || picked.length >= MOST_FILES} aria-describedby={`${id}-desc`} className="h-11 text-[15.5px]" onClick={() => input.current?.click()}>
        {picked.length ? "Add more" : "Choose files"}
      </Button>
      <p id={`${id}-desc`} role={said ? "alert" : undefined} className={said ? "mt-1.5 break-words text-[13px] text-danger" : "mt-1.5 text-[13px] text-muted-foreground"}>
        {said ?? `Up to ${MOST_FILES} photos or PDFs. A PDF can be 4 MB.`}
      </p>
    </div>
  );
}
