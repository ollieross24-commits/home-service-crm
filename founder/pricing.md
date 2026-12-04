# Pricing (draft: not yet tested on a buyer panel or real buyers)

Competitor prices are from `competitors.md` (mostly USD from third-party sources; RevDek from the founder). Check them before quoting.

## Currency: CAD or USD, by the customer's country

- Canadian businesses pay in **CAD**. US businesses pay in **USD**. Use the same price numbers in both.
- In USD, the prices are still well under Jobber ($199+ for 5 users), RevDek ($199) and Housecall Pro ($189).
- Using the same numbers keeps the price page simple, so there are no exchange-rate edits each month.
- Your margin is higher on US customers, which helps cover US sales-tax work.
- **Don't take US customers until the app handles USD invoices and US sales tax for *their* customers.** Today it is set up for Canada only.
- Code impact: `src/server/integrations/billing/index.ts` uses one `STRIPE_BILLING_PRICE_ID`. Give each Stripe Price `currency_options` (CAD and USD), or add one price ID per tier and currency, and choose by the business's country.

## Your proposal vs the market

| Tier | Your proposal | Nearest competitor |
|---|---|---|
| Solo, 1 user | $30 | QuoteIQ $29.99, Jobber Core $49, RevDek $99 |
| Up to 5 users | $50 | RevDek $199, Housecall Pro $189, Jobber about $199-$299 |
| Up to 15 users | $100 | Jobber about $399-$499 |

Your prices are at the bottom of the market. The board's warning: if price is the main pitch, you are "the cheap one". The cheap one attracts the least loyal buyers, and a $200 budget can't win a price war against QuoteIQ.

## Recommendation

Charge for what nobody else bundles (Canadian payroll, books, canvassing) and stay below Jobber.

| Tier | Who | Price/mo | Annual (2 months free) | Includes |
|---|---|---|---|---|
| **Solo** | Owner, no employees | **$39** | $390/yr | Everything except payroll (no employees to pay). |
| **Crew** | Up to 5 users | **$89** | $890/yr | Everything, including payroll and books. |
| **Company** | Up to 15 users | **$169** | $1,690/yr | Everything, plus priority support and a quarterly review call. |

Why:
- **Crew at $89 is under half of RevDek's $199 and Jobber's 5-user plans** and includes payroll and books. Jobber and RevDek don't include either, so a buyer adds a payroll service and a bookkeeping app on top. The CFO step needs real prices for those services before you claim exact savings.
- **Solo at $39 is under half of RevDek's $99.** You could charge $49, but stay near Jobber Core so solo owners don't compare you on price alone.
- **$50 for 5 users leaves too little room.** One support-heavy customer (payroll questions on a Friday) can eat a month of your few hours. Higher prices with fewer customers fit "side income" better.
- **Solo stays cheap** because solo operators are price-shopping and churn often. Treat Solo as the entry point, and earn the money on Crew.
- **No per-user add-on fees** inside a tier, and no fee on card payments. This answers the top complaint about Jobber.
- **Go to 12-month annual billing** as the default. It lowers churn and gives you cash up front.

## Founding offer (first 20 businesses)

- **$49/mo for any tier, locked for as long as they stay subscribed**, in exchange for weekly feedback for the first month and a case study with real numbers.
- This is the board's "3 to 5 outside businesses" condition, sold rather than given away.
- The cap of 20 is real: close it once 20 are signed.

## What to test before you commit

Two ways: run `/founder-consumer` (100 simulated buyers), or, better, ask 10 real washing owners the four price questions. At what price is it too cheap to trust? A bargain? Getting expensive? Too expensive?
