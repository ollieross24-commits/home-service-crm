export const CARD_KINDS = ["customer", "job", "lead", "estimate", "invoice"] as const;
export type CardKind = (typeof CARD_KINDS)[number];
export type ChatCard = { kind: CardKind; id: string; title: string; subtitle: string | null };

export const CARD_LABEL: Record<CardKind, string> = { customer: "Customer", job: "Job", lead: "Lead", estimate: "Estimate", invoice: "Invoice" };

export function cardHref(c: Pick<ChatCard, "kind" | "id">) {
  return `/${c.kind}s/${c.id}`;
}
