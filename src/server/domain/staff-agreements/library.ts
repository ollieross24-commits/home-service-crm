import type { CountryCode } from "@/lib/regions";

/**
 * Ready-made employee agreements: technician, sales rep and sales rep non-compete, one set per country.
 * Every blank is a {{merge_field}} filled when the agreement is prepared, or plain default text the owner can edit.
 * The signature blocks are left out on purpose: signing happens in the app, which records who signed, when and how.
 */
export type StaffAgreementKind = "staff_technician" | "staff_sales" | "staff_noncompete";

export const STAFF_AGREEMENT_KINDS: { kind: StaffAgreementKind; label: string; role: string }[] = [
  { kind: "staff_technician", label: "Technician agreement", role: "Technician" },
  { kind: "staff_sales", label: "Sales rep agreement", role: "Sales Representative" },
  { kind: "staff_noncompete", label: "Non-compete agreement, sales rep", role: "Sales Representative" },
];

export const isStaffKind = (k: string | null | undefined): k is StaffAgreementKind => Boolean(k && k.startsWith("staff_"));

export function staffAgreementName(kind: StaffAgreementKind, country: CountryCode) {
  return `${STAFF_AGREEMENT_KINDS.find((k) => k.kind === kind)!.label} (${country === "US" ? "USA" : "Canada"})`;
}

/** The merge fields every employee agreement can use. */
export const STAFF_FIELDS = [
  "company_legal_name",
  "business_name",
  "employee_name",
  "start_date",
  "supervisor",
  "employment_type",
  "hours_per_week",
  "wage_line",
  "pay_schedule",
  "commission_terms",
  "territory",
  "jurisdiction",
  "dispute_resolution",
  "company_address",
  "minor_clause",
];

const au = (c: CountryCode) => c === "US";

function parties(c: CountryCode, title: string, role: string, extra: string) {
  return `## 1. Parties and Employment
This ${title} (the "Agreement") is between **{{company_legal_name}}** ("Company"), and **{{employee_name}}** ("Employee"), effective {{start_date}}.

${extra}

Employee is {{employment_type}}, and is eligible for any benefits Company offers to employees in that classification. ${
    au(c)
      ? "Company will withhold payroll taxes and issue a Form W-2."
      : "Company will make the source deductions the law requires (income tax, CPP or QPP, and EI) and issue a T4 slip."
  } Employee reports to {{supervisor}} as a ${role}.`;
}

const termination = (c: CountryCode, section: number, cause: string, other: string) =>
  au(c)
    ? `## ${section}. At-Will Termination and Final Pay
Either party may end employment at any time. Employee is asked to give 7 days' notice when possible. Company may end employment immediately for cause, including ${cause}.
Company will pay all wages earned through the last day of work${other} and any amounts {{jurisdiction}} law requires, by the deadline {{jurisdiction}} law sets. Within 3 days of separation, Employee will return all Company Property. Sections on confidentiality, non-solicitation and liability continue after employment ends.`
    : `## ${section}. Ending Employment and Final Pay
Either party may end employment by giving the notice, or pay instead of notice, that {{jurisdiction}} employment standards law requires. Employee is asked to give 7 days' notice when possible. Company may end employment immediately for just cause, including ${cause}. Nothing in this Agreement takes away any right Employee has under {{jurisdiction}} employment standards law.
Company will pay all wages earned through the last day of work${other} and any amounts {{jurisdiction}} law requires, including vacation pay, by the deadline {{jurisdiction}} law sets. Within 3 days of separation, Employee will return all Company Property. Sections on confidentiality, non-solicitation and liability continue after employment ends.`;

const general = (c: CountryCode, section: number) =>
  `## ${section}. General Terms
This is the entire agreement between the parties on this subject, and replaces any earlier understanding. Company may update its written policies. Other changes to this Agreement must be in writing and signed (electronic signature is fine) by both parties. If any part is found unenforceable, the rest stays in effect. It is governed by the laws of {{jurisdiction}}${au(c) ? "" : " and the federal laws of Canada that apply there"}. The parties will first try to resolve disputes in good faith, then through {{dispute_resolution}}. This Agreement may be signed electronically and in counterparts.
{{minor_clause}}`;

const confidentiality = (system: string) => `## 6. Confidentiality and Customer Data
Employee will keep confidential, and use only for Company's work, all non-public information learned through employment. This includes customer names, addresses, phone numbers and job history, pricing, scripts, training materials, systems and software (including ${system}), and business methods.
This duty lasts during employment and for 2 years afterward. For trade secrets, it lasts as long as the information stays a trade secret. On separation, Employee will return or delete all such information, including customer data saved on a personal phone or in personal accounts.
Nothing here limits Employee's right to discuss wages and working conditions or to report violations of law to a government agency.`;

function technician(c: CountryCode) {
  return `# Technician Employment Agreement

${parties(c, "Technician Employment Agreement", "Technician", `Company employs Employee as a Technician (window cleaning, pressure washing and related exterior cleaning). ${au(c) ? "Employment is at will" : "Employment continues until it is ended under Section 9"}, and nothing in this Agreement guarantees employment for any period.`)}

## 2. Duties, Schedule and Job Standards
Employee will perform the services on each work order assigned by Company, following Company's methods, safety rules and customer standards. Employee will work the schedule Company sets, which is expected to be about {{hours_per_week}} hours per week, and will give Company 24 hours' notice of any absence when possible.
On every job, Employee will:
- Arrive on time and in uniform, and notify Company at least 2 hours ahead if running late.
- Complete the full scope on the work order, with before and after photos where Company requires them.
- Leave the property clean, with gates closed and no tools or debris left behind.
- Report anything unusual (existing damage, pets, access problems, customer complaints) to Company the same day.
- Record time worked accurately through the method Company designates.

## 3. Wages, Overtime and Pay Schedule
Company will pay Employee {{wage_line}}, less required withholdings and any deductions Employee authorizes in writing.
- Overtime: ${au(c) ? "Hours over 40 in a workweek (or as required by {{jurisdiction}} law)" : "Overtime hours, as {{jurisdiction}} employment standards law defines them,"} are paid at one and one-half times the regular rate. Overtime must be approved in advance by Company.
- Pay schedule: {{pay_schedule}}
- Tips: All tips left for Employee belong to Employee.
- Travel and drive time: Time spent driving between jobs, and to the first job where the law requires it, is paid as {{jurisdiction}} law requires.
- Expenses: Company reimburses approved, necessary business expenses, including mileage, fuel and supplies, when Employee submits receipts within 14 days.
- Deductions: Company will not deduct for damage or shortages from wages except as the law allows and Employee authorizes in writing.

## 4. Equipment, Uniform and Company Property
Company will provide the equipment, uniform and training Employee needs for the job, including a water-fed pole, squeegees, buckets, a pressure washer and a company vehicle or vehicle allowance where the role needs one ("Company Property"). Employee will keep Company Property clean and in working order, use it only for Company work, and report loss or damage within 24 hours. Company will not charge Employee for ordinary wear. On separation, Employee will return all Company Property within 3 days.

## 5. Customer Property, Safety and Conduct
Employee will treat every customer's property with care and will:
- Report any damage (or pre-existing damage found) to Company immediately, with photos, before leaving the property.
- Not enter a customer's home without the customer's permission and Company's approval.
- Not work under the influence of alcohol or drugs, or use them on a job site.
- Follow Company's safety rules for ladders, heights, chemicals and electrical hazards, and report unsafe conditions without fear of retaliation.
- Be courteous and professional with customers, neighbours and coworkers.
- Not offer, quote or sell side work or private deals to Company's customers.
Employee will also follow Company's written policies, as updated from time to time.

${confidentiality("the company's job and customer software")}

## 7. Non-Solicitation
During employment and for 12 months after it ends, Employee will not:
- Solicit or accept work from any Company customer that Employee served in the prior 12 months, for the purpose of providing competing cleaning services.
- Recruit or hire any Company employee to leave Company.
Nothing in this Agreement stops Employee from working in the cleaning industry. A separate Non-Compete Agreement, if signed, governs any broader restriction.

## 8. Insurance, Workers' Compensation and Liability
Company maintains general liability insurance and ${au(c) ? "workers' compensation coverage" : "workplace safety insurance (workers' compensation) coverage"} as required by law. Employee is covered for injuries on the job and must report any injury to Company immediately.
Company is responsible for damage that occurs while Employee follows Company's standards and instructions. Employee may be subject to discipline, up to termination, for intentional or grossly negligent damage, theft or violation of policy.

${termination(c, 9, "theft, falsifying work or time, harassment, working under the influence, or serious safety violations", ", including accrued overtime")}

${general(c, 10)}`;
}

function sales(c: CountryCode) {
  return `# Sales Rep Employment Agreement

${parties(c, "Sales Rep Employment Agreement", "Sales Representative", `Company employs Employee as a Sales Representative, selling Company's cleaning services door to door. ${au(c) ? "Employment is at will" : "Employment continues until it is ended under Section 9"}, and nothing in this Agreement guarantees employment for any period.`)}

## 2. Duties and Door-to-Door Conduct
Employee will sell Company's cleaning services door to door using Company's approved pricing, offers and pitch, on the schedule Company sets. Employee will:
- Follow all local solicitation laws, permit rules and posted hours, and carry any permit or ID badge the area requires.
- Respect "No Soliciting" signs and any customer who asks Employee to leave.
- Describe services, prices and offers accurately, and never invent discounts, guarantees or deadlines.
- Never use pressure tactics, misrepresent who Employee is, or enter a home or fenced area uninvited.
- Submit every sale to Company the same day, with accurate details, through the system Company designates.
- Not collect cash or payments unless Company authorizes it in writing.
- Record time worked accurately through the method Company designates, and follow Company's written policies.
Company may pause Employee's activity in an area if it receives complaints or a municipality raises an issue.

## 3. Wages, Commission and Pay Schedule
Company will pay Employee {{wage_line}}, plus commission on qualifying sales as follows, less required withholdings.
{{commission_terms}}
- Minimum wage and overtime: Employee's total pay will never fall below the minimum wage for hours worked. ${au(c) ? "If Employee is non-exempt, hours over 40 in a workweek (or as {{jurisdiction}} law requires)" : "Where {{jurisdiction}} employment standards law requires overtime, overtime hours"} are paid at one and one-half times the regular rate, which includes commissions.
- Pay schedule: {{pay_schedule}} Commissions are paid in the pay period after they are earned.
- Cancellations: If a customer cancels or is refunded within 30 days of the sale, or never pays, Company may adjust that commission only as {{jurisdiction}} law allows, and will explain it in writing.
- Expenses: Company reimburses approved, necessary business expenses when Employee submits receipts within 14 days.

## 4. Leads, Customers and Territory
Every customer Employee signs belongs to Company. Company sets pricing, schedules the work and handles service and billing. Employee may not change a price, promise a service or give a discount outside Company's approved offers.
Company may assign Employee to {{territory}} and may change assignments with notice. Territories are non-exclusive unless stated in writing.

## 5. Training, Materials and Company Property
Company will provide paid training, scripts, pricing sheets, system access, a uniform or branded apparel, and any other materials ("Company Property"). Company Property stays Company's. Employee will use it only for Company sales, will not share scripts or materials outside the team or post them publicly, and will return everything within 3 days of separation.

${confidentiality("the company's sales and job software")}

## 7. Non-Solicitation
During employment and for 12 months after it ends, Employee will not:
- Solicit or accept work from any customer Employee signed for Company, for the purpose of providing competing cleaning services.
- Use Company's scripts, pricing, customer lists or training to sell for a competitor.
- Recruit any Company employee to leave Company.
Nothing in this Agreement stops Employee from working in sales or the cleaning industry. A separate Non-Compete Agreement, if signed, governs any broader restriction.

## 8. Insurance, Workers' Compensation and Liability
Company maintains general liability insurance and ${au(c) ? "workers' compensation coverage" : "workplace safety insurance (workers' compensation) coverage"} as required by law. Employee is covered for injuries on the job and must report any injury to Company immediately.
Company is responsible for the quality of the services it performs. Employee may be subject to discipline, up to termination, for misrepresenting services, violating solicitation laws, falsifying sales, or other intentional or grossly negligent conduct. Any fines or citations Employee causes through that conduct are handled as {{jurisdiction}} law allows.

${termination(c, 9, "misrepresenting services to customers, violating solicitation laws, fraud or falsified sales, harassment, or sharing Company confidential information", ", plus commissions earned under Section 3, including commissions on sales signed before separation that qualify within 30 days afterward,")}

${general(c, 10)}`;
}

function nonCompete(c: CountryCode) {
  const distance = au(c) ? "100 miles" : "100 kilometres";
  return `# Non-Compete Agreement, Sales Rep

## 1. Parties and Purpose
This Non-Compete Agreement (the "Agreement") is between **{{company_legal_name}}** ("Company") and **{{employee_name}}** ("Rep"), effective {{start_date}}.
Rep sells Company's cleaning services and, through that work, receives paid training, scripts, pricing, customer information and the use of Company's brand and systems. Company would not share these without the protections in this Agreement. In exchange for the engagement, training and access Company provides, Rep agrees to the restrictions below.

## 2. Definitions
- **Restricted Business:** selling, offering or performing residential or commercial window cleaning, pressure washing or related exterior cleaning services.
- **Restricted Territory:** the area within ${distance} of Company's main business address, {{company_address}}.
- **Restricted Period:** the time Rep works for Company and 2 years after the date Rep's engagement ends, for any reason.
- **Competing Business:** any person or business, including Rep, that engages in the Restricted Business.

## 3. Non-Compete
During the Restricted Period, within the Restricted Territory, Rep will not, directly or indirectly:
- Own, start, manage, operate or work for a Competing Business, whether as an owner, partner, employee, contractor, sales rep or consultant.
- Sell, offer or help sell Restricted Business services, including door-to-door, online or by phone.
- Help any other person or business to do any of the above, including by sharing Company's scripts, pricing or methods.
This section does not stop Rep from owning less than 2% of a publicly traded company, or from working outside the Restricted Business, including in sales for unrelated products or services.

## 4. Non-Solicitation and Confidentiality
During the Restricted Period, Rep will not, anywhere:
- Solicit or accept work from any customer Rep served or learned about through Company, for a Competing Business.
- Recruit or hire any Company employee, technician or sales rep to leave Company.
- Use or share Company's confidential information, including customer lists, pricing, scripts, training and systems, for any purpose other than Company's work.
Rep's confidentiality duties continue for as long as the information remains confidential or a trade secret.

## 5. Reasonableness and Rep's Acknowledgments
Rep agrees that:
- The time, area and activities in this Agreement are reasonable and no broader than needed to protect Company's customers, training investment and confidential information.
- Rep has read this Agreement, had the chance to ask questions and get independent legal advice, and signs it voluntarily.
- Rep's skills allow Rep to earn a living in many ways outside the Restricted Business and Restricted Territory.
- Company is giving Rep real value in exchange: the engagement, paid training, access to customers and confidential information, and the use of Company's brand and systems.

## 6. Remedies and Enforcement
If Rep breaks this Agreement, Company may ask a court for an injunction to stop the breach, in addition to any other remedy, and Rep agrees that a breach would cause harm that money alone cannot fix. A court-ordered injunction may be issued without Company posting a bond, to the extent the law allows.
The Restricted Period is extended by any time Rep spends in breach, so Company receives the full protection it bargained for. If Company succeeds in enforcing this Agreement, Rep will pay Company's reasonable legal fees and costs, to the extent the law allows.

## 7. Severability, Governing Law and Signatures
If a court finds any restriction too broad, the court may narrow it (for example, shorten the time or area) to the extent allowed by law, and the rest of this Agreement stays in effect. This Agreement is governed by the laws of {{jurisdiction}}${au(c) ? "" : " and the federal laws of Canada that apply there"}, and disputes will be heard through {{dispute_resolution}}. It continues to apply even if Rep's engagement changes, ends or is renewed. Changes must be in writing and signed by both parties. This Agreement may be signed electronically and in counterparts.
{{minor_clause}}`;
}

export function buildStaffAgreement(kind: StaffAgreementKind, country: CountryCode): string {
  return kind === "staff_technician" ? technician(country) : kind === "staff_sales" ? sales(country) : nonCompete(country);
}

/** Added to the agreement when the employee is a minor: the parent or guardian co-signs. */
export function minorClause() {
  return `
## Parent or Guardian Consent
Employee is under the age of majority. The parent or legal guardian who signs below (the "Co-Signer") confirms that they are an adult with legal authority over Employee, have read this Agreement, consent to Employee's employment and to this Agreement, and agree to be bound by it as far as the law allows. Company will follow the child labour and young worker rules that apply, including limits on hours and on hazardous work.`;
}

/** Legal heads-up shown beside the templates, never inside the agreement the employee signs. */
export const STAFF_LEGAL_NOTE: Record<CountryCode, string> = {
  US: "Non-compete laws differ widely by state: some limit or ban them, or require extra pay or advance notice. Non-solicitation limits, overtime, final-pay deadlines and travel-time rules also vary by state. Minors have hour and job limits. Have a local attorney confirm these agreements work in your state before using them.",
  CA: "Employment is not at will in Canada: a dismissal needs just cause or the notice or pay in lieu that your province's employment standards law sets. Ontario bans most non-compete agreements, and other provinces enforce only narrow ones, so have a lawyer check the non-compete before using it. Minimum working ages, overtime, vacation pay and final-pay deadlines also vary by province. Quebec employment has its own rules.",
};
