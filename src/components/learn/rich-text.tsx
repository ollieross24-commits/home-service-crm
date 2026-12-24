import { Fragment, type ReactNode } from "react";

const TOKEN = /(\*\*.+?\*\*|\[[^\]\n]{1,300}\]\(https?:\/\/[^\s<>"')]+\)|https?:\/\/[^\s<>"']+)/g;
const LINK = "break-words text-[var(--page-ink,var(--primary))] underline underline-offset-4";

/** Bold, [words](https://address) and bare web addresses inside a line. Built from pieces, never from HTML, so nothing typed can become markup. */
function inline(text: string): ReactNode {
  return text.split(TOKEN).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("**")) return <strong key={i} className="font-semibold">{inline(part.slice(2, -2))}</strong>;
    const named = /^\[([^\]]+)\]\((.+)\)$/.exec(part);
    if (named)
      return URL.canParse(named[2]) ? (
        <a key={i} href={named[2]} target="_blank" rel="noreferrer noopener" className={LINK}>
          {named[1]}
        </a>
      ) : (
        named[1]
      );
    const url = part.replace(/[.,;:!?)\]]+$/, "");
    if (!URL.canParse(url)) return part;
    return (
      <Fragment key={i}>
        <a href={url} target="_blank" rel="noreferrer noopener" className={LINK}>
          {url.replace(/^https?:\/\/(www\.)?/, "")}
        </a>
        {part.slice(url.length)}
      </Fragment>
    );
  });
}

type Piece = { kind: "h" | "p"; text: string } | { kind: "ul" | "ol"; items: string[] };

/** Splits plain words into headings ("# "), lists ("- " or "1. ") and paragraphs. */
function pieces(body: string): Piece[] {
  const out: Piece[] = [];
  let open = false;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    const last = out[out.length - 1];
    const list = /^[-*]\s+(.*)/.exec(line)?.[1];
    const step = /^\d{1,2}[.)]\s+(.*)/.exec(line)?.[1];
    const kind = list !== undefined ? "ul" : step !== undefined ? "ol" : null;
    if (kind) {
      const text = (list ?? step)!;
      if (last && last.kind === kind) (last as { items: string[] }).items.push(text);
      else out.push({ kind, items: [text] });
    } else if (/^#{1,3}\s/.test(line)) out.push({ kind: "h", text: line.replace(/^#+\s+/, "") });
    else if (line && open && last?.kind === "p") last.text += `\n${line}`;
    else if (line) out.push({ kind: "p", text: line });
    open = !!line && !kind && !line.startsWith("#");
  }
  return out;
}

export function RichText({ body }: { body: string }) {
  return (
    <div className="max-w-[68ch] space-y-4 text-[17px] leading-[1.65]">
      {pieces(body).map((x, i) => {
        if (x.kind === "h") return <h2 key={i} className="pt-3 text-[20px] font-semibold leading-snug first:pt-0">{inline(x.text)}</h2>;
        if (x.kind === "p") return <p key={i} className="whitespace-pre-line">{inline(x.text)}</p>;
        const L = x.kind;
        return (
          <L key={i} className={L === "ul" ? "list-disc space-y-1.5 pl-6 marker:text-muted-foreground" : "list-decimal space-y-1.5 pl-6 marker:tabular-nums marker:text-muted-foreground"}>
            {(x as { items: string[] }).items.map((t, j) => <li key={j}>{inline(t)}</li>)}
          </L>
        );
      })}
    </div>
  );
}
