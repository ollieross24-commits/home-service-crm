# Product Specification

Status: **Draft — awaiting owner approval** · Last updated: 2026-11-30

## 1. What this is

An all-in-one operating system for an exterior cleaning business: leads, customers, estimates, jobs, scheduling, recurring service plans, canvassing, inbox, team, payroll, invoicing, payments, built-in bookkeeping, reporting, automations and marketing — all on one connected database. (No AI assistant inside the app for now — owner decision, Dec 2026.)

The source of requirements is the owner's Master Build Prompt (Parts 1–11). There is no separate 27-section document; the Master Build Prompt *is* the functional spec. Every requirement in it is tracked in `FEATURE_CHECKLIST.md`.

## 2. First customer

| Item | Value |
|---|---|
| Business | Ross' Washes (Prince Edward Island) |
| Users | Owner + ~5 crew/reps (current RevDek team) |
| Services today | Pressure Washing, Gutter Cleaning, Window Cleaning, Soft Wash |
| Currency / tax | CAD · PEI HST 15% (configurable, not hard-coded) |
| Time zone | America/Halifax |
| Language | English |

## 3. Owner decisions (2026-11-30)

| # | Topic | Decision |
|---|---|---|
| D1 | Who uses it | Single business (owner's own) for now. Architecture stays multi-tenant so other businesses can be added later; **no self-serve signup or SaaS billing** in scope now. |
| D2 | Market | Canada only, PEI. GST/HST configurable per business. No Quebec/French for now. |
| D3 | Payments | Whichever is simplest → **Stripe, connected directly to the business's own Stripe account** (no Connect, no platform fee). Whop dropped (see INTEGRATIONS.md). Provider abstraction kept. |
| D4 | SMS / calls | **Quo (formerly OpenPhone)** — the owner already uses it. Twilio not needed now. |
| D5 | Meta Lead Ads | Future, not in current roadmap. Lead-source "Facebook" exists for manual/forms entry. |
| D6 | Google reviews | A configurable Google review **link** sent to customers. No Google Business Profile API. |
| D7 | QuickBooks | **Not wanted.** Replace with **built-in bookkeeping** (free, included). |
| D8 | Payroll | Simple, easy pay-and-log for crew inside the Team area. Crew are **employees** (technicians and sales reps). Real Canadian payroll with CRA deductions — see §4a. |
| D9 | Location tracking | Only **while the app is open** on the rep's phone. No background tracking → installable web app (PWA) is enough; no native app. |
| D10 | Hosting | Vercel + Supabase. |
| D11 | RevDek | Read-only reference for workflows and data shapes. No writes. A one-time import may be proposed later. |

## 4. Open questions

None blocking. (Q1 answered 2026-11-30: employees.)

## 4a. Payroll rules (owner decision 2026-11-30)

- Technicians and sales reps are **employees**.
- When an employee is onboarded they **select their province of employment**. The province determines which provincial tax and employment-standards rules apply.
- Rules are stored as **data, by jurisdiction and effective date**, so other provinces can be added later without code changes. **Only PEI (plus federal) rules are loaded for now.** Selecting another province shows "rules not yet configured", and payroll for that employee is blocked rather than calculated wrongly.
- In scope:
  - Per pay run: gross pay (hourly, commission, flat per job), vacation pay, stat holiday pay, CPP, CPP2, EI, federal and PEI income tax (CRA T4127 formulas), net pay.
  - Employer CPP/EI contributions.
  - TD1 claim amounts (federal and PEI) per employee.
  - Remittance tracking (amount owed to CRA per period, mark remitted).
  - Year-to-date maximums.
  - Pay stubs.
  - T4 summary data plus CSV/XML export for filing.
- Out of scope for now:
  - Filing or remitting to CRA automatically (the owner files and pays).
  - Records of Employment (ROE).
  - Direct deposit (pay is logged as e-Transfer, cash or cheque).
  - Other provinces' rules.
- Correctness: every calculation is tested against CRA's Payroll Deductions Online Calculator (PDOC) for the same inputs before payroll is marked Verified. Rates and formulas are loaded per CRA edition (January, and July when CRA issues one).
- SIN and TD1 data are encrypted and visible only to roles with `payroll.sensitive.view`.

## 5. Experiences

1. **Owner/admin** — full desktop app.
2. **Office/dispatch** — same app, permission-scoped.
3. **Field (techs & reps)** — `/field` mobile-first PWA: today's jobs, status buttons, photos, checklists, clock in/out, one-tap call/text/navigate, canvassing map.
4. **Customer-facing pages** — estimate view/sign/accept/self-book, agreement signing, invoice pay, quote request form, job confirmation.

## 6. Modules (summary — detail lives in the Master Build Prompt, Part 5)

A Dashboard · B Calendar/Scheduling · C Leads · D Customers · E Estimates · F Quote forms · G Jobs · H Service plans (priority) · I Canvassing · J Inbox · K Team · L Payroll · M Invoices & payments · N Expenses, profit & **bookkeeping** · O Reports · P Automations · Q Marketing · R Settings · S API/MCP · T Onboarding. (AI assistant removed from scope.)

### Changes from the original brief (approved by owner decisions above)

- **N:** QuickBooks integration replaced by built-in bookkeeping: chart of accounts, automatic double-entry ledger from invoices/payments/refunds/expenses/payroll, HST collected vs. input tax credits (ITC) report for the GST/HST return, profit & loss, simple balance sheet, bank CSV import and reconciliation, accountant export (CSV). It does **not** file returns.
- **M:** Whop not implemented. Stripe only, direct account.
- **J:** Quo is the SMS/call provider. Twilio adapter deferred.
- **C/S:** Meta Lead Ads deferred.
- **Q/S:** Google reviews = link only.

## 7. Financial definitions (canonical — used by every screen and report)

All amounts in integer cents, CAD, in the business time zone.

| Metric | Definition |
|---|---|
| Completed revenue | Sum of job totals (pre-tax, after discounts) for jobs with status `completed` and `completed_at` in range. Tips excluded. |
| Collected revenue | Sum of succeeded payments (pre-tax portion) with `paid_at` in range, minus refunds with `refunded_at` in range. |
| Gross collected | Collected revenue + tax collected + tips. |
| Outstanding receivables | Sum of open invoice balances (total − payments + refunds) at end of range. |
| Operating expenses | Sum of expenses (pre-tax) with `incurred_on` in range, excluding payroll. |
| Crew compensation | Sum of payroll earnings lines with `earned_on` in range (accrued, whether paid or not). |
| Net profit | Completed revenue − operating expenses − crew compensation − refunds issued in range. |
| Net cash flow | Gross collected − refunds paid − expenses paid − payroll paid, by cash date. |
| ARR | Sum over active service plans of (per-visit price × visits per year). |
| Last payment | Most recent succeeded payment by `paid_at`. |

## 8. Non-goals (now)

Self-serve signup and SaaS billing · Stripe Connect · Whop · QuickBooks · Meta Lead Ads · native mobile app · background GPS · payroll rules for provinces other than PEI · automatic CRA filing/remittance · ROE · French/Quebec · filing tax returns.

## 9. Anti-goals

Fake data shown as real · buttons that do nothing · integrations claimed but not connected · silently rewritten financial history · one business able to see another's data.
