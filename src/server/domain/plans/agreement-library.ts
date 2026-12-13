import type { CountryCode } from "@/lib/regions";

/**
 * Ready-made window-cleaning service plan agreements, one per visit cadence and country.
 * Every blank is a {{merge_field}} filled from the business, the customer and the booked visits, or plain default
 * text the owner can edit. The legal notes for each country live in the templates page, not in the agreement itself.
 */
export type PlanAgreementKind = "quarterly" | "triannual" | "biannual";

export const PLAN_AGREEMENT_KINDS: { kind: PlanAgreementKind; visits: number; label: string; title: string }[] = [
  { kind: "quarterly", visits: 4, label: "Quarterly", title: "Quarterly Plan (Four Visits Per Year)" },
  { kind: "triannual", visits: 3, label: "Triannual", title: "Triannual Plan (Three Visits Per Year)" },
  { kind: "biannual", visits: 2, label: "Biannual", title: "Biannual Plan (Two Visits Per Year)" },
];

/** Which agreement a plan's cadence uses, or null when none of the ready-made ones fit. */
export function agreementKindFor(frequency: string): PlanAgreementKind | null {
  return frequency === "quarterly" ? "quarterly" : frequency === "three_per_year" ? "triannual" : frequency === "twice_per_year" ? "biannual" : null;
}

export function planAgreementName(kind: PlanAgreementKind, country: CountryCode) {
  const k = PLAN_AGREEMENT_KINDS.find((x) => x.kind === kind)!;
  return `${k.label} plan, ${k.visits} visits a year (${country === "US" ? "USA" : "Canada"})`;
}

const WORDS = ["", "one", "two", "three", "four"];

function cancelNotice(country: CountryCode) {
  if (country === "US") {
    return `You may CANCEL this transaction, without any Penalty or Obligation, within THREE BUSINESS DAYS of signing. See the Notice of Cancellation below.

## Notice of Cancellation
Date of transaction: the date this Agreement was signed.
You may CANCEL this transaction, without any Penalty or Obligation, within THREE BUSINESS DAYS from the above date.
If you cancel, any payments made by you under the contract will be returned within TEN BUSINESS DAYS following receipt by the seller of your cancellation notice.
To cancel this transaction, mail or deliver a signed and dated copy of this cancellation notice, or any other written notice, to {{company_legal_name}}, at {{company_address}}, not later than midnight of the third business day after you signed.
I hereby cancel this transaction.
`;
  }
  return `## Your Right to Cancel
If you sign this Agreement at your home or anywhere other than our place of business, consumer protection law in {{jurisdiction}} may give you a cooling-off period during which you can cancel without penalty. To use it, give us written notice (text or email counts) at {{company_contact}}, or mail or deliver it to {{company_legal_name}}, at {{company_address}}, within the period that applies to you. If you cancel in time, we will refund any payments you made.
`;
}

export function buildPlanAgreement(kind: PlanAgreementKind, country: CountryCode): string {
  const k = PLAN_AGREEMENT_KINDS.find((x) => x.kind === kind)!;
  const n = WORDS[k.visits];
  const touchUps = kind === "quarterly";
  const us = country === "US";
  let c = 0;
  const next = () => ++c;
  const t = (title: string, body: string) => `${next()}. **${title}.** ${body}`;
  const terms: string[] = [];
  terms.push(
    t(
      "Automatic Renewal",
      `This Agreement renews automatically every 12 months, with ${n} visits per year at {{price_per_visit}} each plus applicable tax, until Customer cancels. The Company will give written notice before any price change, and Customer may accept it or cancel. The Company will also send Customer a written reminder at least {{renewal_notice_days}} days before each renewal.`,
    ),
  );
  terms.push(
    t(
      "Payment",
      `{{payment_terms}}${touchUps ? " Touch-ups under the Unlimited Touch-Ups clause carry no additional charge." : ""}`,
    ),
  );
  terms.push(
    t(
      "Scheduling and Reminders",
      `The visit dates are listed above. The Company will contact Customer at least 24 hours before each scheduled visit, using the phone number or email above. If Customer does not respond, the visit remains scheduled and the Company may arrive as planned. Customer will tell the Company promptly if contact information changes.`,
    ),
  );
  terms.push(
    t(
      "Property Access",
      `Customer gives the Company permission to enter the property on each scheduled service date${touchUps ? ", and on each touch-up date," : ""} to access exterior windows, screens and tracks. Customer will unlock gates, secure pets and clear obstacles. Customer confirms they own the property or are authorized to approve this work.`,
    ),
  );
  if (touchUps) {
    terms.push(
      t(
        "Unlimited Touch-Ups",
        `Between scheduled visits, if exterior glass the Company cleaned has spots, streaks or missed areas, Customer may request a touch-up at no extra charge, as many times as needed. Customer will contact the Company at {{company_contact}}, and the Company will schedule the touch-up within 7 business days, weather permitting. Touch-ups cover the exterior glass cleaned on the most recent scheduled visit and restore the finish of that cleaning. They do not cover new damage, stains or etching that normal cleaning cannot remove, construction dust or debris, or windows that were not part of the plan. Touch-ups are for normal, reasonable use. The Company may decline requests that are clearly excessive. Touch-ups do not change the schedule of regular visits.`,
      ),
    );
  }
  terms.push(
    t(
      "Cancellation and Repayment of Plan Discount",
      `Customer may cancel at any time by notifying the Company in writing (text or email counts). {{discount_repayment}}`,
    ),
  );
  terms.push(
    t(
      "Additional In-Person Cancellation Fee",
      `{{in_person_fee}} This applies only if all of the following happen: (a) the Company contacted Customer at least 24 hours before the visit; (b) Customer did not respond; (c) the Company arrived at the property for the scheduled visit; and (d) Customer cancelled in person at that time. The fee covers the Company's reserved time and trip to the property.`,
    ),
  );
  terms.push(
    t("When No Fee Applies", `No cancellation fee or repayment applies if the Company ends this Agreement.`),
  );
  terms.push(
    t(
      "Weather and Rescheduling",
      `The Company may reschedule a visit at any time due to rain, other weather or other outside factors. The new date will be within 7 business days of the originally scheduled date, and the Company will tell Customer the new date.`,
    ),
  );
  terms.push(t("Insurance", `The Company's exterior cleaning services are insured.`));
  terms.push(
    t(
      "Our Quality Commitment",
      `The Company is committed to providing 100% quality service on every visit. We treat your home with care and respect, and pay close attention to your windows, frames, tracks and screens.`,
    ),
  );
  terms.push(
    t(
      "General Terms",
      `This is the entire agreement between the parties on this subject. Changes must be in writing and agreed by both parties. If any part is found unenforceable, the rest stays in effect. This Agreement is governed by the laws of {{jurisdiction}}${us ? "" : " and the federal laws of Canada that apply there"}. It may be signed electronically and in counterparts.`,
    ),
  );
  terms.push(
    t(
      "Thank You for Choosing Us",
      `Thank you for choosing {{business_name}}! We take pride in our work and look forward to keeping your home looking its best, visit after visit.`,
    ),
  );

  return `# Exterior Window Cleaning Service Plan Agreement
## ${k.title}

This Service Plan Agreement (the "Agreement") is between **{{company_legal_name}}** (the "Company") and the customer named below ("Customer"). It takes effect on the date Customer signs.

## Customer Information
**Name:** {{customer_name}}
**Service address:** {{address}}
**Phone / email:** {{customer_contact}}

## Your Service Schedule
Your visits are already booked. We will be at your property on these days, at the price shown for each visit:
{{visits_list}}

## Your ${k.label} Plan Pricing
You receive ${n} professional visits every year at a preferred plan rate${touchUps ? ", plus unlimited touch-ups between visits" : ""}.
**Your price per visit:** {{price_per_visit}} plus applicable tax
{{savings_line}}

## What's Included in Every Visit
- Professional exterior window cleaning: detailed cleaning of exterior glass for a clear, bright finish.${touchUps ? " Includes unlimited touch-ups between visits." : ""}
- Professional frame cleaning: removal of dirt, dust and cobwebs from exterior window frames.
- Professional track cleaning: clearing built-up debris and grime from window tracks.
- Professional screen cleaning: careful cleaning of window screens so your clean glass shows through.
${k.visits === 4 ? "Four visits a year keeps your home looking its best all year long, with no need to remember to book." : `${k.visits === 3 ? "Three" : "Two"} visits a year keeps your home looking its best, with no need to remember to book.`}

## Terms and Conditions
${terms.join("\n")}

${cancelNotice(country)}`;
}

/** Legal heads-up shown beside the templates, never inside the agreement the customer sees. */
export const AGREEMENT_LEGAL_NOTE: Record<CountryCode, string> = {
  US: "For sales made at a customer's home, the FTC Cooling-Off Rule and many state laws require a notice like the one in these agreements, along with the 3-day right to cancel. Automatic-renewal and cancellation-fee rules also vary by state. Have a local attorney confirm the plan works in your state before using it.",
  CA: "Canadian cooling-off and direct-sales rules are set by each province and territory, and the length differs. Automatic-renewal, cancellation-fee and plan-discount repayment rules also vary. Have a local lawyer confirm the plan works in your province before using it.",
};
