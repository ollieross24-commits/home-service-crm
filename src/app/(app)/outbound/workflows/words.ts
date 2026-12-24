import { OUTCOME_INFO, type Outcome } from "@/lib/outbound";
import { SOURCES, TRIGGER_INFO, type Trigger } from "@/lib/outbound-workflows";

type Named = { id: string; name: string };
export type Names = { stages: Named[]; links: Named[]; books: Named[]; forms: Named[]; courses: Named[]; apps: Named[] };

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
    case "app":
      return of(n.apps);
    case "stage":
      return of(n.stages);
    default:
      return [];
  }
}

/** "A tag is added: hot lead". Says so when what it points at is gone, because then it never starts. */
export function triggerText(t: Trigger, n: Names): string {
  const label = TRIGGER_INFO[t.type].label;
  if (!t.value) return label;
  return `${label}: ${TRIGGER_INFO[t.type].option === "tag" ? t.value : triggerOptions(t.type, n).find((o) => o.value === t.value)?.label ?? "something that was deleted"}`;
}
