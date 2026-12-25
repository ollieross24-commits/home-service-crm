import { describe, expect, it } from "vitest";
import { MAX_CHOICES, addOption, addValue, choiceName, combos, draftOf, dropOption, dropValue, fillChoices, firstChoice, itemKey, leftInAll, optionsProblem, picked, pricesDiffer, shownOptions, switchTo, type DraftKinds, type ShownChoice } from "@/lib/shop-options";
import { productProblem, readCart } from "@/lib/shop";

const start = { price: "20", stock: "" };
const names = (d: DraftKinds) => d.choices.map((c) => c.at.map((v, i) => d.options[i].values[v]).join("/"));
const shirt = () => {
  let d = addOption({ options: [], choices: [] }, { name: "Size", values: ["S", "M"] }, start);
  d = { ...d, choices: d.choices.map((c, i) => ({ ...c, price: String(20 + i) })) };
  return addOption(d, { name: "Color", values: ["Black", "Red"] }, start);
};

describe("options in the editor", () => {
  it("makes a row for every combination, and copies the price of the closest one", () => {
    const d = shirt();
    expect(names(d)).toEqual(["S/Black", "S/Red", "M/Black", "M/Red"]);
    expect(d.choices.map((c) => c.price)).toEqual(["20", "20", "21", "21"]);
    const more = addValue(d, 1, "Blue", start);
    expect(names(more)).toEqual(["S/Black", "S/Red", "S/Blue", "M/Black", "M/Red", "M/Blue"]);
    expect(more.choices.map((c) => c.price)).toEqual(["20", "20", "20", "21", "21", "21"]);
    // The ones that were there stay the same ones, so orders and stock still point at them.
    expect(more.choices[0].id).toBe(d.choices[0].id);
    expect(more.choices[4].id).toBe(d.choices[3].id);
    expect(new Set(more.choices.map((c) => c.id)).size).toBe(6);
  });
  it("takes values and options away without mixing up the rest", () => {
    const d = shirt();
    const noSmall = dropValue(d, 0, 0);
    expect(names(noSmall)).toEqual(["M/Black", "M/Red"]);
    expect(noSmall.choices.map((c) => c.price)).toEqual(["21", "21"]);
    const noColor = dropOption(d, 1);
    expect(names(noColor)).toEqual(["S", "M"]);
    expect(noColor.choices.map((c) => c.id)).toEqual([d.choices[0].id, d.choices[2].id]);
    expect(dropOption(noColor, 0)).toEqual({ options: [], choices: [] });
  });
  it("opens a saved product the way it was", () => {
    const d = draftOf([{ name: "Size", values: ["S", "M"] }], [{ id: "aaaaaa", values: ["M"], priceCents: 2150, stock: 3, on: true }, { id: "bbbbbb", values: ["S"], priceCents: 2000, stock: null, on: false }]);
    expect(d.choices[0]).toEqual({ id: "aaaaaa", at: [1], price: "21.50", stock: "3", was: "3", on: true });
    expect(d.choices[1]).toMatchObject({ at: [0], stock: "", was: "", on: false });
  });
  it("never makes more than the most", () => {
    const many = { name: "A", values: Array.from({ length: 20 }, (_, i) => String(i)) };
    expect(fillChoices([many, { ...many, name: "B" }], [], start)).toHaveLength(MAX_CHOICES);
    expect(combos([])).toEqual([]);
  });
});

describe("what's wrong with them", () => {
  const O = [{ name: "Size", values: ["S", "M"] }];
  const C = [{ id: "a", values: ["S"], on: true }, { id: "b", values: ["M"], on: true }];
  it("says it in plain words", () => {
    expect(optionsProblem(O, C)).toBeNull();
    expect(optionsProblem([], [])).toBeNull();
    expect(optionsProblem([], C)).toMatch(/Add an option/);
    expect(optionsProblem([{ name: " ", values: ["S"] }], C)).toMatch(/Name each option/);
    expect(optionsProblem([{ name: "Size", values: ["S", ""] }], C)).toBe("Fill in what people can pick for Size");
    expect(optionsProblem([{ name: "Size", values: ["S", "s "] }], C)).toMatch(/same choice twice/);
    expect(optionsProblem([...O, { name: "size", values: ["x"] }], C)).toMatch(/same name/);
    expect(optionsProblem(O, C.slice(1))).toMatch(/don't match/);
    expect(optionsProblem(O, [C[0], C[0]])).toMatch(/don't match/);
    expect(optionsProblem(O, [C[0], { ...C[1], values: ["XL"] }])).toMatch(/don't match/);
    expect(optionsProblem(O, C.map((c) => ({ ...c, on: false })))).toBe("Sell at least one of the choices");
    const many = Array.from({ length: 20 }, (_, i) => String(i));
    expect(optionsProblem([{ name: "A", values: many }, { name: "B", values: many }], [])).toMatch(/400 combinations. 60 is the most/);
    expect(productProblem({ name: "Shirt", priceCents: 2000, summary: "x", body: "", options: O, choices: C.slice(1) })).toMatch(/don't match/);
  });
});

describe("what buyers pick", () => {
  const c = (id: string, values: string[], priceCents = 2000, left: number | null = null): ShownChoice => ({ id, values, priceCents, left });
  const all = [c("a", ["S", "Black"], 2000, 0), c("b", ["S", "Red"], 2000, 2), c("d", ["M", "Black"], 2500, 3)];
  it("shows only values that are for sale, and starts at one that isn't sold out", () => {
    expect(shownOptions([{ name: "Size", values: ["S", "M", "L"] }, { name: "Color", values: ["Black", "Red", "Blue"] }], all)).toEqual([{ name: "Size", values: ["S", "M"] }, { name: "Color", values: ["Black", "Red"] }]);
    expect(firstChoice({ choices: all })!.id).toBe("b");
    expect(firstChoice({ choices: [all[0]] })!.id).toBe("a");
    expect(firstChoice({ choices: [] })).toBeNull();
    expect(leftInAll(all)).toBe(5);
    expect(leftInAll([...all, c("e", ["M", "Red"])])).toBeNull();
    expect(pricesDiffer({ choices: all })).toBe(true);
    expect(pricesDiffer({ choices: [] })).toBe(false);
  });
  it("goes to the closest combination that exists", () => {
    expect(switchTo(all, all[0], 0, "M").id).toBe("d");
    // Medium doesn't come in red, so pressing red goes back to small.
    expect(switchTo(all, all[2], 1, "Red").id).toBe("b");
    expect(switchTo(all, all[2], 1, "Black").id).toBe("d");
    expect(switchTo(all, all[2], 0, "XL").id).toBe("d");
  });
  it("needs one picked where there's something to pick, and none where there isn't", () => {
    const p = { priceCents: 2000, left: 5, options: [{ name: "Size", values: ["S"] }], choices: all };
    expect(picked(p, "d")).toMatchObject({ priceCents: 2500, left: 3 });
    expect(picked(p, undefined)).toBeNull();
    expect(picked(p, "gone")).toBeNull();
    expect(picked({ ...p, options: [], choices: [] }, undefined)).toEqual({ priceCents: 2000, left: 5, values: [] });
    expect(picked({ ...p, options: [], choices: [] }, "d")).toBeNull();
  });
  it("keeps sizes apart in the cart, and never makes a name too long for an invoice", () => {
    expect(readCart('[{"id":"a","choice":"xyz123","quantity":2},{"id":"a","quantity":1},{"id":"b","choice":7,"quantity":1}]')).toEqual([{ id: "a", choice: "xyz123", quantity: 2 }, { id: "a", quantity: 1 }, { id: "b", quantity: 1 }]);
    expect(itemKey({ id: "a", choice: "x" })).toBe("a:x");
    expect(itemKey({ id: "a" })).toBe("a");
    expect(choiceName("Shirt", ["M", "Black"])).toBe("Shirt (M, Black)");
    expect(choiceName("x".repeat(120), ["y".repeat(40), "y".repeat(40), "y".repeat(40)])).toHaveLength(200);
    expect(choiceName("x".repeat(197), ["🙂🙂"])).toBe(`${"x".repeat(197)} (`);
  });
});
