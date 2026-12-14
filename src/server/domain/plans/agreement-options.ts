/**
 * Switches an owner can flip on a service plan before the customer signs: whether they're insured, which parts of the
 * clean are included, whether touch-ups or a cancellation fee apply. Each switch fills a few merge fields of the agreement
 * (see `optionFields`), so it also works on templates the owner has edited, as long as they keep those fields.
 * Pure on purpose: the plan page imports the labels, the server fills the text.
 * Text here goes into the PDF, which only holds Latin-1: no em dashes, curly quotes or symbols.
 */
export type AgreementOption = {
  key: string;
  label: string;
  hint: string;
  group: "scope" | "terms";
  /** Default when the plan has no saved choice. Touch-ups are only a default for quarterly plans, set in `defaultOption`. */
  on: boolean;
};

export const AGREEMENT_OPTIONS: AgreementOption[] = [
  { key: "frames", label: "Frame cleaning", hint: "Dirt, dust and cobwebs off the frames", group: "scope", on: true },
  { key: "screens", label: "Screen cleaning", hint: "Screens cleaned on every visit", group: "scope", on: true },
  { key: "tracks", label: "Track cleaning", hint: "Debris and grime cleared from the tracks", group: "scope", on: false },
  { key: "sills", label: "Window sills", hint: "Sills wiped down", group: "scope", on: false },
  { key: "interior", label: "Inside windows", hint: "Interior glass as well as exterior", group: "scope", on: false },
  { key: "insured", label: "We are insured", hint: "Says your exterior cleaning is insured", group: "terms", on: true },
  { key: "touchups", label: "Unlimited touch-ups", hint: "Free touch-ups between visits", group: "terms", on: false },
  { key: "fee", label: "In-person cancellation fee", hint: "Fee if they cancel when you arrive", group: "terms", on: true },
  { key: "repayment", label: "Repay the plan discount if they cancel", hint: "Only matters when the plan has a discount", group: "terms", on: true },
];

/** Touch-ups come with the quarterly plan; the other options default as listed. */
export function defaultOption(key: string, kind: string | null): boolean {
  if (key === "touchups") return kind === "quarterly";
  return AGREEMENT_OPTIONS.find((o) => o.key === key)?.on ?? true;
}

/** Every option's value for a plan: its saved choice, else the default. */
export function resolveOptions(kind: string | null, saved: Record<string, boolean> | null | undefined): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const o of AGREEMENT_OPTIONS) out[o.key] = typeof saved?.[o.key] === "boolean" ? saved[o.key] : defaultOption(o.key, kind);
  return out;
}

function list(parts: string[]) {
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** The merge fields every switch controls. Always returns every field, so none is left as a blank. */
export function optionFields(o: Record<string, boolean>, money: { fee: string; withFee: string; hasSavings: boolean }) {
  const scope: string[] = [];
  scope.push(`- Professional exterior window cleaning: detailed cleaning of exterior glass for a clear, bright finish.${o.touchups ? " Includes unlimited touch-ups between visits." : ""}`);
  if (o.interior) scope.push("- Professional interior window cleaning: the inside of your windows cleaned, with your floors and furniture protected.");
  if (o.frames) scope.push("- Professional frame cleaning: removal of dirt, dust and cobwebs from window frames.");
  if (o.sills) scope.push("- Window sill cleaning: the sills of the windows we clean wiped down.");
  if (o.tracks) scope.push("- Professional track cleaning: clearing built-up debris and grime from window tracks.");
  if (o.screens) scope.push("- Professional screen cleaning: careful cleaning of window screens so your clean glass shows through.");
  const left = [!o.interior && "interior windows", !o.frames && "window frames", !o.sills && "window sills", !o.tracks && "window tracks", !o.screens && "window screens"].filter(Boolean) as string[];
  const scopeList = `${scope.join("\n")}${left.length ? `\n**Not included:** ${list(left)}.` : ""}`;
  return {
    scope_list: scopeList,
    scope_access: list(["exterior windows", o.interior && "interior windows", o.screens && "screens", o.tracks && "tracks", o.sills && "sills"].filter(Boolean) as string[]),
    scope_attention: list(["windows", o.frames && "frames", o.tracks && "tracks", o.screens && "screens", o.sills && "sills"].filter(Boolean) as string[]),
    insurance_clause: o.insured ? "The Company's exterior cleaning services are insured." : "The Company does not carry liability insurance for this work.",
    touchups_pricing: o.touchups ? ", plus unlimited touch-ups between visits" : "",
    touchups_payment: o.touchups ? " Touch-ups under the Unlimited Touch-Ups clause carry no additional charge." : "",
    touchups_access: o.touchups ? ", and on each touch-up date," : "",
    touchups_clause: o.touchups
      ? "0. **Unlimited Touch-Ups.** Between scheduled visits, if exterior glass the Company cleaned has spots, streaks or missed areas, Customer may request a touch-up at no extra charge, as many times as needed. Customer will contact the Company at {{company_contact}}, and the Company will schedule the touch-up within 7 business days, weather permitting. Touch-ups cover the exterior glass cleaned on the most recent scheduled visit and restore the finish of that cleaning. They do not cover new damage, stains or etching that normal cleaning cannot remove, construction dust or debris, or windows that were not part of the plan. Touch-ups are for normal, reasonable use. The Company may decline requests that are clearly excessive. Touch-ups do not change the schedule of regular visits."
      : "",
    inperson_clause: o.fee
      ? `0. **Additional In-Person Cancellation Fee.** ${money.hasSavings ? `An additional ${money.fee} fee applies, for a total of ${money.withFee} with the repayment above.` : `A ${money.fee} fee applies.`} This applies only if all of the following happen: (a) the Company contacted Customer at least 24 hours before the visit; (b) Customer did not respond; (c) the Company arrived at the property for the scheduled visit; and (d) Customer cancelled in person at that time. The fee covers the Company's reserved time and trip to the property.`
      : "",
  };
}

/** Numbers the terms 1, 2, 3 in order and closes the gap left by a clause that was switched off. */
export function tidyTerms(body: string): string {
  let n = 0;
  return body
    .replace(/^(\d+\. \*\*[^\n]*)\n[ \t]*\n(?=\d+\. \*\*)/gm, "$1\n")
    .replace(/^\d+\. (?=\*\*)/gm, () => `${++n}. `)
    .replace(/\n{3,}/g, "\n\n");
}

/**
 * Brings a ready-made agreement seeded before these switches existed up to date by swapping the exact old wording for the
 * matching merge fields. Anything the owner rewrote no longer matches and is left alone.
 */
export function upgradeAgreementBody(body: string): string {
  if (body.includes("{{scope_list}}")) return body;
  let b = body;
  b = b.replace(
    /- Professional exterior window cleaning:[^\n]*\n- Professional frame cleaning:[^\n]*\n- Professional track cleaning:[^\n]*\n- Professional screen cleaning:[^\n]*/,
    "{{scope_list}}",
  );
  b = b.replace(/^\d+\. \*\*Unlimited Touch-Ups\.\*\*[^\n]*$/m, "{{touchups_clause}}");
  b = b.replace(/^\d+\. \*\*Additional In-Person Cancellation Fee\.\*\*[^\n]*$/m, "{{inperson_clause}}");
  b = b.replace(", plus unlimited touch-ups between visits", "{{touchups_pricing}}");
  b = b.replace(" Touch-ups under the Unlimited Touch-Ups clause carry no additional charge.", "{{touchups_payment}}");
  b = b.replace(", and on each touch-up date,", "{{touchups_access}}");
  b = b.replace("exterior windows, screens and tracks", "{{scope_access}}");
  b = b.replace("The Company's exterior cleaning services are insured.", "{{insurance_clause}}");
  b = b.replace("windows, frames, tracks and screens", "{{scope_attention}}");
  return b;
}
