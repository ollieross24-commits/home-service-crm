/** What the Outbound home is made of. Each person can leave cards out and put them in their own order. */
export const HOME_CARDS = {
  numbers: { label: "Calls and meetings booked", column: "top" },
  meetings: { label: "Your next meetings", column: "main" },
  waiting: { label: "Waiting for an answer", column: "main" },
  todos: { label: "Your to-dos", column: "main" },
  callbacks: { label: "Callbacks", column: "main" },
  dials: { label: "Dials, last 7 days", column: "main" },
  pipeline: { label: "Pipeline", column: "side" },
  team: { label: "The team this week", column: "side" },
} as const;
export type HomeCard = keyof typeof HOME_CARDS;
export type HomeColumn = (typeof HOME_CARDS)[HomeCard]["column"];
export const CARD_KEYS = Object.keys(HOME_CARDS) as HomeCard[];
export const MAX_COUNTED = 8;

/** `lists` are smart lists whose size shows as a number at the top. */
export type HomeLayout = { order: HomeCard[]; hidden: HomeCard[]; lists: string[] };
export const FIRST_LAYOUT: HomeLayout = { order: CARD_KEYS, hidden: [], lists: [] };

/** A saved layout as it can be used today: a card that's new since it was saved goes in where it usually is, one that's gone is left out. */
export function readLayout(saved: Partial<Record<keyof HomeLayout, readonly string[]>> | null | undefined): HomeLayout {
  const known = (l: readonly string[] | undefined) => [...new Set(l ?? [])].filter((k): k is HomeCard => Object.hasOwn(HOME_CARDS, k));
  const order = known(saved?.order);
  CARD_KEYS.forEach((k, i) => {
    if (order.includes(k)) return;
    const before = CARD_KEYS.slice(0, i).findLast((b) => order.includes(b));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, k);
  });
  return { order, hidden: known(saved?.hidden), lists: [...new Set(saved?.lists ?? [])].slice(0, MAX_COUNTED) };
}

export const inColumn = (l: HomeLayout, column: HomeColumn) => l.order.filter((k) => HOME_CARDS[k].column === column);
export const shownIn = (l: HomeLayout, column: HomeColumn) => inColumn(l, column).filter((k) => !l.hidden.includes(k));

/** Moves a card one place up or down among the cards of its own column. */
export function moveCard(l: HomeLayout, card: HomeCard, by: -1 | 1): HomeLayout {
  const column = inColumn(l, HOME_CARDS[card].column);
  const other = column[column.indexOf(card) + by];
  if (!other) return l;
  return { ...l, order: l.order.map((k) => (k === card ? other : k === other ? card : k)) };
}
