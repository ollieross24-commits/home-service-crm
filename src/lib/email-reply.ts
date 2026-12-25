/**
 * Reading an email somebody wrote back: just their words, as plain text. Everything here comes from outside, so it's
 * read line by line and never with a pattern that can get slow on a strange one.
 */
const MAX_HTML = 500_000;
const MAX_LINES = 5000;
export const MAX_REPLY = 20_000;

/** Takes out characters a database or a screen can't handle, or that turn text around. */
export const cleanText = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\u00a0/g, " ");
/** The same, on one line. */
export const cleanLine = (s: string, max: number) => cleanText(s.slice(0, max * 4)).replace(/\s+/g, " ").trim().slice(0, max);

/** The address and name in a From line. A name can have an address in it too, so only the real one counts. */
export function senderOf(raw: string): { email: string; name: string | null } {
  const s = raw.slice(0, 1000);
  const m = /<([^<>\s]{3,254})>[^<>]*$/.exec(s);
  const email = (m ? m[1] : s.trim()).toLowerCase();
  const name = m ? cleanLine(s.slice(0, m.index).replace(/["\\]/g, ""), 120) : "";
  return { email: /^[^\s@<>"(),:;]{1,64}@[^\s@<>"(),:;]{1,190}$/.test(email) ? email : "", name: name && !name.includes("@") ? name : null };
}

const NAMED: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", hellip: "…", ndash: "–", mdash: "—", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç" };
const entities = (s: string) =>
  s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,8});/gi, (all, e: string) => {
    if (e[0] !== "#") return NAMED[e.toLowerCase()] ?? all;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
  });

/** Where mail apps put the email that was answered. */
const QUOTE = /gmail_quote|yahoo_quoted|divrplyfwdmsg|appendonsend|moz-cite-prefix/i;
const SKIP = new Set(["style", "script", "head", "title"]);
const BLOCK = new Set(["p", "div", "tr", "li", "ul", "ol", "table", "h1", "h2", "h3", "h4", "h5", "h6"]);

/** The words in an HTML email, up to the email it answers. */
export function textFromHtml(raw: string): string {
  const html = raw.slice(0, MAX_HTML);
  const lower = html.toLowerCase();
  // Kept in pieces: looking at the end of one long string after every tag would get slow.
  const out: string[] = [];
  let fresh = true;
  let any = false;
  const words = (s: string) => {
    const t = entities(s.replace(/\s+/g, " "));
    const put = fresh ? t.trimStart() : t;
    if (!put) return;
    out.push(put);
    fresh = false;
    any ||= /\S/.test(put);
  };
  const line = (always = false) => {
    if (always || !fresh) out.push("\n");
    fresh = true;
  };
  let i = 0;
  while (i < html.length) {
    const at = html.indexOf("<", i);
    words(html.slice(i, at < 0 ? undefined : at));
    if (at < 0) break;
    if (html.startsWith("<!--", at)) {
      const end = html.indexOf("-->", at);
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    const tag = /^<(\/?)([a-z][a-z0-9]{0,15})/.exec(lower.slice(at, at + 18));
    if (!tag && !/^<[!?/]/.test(html.slice(at, at + 2))) {
      words("<");
      i = at + 1;
      continue;
    }
    const end = html.indexOf(">", at);
    if (end < 0) break;
    i = end + 1;
    if (!tag) continue;
    const [, closing, name] = tag;
    if (SKIP.has(name) && !closing) {
      const shut = lower.indexOf(`</${name}`, i);
      if (shut < 0) break;
      const after = html.indexOf(">", shut);
      if (after < 0) break;
      i = after + 1;
    } else if (!closing && any && (name === "blockquote" || QUOTE.test(html.slice(at, Math.min(end, at + 500))))) break;
    else if (name === "br") line(true);
    else if (BLOCK.has(name)) line();
  }
  return out.join("");
}

const WROTE = /^(on|le)\b.*\b(wrote|a écrit)\s?:$/i;
const FROM = /^\*?(from|de)\s?:/i;
const SENT = /^\*?(sent|date|envoyé|envoye)\s?:/i;
const ORIGINAL = /^-{2,}\s?(original message|message d'origine|message original)/i;

/** Only what's new in a reply: the email it answers, which mail apps paste underneath, is taken off. */
export function newWords(raw: string): string {
  const lines = cleanText(raw.slice(0, MAX_HTML)).split("\n").slice(0, MAX_LINES).map((l) => l.trimEnd());
  const bare = lines.map((l) => l.trim().slice(0, 300));
  let cut = lines.length;
  for (let i = 0; i < lines.length && cut === lines.length; i++) {
    if (ORIGINAL.test(bare[i]) || (FROM.test(bare[i]) && bare.slice(i + 1, i + 5).some((l) => SENT.test(l)))) cut = i;
    else if (/^(on|le)\b/i.test(bare[i])) {
      // Long names and dates push "wrote:" to the next line or two.
      const n = [0, 1, 2].find((k) => WROTE.test(bare.slice(i, i + k + 1).join(" ")));
      const rest = n === undefined ? [] : bare.slice(i + n + 1).filter(Boolean);
      const quoted = rest.filter((l) => l.startsWith(">"));
      // Quoted lines with other lines in between: they answered point by point, so all of it stays.
      if (n !== undefined && (!quoted.length || quoted.length === rest.length)) cut = i;
    }
  }
  if (cut === lines.length) {
    // A last block of quoted lines without a heading.
    let k = lines.length;
    while (k > 0 && (!bare[k - 1] || bare[k - 1].startsWith(">"))) k--;
    cut = k;
  }
  while (cut > 0 && /^_{5,}$/.test(bare[cut - 1] || "_____")) cut--;
  const tidy = (l: string[]) => l.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_REPLY);
  return tidy(lines.slice(0, cut)) || tidy(lines);
}

/** An out of office note, a bounce or another machine: worth showing, but nobody answered. */
export function isAutomatic(headers: Record<string, unknown>, from: string, subject: string): boolean {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim().toLowerCase()]));
  if (h["auto-submitted"] && !h["auto-submitted"].startsWith("no")) return true;
  if (h["x-autoreply"] || h["x-autorespond"] || /^(auto_reply|bulk|junk)$/.test(h.precedence ?? "")) return true;
  if (/^(mailer-daemon|postmaster|no-?reply|do-?not-?reply)@/i.test(from)) return true;
  return /^\s*(automatic reply|auto-?reply|auto:|out of (the )?office|réponse automatique|absence du bureau)/i.test(subject.slice(0, 200));
}

const STOP = /^(please )?(stop|unsubscribe|unsubscribe me|remove me|take me off|stop emailing me|stop emailing|stop these emails|no more emails|do not email me|don'?t email me|désabonner|désabonnez-moi|arrêtez)( (from |off )?(your|this|the) (email |mailing )?list)?( please)?$/i;
/** "Unsubscribe", "Remove me please" and the like, on their own. Anything longer is for a person to read. */
export function asksToStop(words: string): boolean {
  const lines = words.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length || lines.length > 8) return false;
  return STOP.test(lines[0].slice(0, 80).replace(/’/g, "'").replace(/[.!,]+/g, " ").replace(/\s+/g, " ").trim());
}

/** "Re: Your website" and "RE: re: your website" are the same conversation. */
export const sameSubject = (a: string, b: string) => {
  const bare = (s: string) => {
    let t = s.trim().toLowerCase().slice(0, 300);
    for (let p = /^(re|fw|fwd|tr|ré)\s?:\s*/.exec(t); p; p = /^(re|fw|fwd|tr|ré)\s?:\s*/.exec(t)) t = t.slice(p[0].length);
    return t;
  };
  return !!bare(a) && bare(a) === bare(b);
};

/** The subject of an answer. Braces would be read as something to fill in. */
export const answerSubject = (s: string | null) => {
  const t = (s ?? "").replace(/[{}]/g, "").trim();
  return (/^re\s?:/i.test(t) ? t : `Re: ${t || "your email"}`).slice(0, 200);
};
