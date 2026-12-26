import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { aiNotes, organizations } from "@/server/db/schema";
import { businessKind, industryLabel } from "@/lib/industries";
import { isInside, questionsFor } from "@/lib/ai-training";
import { formatMoney } from "@/lib/money";
import { query } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { listServices } from "../pricebook";

const DAYS = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]] as const;
const UNIT: Record<string, string> = { flat: "", each: " each", hour: " an hour", sqft: " a square foot", linear_ft: " a linear foot", window: " a window", story: " a storey" };
const MOST = 11_000;

export type Brief = { name: string; text: string; /** Everything the owner said, word for word. */ said: string };

/**
 * What the AI knows about a business before it's asked anything: the company details, the price book, and what the
 * owner taught it. `inside` adds what's only for the business itself, such as plans for next year. That never goes
 * along with something written to a customer.
 */
export async function businessBrief(actor: Actor, opts: { inside?: boolean } = {}): Promise<Brief> {
  // Somebody on the team can have the AI too. The owner's plans are for whoever may open the training page.
  const inside = !!opts.inside && can(actor, "settings.manage");
  const { org, notes } = await query(actor, null, async (tx) => {
    const [org] = await tx
      .select({ name: organizations.name, phone: organizations.phone, email: organizations.email, website: organizations.website, city: organizations.city, province: organizations.province, hours: organizations.businessHours, industries: organizations.industries })
      .from(organizations)
      .where(eq(organizations.id, actor.organizationId));
    const notes = await tx.select().from(aiNotes).where(and(eq(aiNotes.organizationId, actor.organizationId))).orderBy(desc(aiNotes.kind), asc(aiNotes.createdAt));
    return { org, notes };
  });
  const kind = businessKind(org.industries);
  const services = kind === "exterior_cleaning" && can(actor, "jobs.view_prices") ? (await listServices(actor)).filter((s) => s.defaultPriceCents > 0).slice(0, 40) : [];
  const open = DAYS.flatMap(([k, d]) => (org.hours?.[k] ? [`${d} ${org.hours[k].open} to ${org.hours[k].close}`] : []));
  const words = new Map(questionsFor(kind).map((q) => [q.key, q.question]));
  const mine = notes.filter((n) => inside || !isInside(n.key));
  const part = (title: string, lines: string[]) => (lines.length ? `${title}\n${lines.map((l) => `- ${l.replace(/\s*\n\s*/g, " / ")}`).join("\n")}` : null);
  const text = [
    part(`About ${org.name}`, [
      // How an agency sells isn't what it sells, and a draft would repeat it to a customer.
      ...(kind !== "agency" ? [`What it does: ${(org.industries.length ? org.industries : ["exterior_cleaning"]).map(industryLabel).join(", ")}`] : inside ? ["Sells to other businesses by calling them"] : []),
      ...(org.city ? [`Based in ${org.city}, ${org.province}`] : []),
      ...(org.phone ? [`Phone: ${org.phone}`] : []),
      ...(org.email ? [`Email: ${org.email}`] : []),
      ...(kind === "exterior_cleaning" && open.length ? [`Working hours: ${open.join(", ")}`] : []),
    ]),
    // The rules come first of what was taught, so nothing cuts them off.
    part("Rules from the owner. Keep to every one of them", mine.filter((n) => n.kind === "rule").map((n) => n.body)),
    part("What the owner said", mine.filter((n) => n.kind === "answer").map((n) => `${(n.key && words.get(n.key)) || n.question || "Good to know"} ${n.body}`)),
    part("From its website", mine.filter((n) => n.kind === "website").map((n) => n.body)),
    part("Price book, before tax", services.map((s) => `${s.name}: ${formatMoney(s.defaultPriceCents, actor.currency)}${UNIT[s.unit] ?? ""}`)),
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, MOST);
  return { name: org.name, text, said: mine.filter((n) => n.kind !== "website").map((n) => n.body).join("\n") };
}
