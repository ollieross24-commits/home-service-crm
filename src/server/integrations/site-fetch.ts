import "server-only";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import { siteAddress, type SitePage } from "@/lib/site-check";

/**
 * Opens one public web page for somebody who typed its address. That address can be anything, so this never talks to
 * the inside of a network: names only, normal ports only, and the address a name leads to is checked at the moment
 * of connecting, again for every redirect. Nothing of ours goes along with the request.
 */

const inside = new net.BlockList();
for (const [a, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) inside.addSubnet(a, bits, "ipv4");
for (const [a, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) inside.addSubnet(a, bits, "ipv6");
const outside6 = new net.BlockList();
outside6.addSubnet("2000::", 3, "ipv6");

/** Only addresses that belong to the open internet. */
export function isPublicIp(ip: string): boolean {
  if (net.isIPv4(ip)) return !inside.check(ip, "ipv4");
  return net.isIPv6(ip) && outside6.check(ip, "ipv6") && !inside.check(ip, "ipv6");
}

export type SiteAnswer = { ok: true; page: SitePage } | { ok: false; why: string };
export type Deps = { resolve: (host: string) => Promise<{ address: string; family: number }[]>; allowed: (ip: string) => boolean; port?: number };
export const REAL: Deps = { resolve: (host) => dns.promises.lookup(host, { all: true, verbatim: true }), allowed: isPublicIp };

const MAX_BYTES = 2_000_000;
const TIME = 12_000;

export class Refused extends Error {}
type Got = { status: number; location: string | null; type: string; robots: string | null; ms: number; body: string };

/** One request, without following redirects. Whoever calls checks where a redirect leads before asking again. */
export function get(url: string, deps: Deps, signal: AbortSignal, ask: { agent?: string; accept?: string; most?: number } = {}): Promise<Got> {
  const most = ask.most ?? MAX_BYTES;
  const u = new URL(url);
  const lib = u.protocol === "https:" ? https : http;
  const started = Date.now();
  return new Promise((done, fail) => {
    const req = lib.request(
      u,
      {
        agent: false,
        signal,
        port: deps.port,
        headers: { "user-agent": `Mozilla/5.0 (compatible; ${ask.agent ?? "SquallSiteCheck"}/1.0)`, accept: ask.accept ?? "text/html,application/xhtml+xml", "accept-language": "en-CA,en;q=0.9", "accept-encoding": "gzip, deflate, br" },
        lookup: (host, opts, cb) => {
          deps.resolve(host).then(
            (all) => {
              if (!all.length || all.some((a) => !deps.allowed(a.address))) return cb(new Refused("inside"), "", 4);
              if (opts.all) cb(null, all);
              else cb(null, all[0].address, all[0].family);
            },
            (e) => cb(e, "", 4),
          );
        },
      },
      (res) => {
        const head = { status: res.statusCode ?? 0, location: res.headers.location ?? null, type: String(res.headers["content-type"] ?? ""), robots: [res.headers["x-robots-tag"]].flat().filter(Boolean).join(" ") || null, ms: Date.now() - started };
        if (head.location && head.status >= 300 && head.status < 400) {
          res.destroy();
          return done({ ...head, body: "" });
        }
        const how = String(res.headers["content-encoding"] ?? "").toLowerCase();
        const open = how === "gzip" || how === "x-gzip" ? zlib.createGunzip() : how === "deflate" ? zlib.createInflate() : how === "br" ? zlib.createBrotliDecompress() : null;
        const parts: Buffer[] = [];
        let size = 0;
        const finish = () => {
          const raw = Buffer.concat(parts).subarray(0, most);
          const named = /charset=["']?([\w-]+)/i.exec(head.type)?.[1] ?? /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(raw.subarray(0, 2048).toString("latin1"))?.[1] ?? "utf-8";
          let text: string;
          try {
            text = new TextDecoder(named).decode(raw);
          } catch {
            text = raw.toString("utf8");
          }
          done({ ...head, body: text });
        };
        // The size is counted after unpacking, so a tiny file that unpacks to something huge stops here too.
        const from = open ? res.pipe(open) : res;
        from.on("data", (d: Buffer) => {
          parts.push(d);
          size += d.length;
          if (size >= most) {
            // Finished first: closing the connection counts as cut off.
            finish();
            res.destroy();
            open?.destroy();
          }
        });
        from.on("end", finish);
        // Browsers show what they could unpack, also when the end is missing.
        open?.on("error", (e) => (parts.length ? finish() : fail(e)));
        res.on("error", fail);
        res.on("aborted", () => fail(new Error("cut off")));
      },
    );
    req.on("error", fail);
    req.end();
  });
}

const CERT = /CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO|ALTNAME|EPROTO/;
export function reason(e: unknown): string {
  const err = e as { code?: string; name?: string; cause?: { code?: string } };
  const code = String(err?.code ?? err?.cause?.code ?? "");
  if (e instanceof Refused) return "That address doesn't lead to a public website.";
  if (err?.name === "AbortError" || err?.name === "TimeoutError" || code === "ETIMEDOUT" || code === "ABORT_ERR") return "The site took more than 12 seconds to answer.";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ENODATA") return "No website was found at that address.";
  if (CERT.test(code)) return "Its security certificate is broken, so browsers warn people away.";
  return "The site didn't answer.";
}

export async function openSite(raw: string, deps: Deps = REAL): Promise<SiteAnswer> {
  const typed = siteAddress(raw);
  if (!typed) return { ok: false, why: "That isn't a website address." };
  const signal = AbortSignal.timeout(TIME);
  const follow = async (start: string): Promise<SiteAnswer> => {
    let url = start;
    for (let hop = 0; hop < 6; hop++) {
      const r = await get(url, deps, signal);
      if (r.location && r.status >= 300 && r.status < 400) {
        const next = URL.canParse(r.location, url) ? siteAddress(new URL(r.location, url).toString()) : null;
        if (!next) return { ok: false, why: "It sends visitors on to an address that can't be opened." };
        url = next;
        continue;
      }
      if (r.status === 401 || r.status === 403 || r.status === 429 || r.status === 503) return { ok: false, why: "The site turns automatic visits away, so it has to be checked by hand." };
      if (r.status >= 400) return { ok: false, why: `The site answered with an error (${r.status}).` };
      if (r.type && !/html|xml/i.test(r.type)) return { ok: false, why: "That address leads to a file, not a web page." };
      return { ok: true, page: { html: r.body, url, ms: r.ms, header: r.robots } };
    }
    return { ok: false, why: "The site keeps sending visitors around in a circle." };
  };
  try {
    return await follow(typed);
  } catch (e) {
    // Some older sites only answer without the lock. That's worth knowing, not a dead end.
    if (!/^https?:\/\//i.test(raw.trim()) && !(e instanceof Refused) && !signal.aborted) {
      try {
        const plain = await follow(typed.replace(/^https:/, "http:"));
        if (plain.ok) return plain;
      } catch {}
    }
    return { ok: false, why: reason(e) };
  }
}

let override: ((raw: string) => Promise<SiteAnswer>) | null = null;
export const setSiteOpenerForTests = (f: typeof override) => {
  override = f;
};
export const openWebsite = (raw: string) => (override ? override(raw) : openSite(raw));
