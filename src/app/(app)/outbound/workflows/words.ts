import { OUTCOME_INFO, type Outcome } from "@/lib/outbound";
import { CLOSE_DATE, OWN_DETAILS, SOURCES, STOPPED, TRIGGER_INFO, type Trigger } from "@/lib/outbound-workflows";

type Named = { id: string; name: string };
export type Names = { stages: Named[]; links: Named[]; books: Named[]; forms: Named[]; courses: Named[]; products: Named[]; apps: Named[]; /** City, niche and your own fields, by key. */ details: Named[]; /** Your own date fields, by key. */ dates: Named[] };

export const dateFields = (fields: { key: string; label: string; type: string }[]): Named[] => fields.filter((f) => f.type === "date").map((f) => ({ id: f.key, name: f.label }));

export const detailFields = (fields: { key: string; label: string }[]): Named[] => [...OWN_DETAILS, ...fields].map((f) => ({ id: f.key, name: f.label }));

/** The choices that narrow a trigger down. */
export function triggerOptions(t: Trigger["type"], n: Names, tags: string[] = []): { value: string; label: string }[] {
  const of = (rows: Named[]) => rows.map((r) => ({ value: r.id, label: r.name }));
  switch (TRIGGER_INFO[t].option) {
    case "source":
      return [...SOURCES];
    case "form":
      return of(n.forms);
    case "tag":
      return tags.map((x) => ({ value: x, label: x }));
    case "outcome":
      return Object.entries(OUTCOME_INFO).map(([value, i]) => ({ value: value as Outcome, label: i.label }));
    case "link":
      return of(n.links);
    case "booking":
      return of(n.books);
    case "course":
      return of(n.courses);
    case "product":
      return of(n.products);
    case "app":
      return of(n.apps);
    case "stage":
      return of(n.stages);
    case "detail":
      return of(n.details);
    case "channel":
      return [...STOPPED];
    case "date":
      return [...of(n.dates), { value: CLOSE_DATE, label: "Their deal's close date" }];
    default:
      return [];
  }
}

/** "A tag is added: hot lead". Says so when what it points at is gone, because then it never starts. */
export function triggerText(t: Trigger, n: Names): string {
  const label = TRIGGER_INFO[t.type].label;
  const what = !t.value ? null : TRIGGER_INFO[t.type].option === "tag" ? t.value : triggerOptions(t.type, n).find((o) => o.value === t.value)?.label ?? "something that was deleted";
  if (t.type === "score") return t.value ? `Their score reaches ${t.value}` : label;
  const days = Math.abs(t.days ?? 0);
  const count = `${days} day${days === 1 ? "" : "s"}`;
  if (t.type === "quiet") return `A deal sits still for ${count}${what ? `: ${what}` : ""}`;
  if (t.type === "date" && what) return `${!days ? "On this date" : `${count} ${t.days! < 0 ? "before" : "after"}`}: ${what}${t.yearly ? ", every year" : ""}`;
  return what ? `${label}: ${what}` : label;
}
