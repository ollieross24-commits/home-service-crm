"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SEND_LIMIT } from "@/lib/file-requests";
import { FILE_TYPES } from "@/lib/shared-files";
import { shrinkPhoto } from "@/lib/shrink-photo";

const SENT = "client-files-sent";

/** A phone photo can be bigger than a request may be. It gets smaller first; a PDF or a logo is never touched. */
async function ready(file: File): Promise<File> {
  const heic = /\.hei[cf]$/i.test(file.name) || /hei[cf]/.test(file.type);
  if (!heic && !(file.size > SEND_LIMIT && /^image\/(jpeg|webp)$/.test(file.type))) return file;
  return (await shrinkPhoto(file, 3000)) ?? file;
}

/** The button that sends files, for one thing they were asked for or for anything else. */
export function SendFiles({ token, request, about, label, main }: { token: string; request?: string; /** What it's for, for who can't see the line it's on. */ about?: string; label: string; main?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [at, setAt] = useState<{ n: number; of: number } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);

  async function send(list: File[]) {
    const sent: string[] = [];
    const bad: string[] = [];
    setProblems([]);
    for (const [i, original] of list.entries()) {
      setAt({ n: i + 1, of: list.length });
      const file = await ready(original);
      if (file.size > SEND_LIMIT) {
        bad.push(`${original.name} is over 4 MB, so it didn't go. Send a smaller one, or email it to us.`);
        continue;
      }
      const body = new FormData();
      body.append("file", file);
      body.append("request", request ?? "");
      body.append("first", sent.length ? "0" : "1");
      body.append("count", String(list.length));
      const r = await fetch(`/client/${token}/file`, { method: "POST", body }).catch(() => null);
      if (r?.ok) sent.push(original.name);
      else {
        const said = r ? ((await r.json().catch(() => null)) as { error?: string } | null)?.error : "There's no connection. Try again in a moment.";
        bad.push(`${original.name} didn't go. ${said ?? (r?.status === 413 ? "It's too big. Send one under 4 MB." : "Try again.")}`);
      }
    }
    setAt(null);
    setProblems(bad);
    if (sent.length) {
      window.dispatchEvent(new CustomEvent(SENT, { detail: sent }));
      router.refresh();
    }
  }

  return (
    <div className="min-w-0">
      <input
        ref={input}
        type="file"
        multiple
        accept={FILE_TYPES}
        className="hidden"
        aria-label={about ? `${label}: ${about}` : label}
        onChange={(e) => {
          const list = Array.from(e.target.files ?? []).slice(0, 20);
          e.target.value = "";
          if (list.length) void send(list);
        }}
      />
      <Button type="button" size="lg" variant={main ? "primary" : "secondary"} loading={at !== null} aria-label={about && !at ? `${label}: ${about}` : undefined} onClick={() => input.current?.click()}>
        {at ? (at.of > 1 ? `Sending ${at.n} of ${at.of}` : "Sending") : label}
      </Button>
      {problems.length > 0 && (
        <div role="alert" className="mt-3 max-w-[60ch] space-y-1 text-[15px] leading-relaxed text-danger">
          {problems.map((p) => (
            <p key={p} className="break-words">{p}</p>
          ))}
        </div>
      )}
    </div>
  );
}

/** Says that it arrived. It sits apart from the buttons, because a request leaves the page once it's settled. */
export function SentNote({ name }: { name: string }) {
  const [files, setFiles] = useState<string[]>([]);
  useEffect(() => {
    const on = (e: Event) => setFiles((e as CustomEvent<string[]>).detail);
    window.addEventListener(SENT, on);
    return () => window.removeEventListener(SENT, on);
  }, []);
  return (
    <div role="status" className={files.length ? "mt-6" : undefined}>
      {files.length > 0 && (
        <p className="flex items-start gap-2.5 text-[16px] leading-relaxed">
          <Check className="mt-1 size-[18px] shrink-0 text-success" aria-hidden />
          <span className="min-w-0 break-words">{files.length === 1 ? `${name} has ${files[0]} now.` : `${name} has your ${files.length} files now.`}</span>
        </p>
      )}
    </div>
  );
}
