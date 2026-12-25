import { adsFile } from "@/server/domain/outbound/ads";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import { toCsv } from "@/lib/csv";

/** The file Google Ads picks up, behind the user name and password its Data Manager asks for. */
export async function GET(req: Request) {
  const [how, code] = (req.headers.get("authorization") ?? "").split(" ");
  const said = how?.toLowerCase() === "basic" && code ? Buffer.from(code, "base64").toString("utf8").slice(0, 300) : "";
  const at = said.indexOf(":");
  const locked = () => new Response("This file needs the user name and password from Squall.", { status: 401, headers: { "www-authenticate": 'Basic realm="Ad results", charset="UTF-8"', "cache-control": "no-store" } });
  if (at < 0) return locked();
  // By address only. A limit per business would let anybody who guesses badly on purpose lock Google out.
  if (!(await rateLimit(`ads-file:${(await clientIp()) ?? "none"}`, 60, 3600))) return new Response("Too many requests", { status: 429 });
  const rows = await adsFile(said.slice(0, at), said.slice(at + 1));
  if (!rows) return locked();
  // Without the mark that helps Excel: Google wants the first header to start with a letter.
  return new Response(toCsv(rows).replace(/^\uFEFF/, ""), { headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "no-store", "content-disposition": 'attachment; filename="google.csv"', "x-robots-tag": "noindex" } });
}
