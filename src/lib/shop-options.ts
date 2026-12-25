/**
 * Products that come in sizes, colors or packages. An option is one thing to pick ("Size"), and a choice is one full
 * combination ("Large, Black") with its own price and stock. The editor, the shop and the server all go by this file.
 */
export const MAX_OPTIONS = 3;
export const MAX_VALUES = 20;
export const MAX_CHOICES = 60;
export const MAX_WORD = 40;

export type Option = { name: string; values: string[] };
export type Choice = { id: string; /** One value per option, in the order of the options. */ values: string[]; priceCents: number; /** Null: as many as people want. */ stock: number | null; /** Off: not for sale, but its price is kept. */ on: boolean };

/** Every combination, the last option changing fastest. */
export const combos = (options: { values: string[] }[]): number[][] => (options.length ? options.reduce<number[][]>((all, o) => all.flatMap((c) => o.values.map((_, i) => [...c, i])), [[]]) : []);

/** What tells two lines of an order apart. */
export const itemKey = (i: { id: string; choice?: string }) => (i.choice ? `${i.id}:${i.choice}` : i.id);

/** The name on the order, the receipt and the invoice, which takes 200 characters. Half an emoji at the end can't be stored. */
export const choiceName = (product: string, values: string[]) => `${product} (${values.join(", ")})`.slice(0, 200).replace(/[\uD800-\uDBFF]$/, "");

const plain = (v: string) => v.trim().toLowerCase();
/** What's wrong with the options, in plain words, or null. */
export function optionsProblem(options: Option[], choices: { id: string; values: string[]; on: boolean }[]): string | null {
  if (!options.length) return choices.length ? "Add an option first" : null;
  if (options.some((o) => !o.name.trim())) return "Name each option, like Size";
  if (new Set(options.map((o) => plain(o.name))).size !== options.length) return "Two options have the same name";
  for (const o of options) {
    if (!o.values.length || o.values.some((v) => !v.trim())) return `Fill in what people can pick for ${o.name.trim()}`;
    if (new Set(o.values.map(plain)).size !== o.values.length) return `${o.name.trim()} has the same choice twice`;
  }
  const all = combos(options);
  if (all.length > MAX_CHOICES) return `That makes ${all.length} combinations. ${MAX_CHOICES} is the most`;
  const have = new Set(choices.map((c) => JSON.stringify(c.values.map((v) => v.trim()))));
  if (choices.length !== all.length || new Set(choices.map((c) => c.id)).size !== all.length || !all.every((at) => have.has(JSON.stringify(at.map((v, i) => options[i].values[v].trim()))))) return "The choices don't match the options. Reload the page and try again";
  return choices.some((c) => c.on) ? null : "Sell at least one of the choices";
}

// ---- What buyers see ----

export type ShownChoice = { id: string; values: string[]; priceCents: number; left: number | null };
type Kinds = { priceCents: number; left: number | null; options: Option[]; choices: ShownChoice[] };

/** Only what can be picked: values that no choice on sale has are left out. */
export function shownOptions(options: Option[], choices: ShownChoice[]): Option[] {
  return options.map((o, i) => ({ name: o.name, values: o.values.filter((v) => choices.some((c) => c.values[i] === v)) }));
}
/** How many are left in all. Null when one of them has no limit. */
export const leftInAll = (choices: { left: number | null }[]) => (choices.some((c) => c.left === null) ? null : choices.reduce((n, c) => n + c.left!, 0));
/** The one that's picked before anybody picks: the first that isn't sold out. */
export const firstChoice = (p: Pick<Kinds, "choices">) => p.choices.find((c) => c.left !== 0) ?? p.choices[0] ?? null;
/** Not every choice costs the same, so a price on its own needs "From" in front. */
export const pricesDiffer = (p: Pick<Kinds, "choices">) => p.choices.some((c) => c.priceCents !== p.choices[0].priceCents);

/** The price and what's left of what somebody picked. Null when it isn't for sale any more, or nothing was picked where something has to be. */
export function picked<P extends Kinds>(p: P, choice: string | undefined): { priceCents: number; left: number | null; values: string[] } | null {
  if (!p.choices.length) return choice ? null : { priceCents: p.priceCents, left: p.left, values: [] };
  return p.choices.find((c) => c.id === choice) ?? null;
}

/** They press another value. The rest stays as it was when that exists, and otherwise as close to it as there is. */
export function switchTo(choices: ShownChoice[], from: ShownChoice, option: number, value: string): ShownChoice {
  const kept = (c: ShownChoice) => c.values.reduce((n, v, i) => n + (i !== option && v === from.values[i] ? 1 : 0), 0);
  const fits = choices.filter((c) => c.values[option] === value);
  return fits.reduce((best, c) => (kept(c) > kept(best) ? c : best), fits[0] ?? from);
}

// ---- The editor ----

/** A choice while it's being typed. It points at values by their place, so a new name for "Large" keeps its price. */
export type DraftChoice = { id: string; at: number[]; price: string; stock: string; /** What the stock was when the page opened. */ was: string; on: boolean };
export type DraftKinds = { options: Option[]; choices: DraftChoice[] };

export const newChoiceId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
const sameAt = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** One row for every combination. New ones start with the price and stock of the closest row there is. */
export function fillChoices(options: Option[], have: DraftChoice[], fallback: { price: string; stock: string }): DraftChoice[] {
  return combos(options).slice(0, MAX_CHOICES).map((at) => {
    const same = have.find((c) => sameAt(c.at, at));
    if (same) return same;
    const near = (c: DraftChoice) => c.at.reduce((n, v, i) => n + (v === at[i] ? 1 : 0), 0);
    const like = have.length ? have.reduce((best, c) => (near(c) > near(best) ? c : best), have[0]) : null;
    return { id: newChoiceId(), at, price: like?.price ?? fallback.price, stock: like?.stock ?? fallback.stock, was: "", on: true };
  });
}
export const addOption = (d: DraftKinds, option: Option, fallback: { price: string; stock: string }): DraftKinds => {
  const options = [...d.options, option];
  // What was there goes on as the first of the new values.
  return { options, choices: fillChoices(options, d.choices.map((c) => ({ ...c, at: [...c.at, 0] })), fallback) };
};
export const dropOption = (d: DraftKinds, i: number): DraftKinds => ({
  options: d.options.filter((_, x) => x !== i),
  choices: d.options.length === 1 ? [] : d.choices.filter((c) => c.at[i] === 0).map((c) => ({ ...c, at: c.at.filter((_, x) => x !== i) })),
});
export const addValue = (d: DraftKinds, i: number, value: string, fallback: { price: string; stock: string }): DraftKinds => {
  const options = d.options.map((o, x) => (x === i ? { ...o, values: [...o.values, value] } : o));
  return { options, choices: fillChoices(options, d.choices, fallback) };
};
export const dropValue = (d: DraftKinds, i: number, v: number): DraftKinds => ({
  options: d.options.map((o, x) => (x === i ? { ...o, values: o.values.filter((_, y) => y !== v) } : o)),
  choices: d.choices.filter((c) => c.at[i] !== v).map((c) => ({ ...c, at: c.at.map((y, x) => (x === i && y > v ? y - 1 : y)) })),
});
/** The other way around, for a product that's opened again. */
export const draftOf = (options: Option[], choices: Choice[]): DraftKinds => ({
  options,
  choices: choices.map((c) => ({ id: c.id, at: c.values.map((v, i) => options[i].values.indexOf(v)), price: (c.priceCents / 100).toFixed(2), stock: c.stock === null ? "" : String(c.stock), was: c.stock === null ? "" : String(c.stock), on: c.on })),
});
