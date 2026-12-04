# Squall · Business plan

**Verdict: Incomplete**

- No numbers yet. Run /founder-cfo, then compile again.

## The idea

- What it is: an all-in-one operating system (CRM plus back office) for small home-service businesses. Leads, customers, estimates, jobs, scheduling, recurring service plans, door-to-door canvassing map, two-way SMS inbox, team, Canadian payroll, invoicing, card payments, built-in bookkeeping, reports and automations, on one database. Installable web app (PWA) for field crews. Optional vending/kiosk module.
- Who it is for: owner-operators of small home-service businesses, 1 to 15 people. The founder answered "all of the above": exterior cleaners (pressure washing, windows, gutters, soft wash) in Canada and the US, other home services (lawn, cleaning, HVAC and similar), and vending operators. Built first for, and used by, the founder's own exterior cleaning business in Prince Edward Island (owner plus about 5 crew).
- What it sells, at what price: a monthly SaaS subscription with a 14-day free trial, paid through Stripe. Proposed tiers: Solo (1 user) $30/month, Team (up to 5 users) $50/month, Crew (up to 15 users) $100/month. Currency not yet stated (the app is built in CAD).
- Where and how: online, self-serve sign-up at the app's login page. Hosted on Vercel and Supabase. Customers would find it through the founder's own marketing (channels not decided).
- Budget and constraints: about $200 total marketing budget and a few hours a week, run alongside the founder's exterior cleaning business. Goal at 12 months: side income, about 20 to 50 paying businesses covering costs plus some profit. Solo founder building the product with AI coding help.
- Product state (from the repo, December 2026): open sign-up and subscription billing are built but tested only against simulated Stripe. Known gaps: no email verification on sign-up, payroll rules loaded for PEI only and official CRA rates not yet entered, SMS through Quo (OpenPhone) only and not verified live, no native mobile app, no QuickBooks sync, no route optimisation, automations limited to five fixed recipes, Canada-only tax set-up (no USD or US sales tax), English only. Owner decision: no AI features in the app.

## Summary

**What has to change first:** the verdict is **Incomplete**. No cost numbers (CFO) and no buyer test (panel or real buyers) exist yet, so profitability can't be computed. Run `/founder-cfo` with your real monthly costs, then test the price on 10 real washing owners or with `/founder-consumer`.

Squall is an all-in-one app for small home-service crews: jobs, recurring plans, canvassing, SMS, Canadian payroll and built-in books. Its strongest market is Canadian exterior cleaning owners with 2 to 15 crew.

- **Board:** 2 FUND IF, 1 PASS, average 3.7/10. All three agree on the problems: too broad, trust gaps (email verification, live Stripe, live SMS, CRA rates), no outside proof. They disagree on the blocker. Monopoly says distribution; Offers and Product say focus and trust.
- **Competitors:** $29.99 (QuoteIQ) to $99 (RevDek) for one user; $189 to $299 for 5 users (Housecall Pro, RevDek $199, Jobber). Nobody found bundles Canadian payroll and books. Jobber, a Canadian company, is the fastest possible copier.
- **Price (draft):** Solo $39, Crew $89 (5 users), Company $169 (15 users), same numbers in CAD for Canada and USD for the US. Founding offer: $49/mo, any tier, locked, first 20 businesses.
- **Biggest risk:** a payroll mistake at a stranger's business. Fix: verify CRA rates against PDOC, and sell payroll only in the provinces that are loaded.
- **Needed to start:** about $200 and a few hours a week (your figures). Cash need is unknown until the CFO step.

**This week:** fix the four trust gaps, then message 10 Maritime washing owners offering a founding spot with a free move into Squall.

*The board and any panel are simulated. Competitor prices come from public third-party sources and need checking. Nothing here is financial, legal or tax advice.*

## What the board said

**Vote: 2 FUND IF (Offers 4, Product 4), 1 PASS (Monopoly 3). Average score 3.7 / 10.**

### Risks more than one member raised (most serious first)

1. **No focus.** All three members flagged "all of the above" (exterior cleaners, other trades, vending, Canada and US). A solo founder with a few hours a week can't sell to, or polish the product for, four buyers at once.
2. **Trust gaps strangers hit first.** All three: no email verification, billing tested only against simulated Stripe, SMS not live-verified, payroll is PEI-only and has no official CRA rates. Payroll and books are high-trust: one wrong deduction loses the customer.
3. **No proof outside the founder's own business.** Offers and Product: no outside user has run it without the founder present.
4. **Price is the only visible pitch.** Offers and Monopoly: at $30 to $100 a month the message reads "cheaper Jobber". That is a commodity, and a weak reason to go through the pain of switching.
5. **No distribution.** Monopoly (main risk) and Offers: $200, a few hours a week and no chosen channel.

### Where they disagree

- Monopoly says PASS until a channel is proven. Offers and Product say fund once the product is narrowed and the trust gaps are fixed.
- Offers wants the price re-tested *upward*. Monopoly doesn't think price is the question at all; distribution is.

### Conditions checklist (merged)

- [ ] Pick one buyer: Canadian exterior cleaning owner-operators (start with the Maritimes) with 2 to 15 crew. Hide vending, US and other trades from the pitch. *(all three)*
- [ ] Fix the trust gaps before charging: email verification, one live Stripe subscription charge and refund, one live Quo text, official CRA rates entered and checked against PDOC. Otherwise label payroll "PEI beta". *(all three)*
- [ ] Get 3 to 5 outside businesses running on it, free or discounted, in exchange for case studies with real numbers. *(Offers, Product)*
- [ ] Watch them use it without your help, and fix where they get stuck. *(Product)*
- [ ] Offer done-for-you migration from Jobber, RevDek or spreadsheets, and a guarantee you can afford. *(Offers, Product)*
- [ ] Write a one-sentence pitch and a first-five-minutes script. *(Product)*
- [ ] Find one channel that brings in paying businesses at a known cost. *(Monopoly)*
- [ ] Open questions: market size, acquisition cost, churn. *(all three; consumer panel, CFO and real customers answer these)*

### The strongest version the board can see

This is not what was pitched. Squall's best shape is **"the Canadian back office for exterior cleaning crews"**: jobs, recurring plans, canvassing, *and* CPP/EI payroll and HST-ready books on one database, which US-built tools don't do natively. Sell it first to Maritime and Canadian washing and window crews with 2 to 15 employees who currently pay for Jobber or RevDek plus a payroll service plus a bookkeeper. Reach them through the founder's own peer network and trade groups, and grow on case studies. Vending and other trades wait until 30 or more of those crews are paying.

Memos: `board/offers.md`, `board/monopoly.md`, `board/product.md`.

## The competition

Research date 2026-12-04. Public sources only. Several pricing figures come from third-party sites that disagree with each other; check each vendor's own pricing page before quoting it.

### 1. The table (most direct first)

| Name | Type | Entry price (1 user) | Team price | Notes | Source |
|---|---|---|---|---|---|
| RevDek | Direct | $99/mo | $199/mo for 5 users | Built for pressure washing, windows, lawn. iPhone app. The founder's current tool. | [revdek.ai](https://revdek.ai/); updated by founder (current RevDek customer), Dec 2026 |
| QuoteIQ | Direct | $29.99/mo | $99.99-$699.99 tiers; +$25/user | Exterior cleaning focus. Canvassing map (Atlas) on every plan, AI, financing. | [QuoteIQ help: 2026 plans](https://intercom.help/quoteiq/en/articles/16152075-quoteiq-pricing-plans-2026) |
| Jobber | Direct | $49/mo Core (~$29 annual) | Connect ~$199 / Grow ~$299 for 5 users (sources conflict) | Market leader, Canadian company. 4.6 on Capterra (1,456 reviews). | [costbench](https://costbench.com/software/field-service-management/jobber/), [getonecrew](https://www.getonecrew.com/post/jobber-pricing), [Capterra](https://www.capterra.com/p/127994/Jobber/reviews/) |
| Housecall Pro | Direct | $79/mo Basic ($59 annual) | $189 for 5 users, $329 for 8 | US-focused. 4.7 on Capterra, 2.9 on Trustpilot (583 reviews). | [swivl.tech](https://swivl.tech/blog/housecall-pro-pricing), [Trustpilot](https://www.trustpilot.com/review/www.housecallpro.com) |
| GorillaDesk | Direct | $49/mo | Unlimited admin users | Routing up to 25 stops. | [servicebusinessacademy](https://servicebusinessacademy.org/industries/pressure-washing/) |
| Workiz | Direct | ~$65/mo | not checked | Call tracking, lead scoring. | [whichservicesoftware](https://whichservicesoftware.com/pressure-washing-software/) |
| ResponsiBid | Indirect | $179-$225/mo (+$800 setup in one source) | n/a | Quoting bolt-on used *beside* Jobber or Housecall Pro. | [servicepro.co](https://servicepro.co/blog/pressure-washing-software) |
| Canvassing apps (SalesRabbit, Spotio) | Indirect | not checked | not checked | A second tool for door-knocking teams. | not verified |
| Spreadsheets, Google Calendar, Wave or QuickBooks, Quo | Substitute | $0-$60 combined (not verified) | | What most solo operators run on. | n/a |
| Paper, phone and texting | Substitute | $0 | | First-season operators. | n/a |

### 2. Price range (1 user, monthly billing)

Lowest $29.99 (QuoteIQ). Median about $49 (Jobber Core, GorillaDesk). Highest $99 (RevDek). For a 5-person team, roughly $189 (Housecall Pro) to $199 (RevDek) and $199-$299 (Jobber), plus separate payroll and bookkeeping costs. One guide puts the typical washing business at $150 to $300 a month on software ([RevDek search summary](https://servicebusinessacademy.org/top-10-crms-for-pressure-washing-businesses/)).

**Your proposed prices sit at or below the bottom of the market:** $30 solo matches QuoteIQ's floor, and $50 for 5 users is a quarter of RevDek's $199.

### 3. Positioning map

Axes: **trade-specific (exterior cleaning) vs general home service** and **price for a 5-person team**.

```
                 trade-specific
                       |
   QuoteIQ ($$-$$$)    |   RevDek ($$$)    Squall proposed ($)
   ResponsiBid (add-on)|
  ---------------------+--------------------- price
   Housecall Pro ($$$) |   GorillaDesk ($)
   Jobber ($$$)        |   Workiz ($$)
                       |
                 general home service
       expensive                    cheap
```

No one on the map offers **Canadian payroll plus built-in books**. That is the empty square (see section 5).

### 4. What their customers complain about (ranked)

1. **Per-user pricing and price increases** (Jobber). A Capterra reviewer called a $40 monthly increase "a little steep". A competitor-run roundup cites a 10-user team paying about $10,000 a year. *Thin evidence: under three primary reviews read, and the roundup is from a rival.* [Capterra](https://www.capterra.com/p/127994/Jobber/reviews/?page=8), [myquoteiq roundup](https://myquoteiq.com/?p=16932)
2. **Constant changes, bugs and lag** (Housecall Pro). Trustpilot reviewers complain about changes that hurt performance and about the new scheduling system. Software Advice lists lag and bugs as the top drawback. [Trustpilot](https://www.trustpilot.com/review/housecallpro.com?page=2), [Software Advice](https://www.softwareadvice.com/bpm/housecall-profile/reviews/)
3. **Sales and billing tactics** (Housecall Pro). A Capterra reviewer accused the sales team of taking money in a "sneaky" way. *Thin.* [Capterra](https://www.capterra.com/p/140363/housecall-pro/reviews)
4. **Limited customisation** (Jobber). Listed by G2 as a common complaint. [G2](https://g2.com/products/jobber/reviews?page=1)
5. **Needing several tools** (category-wide). Bolt-ons such as ResponsiBid exist because the main CRMs don't quote or canvass well enough. *Inferred from the market, not from reviews.*

Not found: reviews for RevDek, and any Reddit threads (none surfaced in search).

### 5. The gap

**A Canadian-first back office for exterior cleaning crews.** The evidence:

- The trade-specific tools (QuoteIQ, RevDek) are US-priced and US-built. None advertises Canadian payroll (CPP, EI, provincial tax) or HST-aware books. *Unverified for Jobber, which is Canadian; check its Canada payroll offer before claiming this.*
- Crews pay per user and for extras (complaint 1). Squall bundles payroll, bookkeeping and canvassing, which teams otherwise buy separately.
- No one else ties canvassing door-knocks to revenue per QR code or sign.

The gap only holds if payroll is finished and correct for each province you sell in. Today it is PEI-only and unverified.

### 6. The threat

- **Jobber** could copy fastest. It is Canadian, has the money, and already has payroll partnerships in the US. If it ships Canadian payroll, the gap closes for Jobber users.
- **QuoteIQ** already has canvassing and the lowest entry price. It would win any "cheapest exterior cleaning CRM" fight.
- **Defence:** own the Maritime and Canadian washing niche through relationships and case studies before either notices, and make leaving expensive (a year of books and payroll history in Squall).

## Pricing

Competitor prices are from `competitors.md` (mostly USD from third-party sources; RevDek from the founder). Check them before quoting.

### Currency: CAD or USD, by the customer's country

- Canadian businesses pay in **CAD**. US businesses pay in **USD**. Use the same price numbers in both.
- In USD, the prices are still well under Jobber ($199+ for 5 users), RevDek ($199) and Housecall Pro ($189).
- Using the same numbers keeps the price page simple, so there are no exchange-rate edits each month.
- Your margin is higher on US customers, which helps cover US sales-tax work.
- **Don't take US customers until the app handles USD invoices and US sales tax for *their* customers.** Today it is set up for Canada only.
- Code impact: `src/server/integrations/billing/index.ts` uses one `STRIPE_BILLING_PRICE_ID`. Give each Stripe Price `currency_options` (CAD and USD), or add one price ID per tier and currency, and choose by the business's country.

### Your proposal vs the market

| Tier | Your proposal | Nearest competitor |
|---|---|---|
| Solo, 1 user | $30 | QuoteIQ $29.99, Jobber Core $49, RevDek $99 |
| Up to 5 users | $50 | RevDek $199, Housecall Pro $189, Jobber about $199-$299 |
| Up to 15 users | $100 | Jobber about $399-$499 |

Your prices are at the bottom of the market. The board's warning: if price is the main pitch, you are "the cheap one". The cheap one attracts the least loyal buyers, and a $200 budget can't win a price war against QuoteIQ.

### Recommendation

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

### Founding offer (first 20 businesses)

- **$49/mo for any tier, locked for as long as they stay subscribed**, in exchange for weekly feedback for the first month and a case study with real numbers.
- This is the board's "3 to 5 outside businesses" condition, sold rather than given away.
- The cap of 20 is real: close it once 20 are signed.

### What to test before you commit

Two ways: run `/founder-consumer` (100 simulated buyers), or, better, ask 10 real washing owners the four price questions. At what price is it too cheap to trust? A bargain? Getting expensive? Too expensive?

## The offer

### One-sentence pitch
**Squall runs a Canadian exterior cleaning crew end to end: quotes, jobs, recurring plans, door-knocking, CPP/EI payroll and HST-ready books in one app, for less than Jobber alone.**

### The stack (benefits buyers feel, with the feature behind each)

| Buyer problem | What Squall does |
|---|---|
| "I pay for 3 to 5 tools" | One login: CRM, payroll, bookkeeping, SMS inbox and canvassing. |
| "Payroll every two weeks takes my Sunday" | CPP, EI and tax worked out, pay stubs, remittance tracking, T4 data. *(Only claim this once CRA rates are verified. Until then, PEI only.)* |
| "My accountant bills me to sort my books" | Double-entry books fill themselves from invoices, payments, expenses and payroll. Export the file for your accountant. |
| "Reps knock doors but I can't see what it earns" | Canvassing map, door logging, leaderboard, and revenue per QR code or sign. |
| "Customers forget to rebook" | Recurring service plans with e-signed agreements, plus automatic reminders. |
| "Card fees eat my margin" | Payments go to *your* Stripe account. Squall adds no fee. |
| "New hires take weeks to get going" | Onboarding: agreements, training checklist, and a My day screen showing pay per house. |

### Perks (cheap for you, valuable to them)

1. **Free done-for-you move** from Jobber, RevDek or spreadsheets: you import their customers, plans and price book. This is the board's top condition.
2. **A 30-minute setup call** in week 1, so they finish with their first quote sent and their first invoice paid.
3. **Text the founder.** A real operator answers, not a call centre. This is your edge over funded rivals, so limit it to business hours.
4. **Built by a working washing company.** Every feature runs Ross' Washes daily.
5. **Referral:** one free month for both businesses.
6. **Price lock** for founding members.

### Guarantee (one you can afford)
**60-day money-back guarantee.** If Squall doesn't save the owner time in the first 60 days, refund every dollar and export all their data.
Don't promise to cover CRA penalties. That risk is too large for a one-person company.

### Bonuses to add later, not now
Pricing calculator for house washes and roofs; a season-start text blast template; a door-knocking script library.

### Urgency (honest only)
Founding pricing closes at 20 businesses, or on 1 March 2027 before the spring season, whichever comes first. Both limits are real.

### How to beat the competitors

1. **Go narrow.** Canadian exterior cleaners first: Maritimes, then Ontario and BC. Don't pitch US, vending or other trades until 30 businesses pay.
2. **Win on Canada.** Payroll and books are the gap (competitors.md section 5). Finish payroll for the provinces you sell in, and verify it against CRA's PDOC calculator.
3. **Win on trust.** Fix the four trust gaps first: email verification, a live Stripe charge, live SMS, CRA rates.
4. **Win on service.** Free migration and texting the founder. Jobber and Housecall Pro can't match that at your price.
5. **Distribution on $200:** pressure-washing and window-cleaning Facebook groups and forums (post real numbers from Ross' Washes, not ads); direct messages to Maritime washing companies found on Google Maps; short screen-recorded demos on YouTube and TikTok; and spend the $200 on a few local trade meetups or boosting one case-study post.
6. **Make leaving costly the honest way.** A year of books and payroll history lives in Squall. Keep export open so trust stays high.

## Not done yet

- The buyer panel: run /founder-consumer
- The numbers: run /founder-cfo
- Marketing: run /founder-marketing
- Brand: run /founder-brand
- Operations: run /founder-ops
- Launch plan: run /founder-launch

_The panel is simulated buyers and the numbers are projections from your inputs. Confirm demand with real customers and costs with real quotes before you spend. Not financial, legal or tax advice._
