# Payroll

How the crew gets paid, how deductions are worked out, and what still needs a person to check.

## The flow

1. **Set up each person** (Team → their name): province of employment, SIN (stored encrypted), TD1 claim amounts if they filed a TD1 above the basic amount, hire date (drives vacation pay by years of service), and one or more **pay rates**:
   - Hourly ($/h) — paid from approved time clock entries.
   - Per job ($/job) — each completed job they were assigned to.
   - % of job — a share of the job's pre-tax value, split evenly across the assigned crew.
   - Sales commission % — of the pre-tax value of completed jobs where they're the salesperson.
   Rates are never edited in place. A new rate starts on a date and closes the old one, so past pay always uses the rate that applied on the day of the work.
2. **Track time** (Time clock): crew clock in/out from My day (location captured once per punch if they allow it), with unpaid breaks. Managers add/edit entries and approve the week. Entries a manager adds are approved by them. Paid time is locked.
3. **Enter CRA rates** (Payroll → Tax rates): see below. Pay runs can be calculated without them, but cannot be approved.
4. **Pay run** (Payroll → New pay run): choose the period and pay date. The app gathers earnings per person, adds vacation pay, adjustments (stat holiday pay, bonuses, reimbursements as non-taxable), then calculates CPP, CPP2, EI, federal and provincial tax using year-to-date amounts from earlier approved runs this calendar year.
5. **Approve**: stubs are frozen (database trigger), the time entries used are locked, and the books get Dr Wages, Dr Payroll – employer costs / Cr Payroll liabilities, Cr Accounts payable.
6. **Record payment** per person (e-Transfer, direct deposit, cheque, cash): Dr Accounts payable / Cr Bank or Cash. The run becomes *paid* when everyone is paid. Each person sees their stubs under Payroll → My pay.
7. **Remit** to the CRA each month (Payroll → CRA remittances): the amount owed (employee deductions + employer CPP/EI) and the due date (15th of the next month, regular remitter). Recording it posts Dr Payroll liabilities / Cr Bank.
8. **Year end** (Payroll → Year end): T4 box totals per employee (14, 16, 16A, 18, 22, 24, 26) with CSV export, for filing T4 slips and the T4 Summary.

## Deductions

`src/server/payroll/engine.ts` follows the structure of CRA guide T4127, *Payroll Deductions Formulas*, Option 1 (annualized per pay period):

- CPP: `min(remaining room, rate × (gross − basic exemption / periods))`; CPP2 on earnings between YMPE and YAMPE, capped.
- EI: `insurable × rate`, capped at the yearly maximum premium; employer pays 1.4×.
- Federal tax: annual taxable income A = periods × (gross − CPP enhancement portion), tax from the bracket table (R × A − K), less credits K1 (basic personal amount, phased down at high income), K2 (CPP base + EI), K4 (Canada employment amount).
- Provincial tax: same shape with the province's table and basic amount, minus the provincial low-income reduction if the province has one.

**No rates are built in.** Each January (and sometimes July) the CRA publishes a new edition. Someone enters the figures as two rate sets — `CA` (federal, CPP, EI) and the province (`PE`) — and ticks a box confirming they checked them against the guide. Changing a set clears its verification. The run records which editions it used.

Not handled yet: RRSP/RPP/union dues deductions, prescribed-zone deductions, taxable benefits, Quebec, statutory holiday pay calculation (add it as an adjustment), tips payout through payroll, PDF pay stubs, ROEs, and the PD7A/T4 electronic filing itself.

## Before the first real pay run

- Enter the current T4127 figures for `CA` and `PE` and verify them.
- Run one pay run and compare each stub with the CRA's Payroll Deductions Online Calculator (PDOC). Differences of a cent or two from rounding are normal; anything larger means a figure was entered wrong.
- Confirm your remitter type with the CRA (the due-date rule assumes a regular monthly remitter).

## Tests

- `tests/unit/payroll-engine.test.ts`: the formulas against hand calculations with made-up round rates (not CRA figures).
- `tests/integration/payroll.test.ts`: time clock, SIN encryption, rate history, earnings, full cycle with books, YTD maximums.
- `tests/e2e/05-payroll.spec.ts`: the whole flow in the browser.
