# Squall · Business plan

**Verdict: Profitable**

- ✓ Each paying business-month earns $46.94 before fixed costs (96% contribution).
- ✓ Year 1 operating profit: $7,121.
- ✓ Break-even is 1 paying business-months a day against a capacity of 50.

| key number | |
| --- | ---: |
| Price | $49.00 a paying business-month |
| Profit margin at plan | 95% per paying business-month |
| Break-even | 1 paying business-months a day |
| Year 1 operating profit | $7,121 |
| Startup spend | $378 |
| Cash needed before it pays for itself | $378 |
| Startup money earned back | month 4 |

## The idea

- What it is: an all-in-one operating system (CRM plus back office) for small home-service businesses. Leads, customers, estimates, jobs, scheduling, recurring service plans, door-to-door canvassing map, two-way SMS inbox, team, Canadian payroll, invoicing, card payments, built-in bookkeeping, reports and automations, on one database. Installable web app (PWA) for field crews. Optional vending/kiosk module.
- Who it is for: owner-operators of small home-service businesses, 1 to 15 people. The founder answered "all of the above": exterior cleaners (pressure washing, windows, gutters, soft wash) in Canada and the US, other home services (lawn, cleaning, HVAC and similar), and vending operators. Built first for, and used by, the founder's own exterior cleaning business in Prince Edward Island (owner plus about 5 crew).
- What it sells, at what price: a monthly SaaS subscription with a 14-day free trial, paid through Stripe. Proposed tiers: Solo (1 user) $30/month, Team (up to 5 users) $50/month, Crew (up to 15 users) $100/month. Currency not yet stated (the app is built in CAD).
- Where and how: online, self-serve sign-up at the app's login page. Hosted on Cloudflare (Workers and R2) with a Neon Postgres database. Customers would find it through the founder's own marketing (channels not decided).
- Budget and constraints: about $200 total marketing budget and a few hours a week, run alongside the founder's exterior cleaning business. Goal at 12 months: side income, about 20 to 50 paying businesses covering costs plus some profit. Solo founder building the product with AI coding help.
- Product state (from the repo, December 2026): open sign-up and subscription billing are built but tested only against simulated Stripe. Known gaps: no email verification on sign-up, payroll rules loaded for PEI only and official CRA rates not yet entered, SMS through Quo (OpenPhone) only and not verified live, no native mobile app, no QuickBooks sync, no route optimisation, automations limited to five fixed recipes, Canada-only tax set-up (no USD or US sales tax), English only. Owner decision: no AI features in the app.

## Summary

**Verdict: Profitable on paper.** Each paying business leaves **$46.94 of $49** (96%). Fixed costs are **$9 a month** (Neon free database), so **1 customer** breaks even. Year 1 operating profit is **$7,121** if the ramp reaches 24 businesses. The weak point is that ramp: it's an estimate, and no buyer test has run yet. At half the sign-ups, year 1 profit is $3,507. Your time isn't counted.

Squall is an all-in-one app for small home-service crews: jobs, recurring plans, canvassing, SMS, Canadian payroll and built-in books. Its strongest market is Canadian exterior cleaning owners with 2 to 15 crew.

- **Board:** 2 FUND IF, 1 PASS, average 3.7/10. All three agree on the problems: too broad, trust gaps (email verification, live Stripe, live SMS, CRA rates), no outside proof. They disagree on the blocker. Monopoly says distribution; Offers and Product say focus and trust.
- **Competitors:** $29.99 (QuoteIQ) to $99 (RevDek) for one user; $189 to $299 for 5 users (Housecall Pro, RevDek $199, Jobber). Nobody found bundles Canadian payroll and books. Jobber, a Canadian company, is the fastest possible copier.
- **Price (draft):** Solo $39, Crew $89 (5 users), Company $169 (15 users), same numbers in CAD for Canada and USD for the US. Founding offer: $49/mo, any tier, locked, first 20 businesses.
- **Biggest risk:** a payroll mistake at a stranger's business. Fix: verify CRA rates against PDOC, and sell payroll only in the provinces that are loaded.
- **Needed to start:** **$378** cash (marketing $200, Apple $143.75, Google $34.50). Earned back in month 4. Skip the app stores and it drops to $200.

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

Research dates 2026-12-04 and 2026-12-05. Public sources only. Most prices come from third-party roundups that often disagree (several are written by rival vendors). Check each vendor's own pricing page before quoting a number. Prices are USD unless marked.

### 1. The table (by niche, most direct first)

#### Exterior cleaning (pressure washing, windows, gutters, soft wash)

| Name | Entry (1 user) | ~5 users | Notes | Source |
|---|---|---|---|---|
| RevDek | $99/mo | $199/mo | Built for washing, windows, lawn. iPhone app. Your current tool. | founder, Dec 2026; [revdek.ai](https://revdek.ai/) |
| QuoteIQ | $29.99/mo | $99.99+ (+$25/user) | Canvassing map on every plan, AI, financing. | [QuoteIQ 2026 plans](https://intercom.help/quoteiq/en/articles/16152075-quoteiq-pricing-plans-2026) |
| Jobber | $49/mo (~$29 annual) | about $199-$299 | Market leader, Canadian company. Capterra 4.6 (1,456 reviews). | [costbench](https://costbench.com/software/field-service-management/jobber/), [Capterra](https://www.capterra.com/p/127994/Jobber/reviews/) |
| Housecall Pro | $79/mo | $189 | US-focused. Capterra 4.7, Trustpilot 2.9 (583 reviews). | [swivl](https://swivl.tech/blog/housecall-pro-pricing), [Trustpilot](https://www.trustpilot.com/review/www.housecallpro.com) |
| GorillaDesk | $49/mo | unlimited admins | Routing up to 25 stops. | [servicebusinessacademy](https://servicebusinessacademy.org/industries/pressure-washing/) |
| Workiz | ~$65/mo | not checked | Call tracking. | [whichservicesoftware](https://whichservicesoftware.com/pressure-washing-software/) |
| ResponsiBid | $179-$225/mo | n/a | Quoting add-on used beside Jobber or Housecall Pro. | [servicepro](https://servicepro.co/blog/pressure-washing-software) |

#### Lawn care and landscaping

| Name | Price | Notes | Source |
|---|---|---|---|
| Yardbook | **Free** Starter; Business $34.99/mo | The free floor for solo lawn operators. | [cleansavannah](https://www.cleansavannah.com/post/best-lawn-care-invoicing-software-2026), [skillmammoth](https://skillmammoth.com/blog/best-crm-for-lawn-care) |
| Service Autopilot | $49-$75 entry up to $225-$499, plus a sign-up fee | Routing strength; support complaints. Capterra 4.1 (139), G2 3.7 (21). | [servicebusinessacademy](https://servicebusinessacademy.org/top-10-landscaping-softwares-companies-2026/), [Capterra](https://www.capterra.com/p/122075/Service-Autopilot/reviews/) |
| Jobber | as above | Very strong in lawn. | as above |
| LMN | ~$297/mo for 1 office + 5 crew, ~$847 onboarding | Estimating-heavy, for bigger crews. | [pilotsuite](https://pilotsuite.co/articles/best-landscaping-business-software) |
| Aspire | quote-based, about $400-$1,000+/mo | Large commercial landscapers. | [arrivy](https://www.arrivy.com/blog/best-software-for-landscaping-businesses/) |

#### Residential cleaning (maid services)

| Name | Price | Notes | Source |
|---|---|---|---|
| ZenMaid | $19 + $4/user to $49 + $24/user per month; SMS extra; Starter capped at 40 appointments a month | Capterra 4.7 (205). Complaints: speed, glitches, weak mobile. | [bizzly](https://www.bizzly.net/guides/zenmaid-alternatives), [Capterra](https://www.capterra.com/p/133875/ZenMaid-Software/reviews/) |
| BookingKoala | $27 / $57 / $197, no per-user fee | Booking plus website builder. | [costbench](https://costbench.com/software/cleaning-service-software/bookingkoala/) |
| Launch27 | $75 / $150 / $299 | Online booking. | [servicebusinessacademy](https://servicebusinessacademy.org/top-10-best-launch27-alternatives-2026/) |
| Jobber, Housecall Pro | as above | General tools many cleaners use. | as above |

#### HVAC

| Name | Price | Notes | Source |
|---|---|---|---|
| ServiceTitan | $245-$398 per technician per month, 12-month contract, $5k-$50k setup (estimates) | "Usually not under 15 technicians." | [runacall](https://www.runacall.com/learn/articles/hvac-software-pricing-2026-real-costs-for-7-platforms), [pilotsuite](https://pilotsuite.co/articles/best-hvac-software-small-contractors) |
| FieldEdge | about $100-$125 per user per month | 5-15 tech shops on QuickBooks Desktop. | [pilotsuite](https://pilotsuite.co/articles/best-hvac-software-small-contractors) |
| FieldPulse | $49-$115 per user (conflicting; quote-based) | Seat-based. | [fervorstudio](https://fervorstudio.ca/news/best-hvac-software/) |
| Jobber, Housecall Pro | as above | The usual small-shop pick. | as above |

#### Vending

| Name | Price | Notes | Source |
|---|---|---|---|
| Cantaloupe (Seed) | about $10-$40 per machine per month + $200-$500 hardware + 2-4% card fees | Card readers, telemetry, routes. | [wifitalents](https://wifitalents.com/best/vending-machine-management-software/) |
| Nayax | about $10-$25 per machine per month + hardware + 2-3.5% | Same model. | [wifitalents](https://wifitalents.com/best/vending-machine-management-software/) |
| Parlevel | about $12-$60 per machine per month + telemetry hardware | "Less favorable for very small fleets." | [gitnux](https://gitnux.org/best/vending-route-management-software/) |
| VendSoft | flat $29-$99/mo for up to 50-500 machines (sources conflict: $99-$199) | The small-operator option. | [gitnux](https://gitnux.org/best/vending-route-management-software/), [wifitalents](https://wifitalents.com/best/vending-machines-software/) |

All vending figures come from aggregator sites; no vendor price list was found.

#### Substitutes (every niche)
Spreadsheets, Google Calendar, Wave or QuickBooks, Quo/OpenPhone, paper. **Payroll is usually a separate service:** Wagepoint, Gusto, or QuickBooks Payroll.

### 2. Price range by niche (small team)

| Niche | Lowest | Middle | Highest | Your Crew tier ($89, 5 users) |
|---|---|---|---|---|
| Exterior cleaning | $29.99 (QuoteIQ, 1 user) | ~$190-$199 for 5 users (Housecall Pro, RevDek, Jobber) | $299 (Jobber) | **Under half** |
| Lawn | $0 (Yardbook) | ~$125-$199 (Service Autopilot, Jobber) | ~$297+ (LMN) | Below middle, but loses on price to Yardbook |
| Cleaning | $27 (BookingKoala) | ~$57-$150 | $299 (Launch27) | Middle |
| HVAC | ~$49/user (FieldPulse) | ~$500-$625 for 5 (FieldEdge) | $1,200+ for 5 (ServiceTitan) | Far below, but missing HVAC features |
| Vending | per machine: $10-$40 + hardware | | | Different model; not comparable |

### 3. Positioning map

Axes: **does it run the whole back office (payroll + books)?** vs **price for a 5-person team**.

```
                  runs payroll + books in the app
                              |
                              |   Squall ($89)   <- alone in this corner
                              |
  ----------------------------+---------------------------- price
   ServiceTitan  LMN          |   RevDek   Jobber   QuoteIQ
   FieldEdge  Aspire          |   Housecall  ZenMaid  BookingKoala
                              |   Service Autopilot   Yardbook (free)
                              |
                  CRM only (payroll and books are a separate tool)
        expensive                                         cheap
```

### 4. What their customers complain about (ranked)

1. **Per-user pricing and price rises.** Jobber: a Capterra reviewer called a $40/month rise "a little steep" ([Capterra](https://www.capterra.com/p/127994/Jobber/reviews/?page=8)). Per-user fees also show up at ZenMaid, FieldEdge, FieldPulse and ServiceTitan. *Primary reviews are thin; the theme rests mostly on the pricing structures.*
2. **Bugs, lag and changes nobody asked for.** Housecall Pro on Trustpilot and Software Advice ([Trustpilot](https://www.trustpilot.com/review/housecallpro.com?page=2), [Software Advice](https://www.softwareadvice.com/bpm/housecall-profile/reviews/)). ZenMaid: "slow and glitchy performance" and calendar items "reappearing randomly" ([G2](https://www.g2.com/products/zenmaid-software), [Capterra](https://www.capterra.com/p/133875/ZenMaid-Software/reviews/)).
3. **Poor support.** Service Autopilot: SelectHub lists "unresponsive or poor customer service" ([SelectHub](https://www.selecthub.com/p/field-service-software/service-autopilot/)). A G2 reviewer warns new users to expect limited help ([G2](https://g2.com/products/service-autopilot/reviews?page=3)).
4. **Weak mobile for field staff.** ZenMaid ([G2](https://www.g2.com/products/zenmaid-software)). *Thin.*
5. **Setup fees and contracts.** LMN (~$847 onboarding), ServiceTitan ($5k-$50k, 12 months), Service Autopilot (sign-up fee). *From pricing pages and roundups, not reviews.*
6. **Too small for the big vending suites.** Parlevel "less favorable for very small fleets" ([gitnux](https://gitnux.org/best/vending-route-management-software/)). *Thin.*

Not found: RevDek reviews, Cantaloupe reviews, Reddit threads.

### 5. The gap

**Canadian payroll and books, built in, for crews with hourly employees.** Now confirmed for the market leader: Jobber's payroll is a Gusto integration that only **U.S.** customers can use, on the Connect and Grow plans, and it doesn't handle salary or commission pay ([Jobber + Gusto announcement](https://prnewswire.com/news-releases/jobber-partners-with-gusto-to-speed-up-and-simplify-payroll-for-home-service-businesses-301932243.html), [Gusto support](https://support.gusto.com/article/230913112019060/integrate-with-jobber)). No other tool in any niche advertised Canadian payroll (CPP/EI) inside the CRM.

**Which niches the gap matters in:**

| Niche | Fit | Why |
|---|---|---|
| **Exterior cleaning** | **Best** | Seasonal hourly crews plus door-knocking reps. Squall's canvassing, commission and plans fit. You know this trade. |
| **Residential cleaning** | **Strong second** | Many hourly cleaners, so payroll pain is high. Cleaning tools are cheap but none run payroll. Squall would need a booking page as good as BookingKoala's. |
| **Lawn care** | Good | Hourly crews and recurring routes. Free Yardbook takes the solo end, so sell Crew, not Solo. Route optimisation is missing (KNOWN_ISSUES). |
| **HVAC** | **Poor: skip** | Needs equipment history, flat-rate price books, financing and maintenance agreements. Squall would be a toy next to FieldEdge. |
| **Vending** | Separate, small | Operators pay per machine for card readers and telemetry. Squall only imports CSVs. Only an edge for someone who runs both a service business and machines. |

### 6. The threat

- **Jobber** could copy fastest. It is Canadian, has the money and already integrates payroll in the US. If it adds Canadian payroll (with Wagepoint, for example), the gap closes for its users. No sign of that was found this session.
- **QuoteIQ** wins any price fight in exterior cleaning, and its canvassing map overlaps with yours.
- **Yardbook** is free, so the solo lawn market is lost on price.
- **Defence:** get Canadian washing and cleaning crews on board first, with case studies, free migration and texting the founder. Keep a year of their books and payroll in Squall, with an open export so they trust it.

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

## The numbers

**How to read this file:** the tool counts in days. Here one "day" means one month, and the volume is the number of paying businesses. Prices are CAD, before tax.

- **Margin:** each paying business leaves **$46.94 of $49** (96%) after Stripe fees. At 30 businesses, the profit margin is **95%**. Software costs almost nothing to serve: fixed costs are **$9 a month** (Neon and R2 free plans, Cloudflare Workers $6.90, domain $2.08), so **1 paying business** covers them.
- **Line to watch: how many businesses sign up (the ramp), not costs.** Half the ramp drops year 1 profit from **$7,121 to $3,507**. Raising unit costs 15% changes almost nothing (under $50 less).
- **Cash needed:** **$378** (marketing $200, Apple $143.75, Google $34.50). Earned back in **month 4**.
- **Three ways to improve the result:**
  1. Charge list price after the founding 20. At $79 a month, year 1 profit goes from **$7,121 to $11,741** (same ramp).
  2. Skip the app stores in year 1. The app already installs from the browser (PWA). That saves **$178** of startup, and Apple may reject a web wrapper anyway.
  3. Sell annual plans. Each annual sale is one Stripe fee instead of 12 fixed $0.30 charges, and you get the cash up front. *(Small gain, under $4 a customer a year.)*
- **What this model leaves out:** your time. At 24 businesses you're answering support, moving data in and fixing payroll questions. If that is 5 hours a week, year 1 profit works out to about $27 an hour *(based on the base case)*. Add tax on the profit as income.
- **Board conditions about money:** cost and cash are met: tiny fixed costs and $378 cash. **Not met:** acquisition cost and churn are still unknown. The ramp is an estimate and has no evidence behind it yet.
- **Tax:** below CA$30,000 in sales over four quarters, Squall is a small supplier and doesn't have to charge GST/HST. You can register voluntarily. Ask an accountant before money moves. This is not financial, tax or legal advice.
- **Database:** Neon free plan instead of Supabase Pro saves about $34.50 a month. It sleeps after 5 minutes idle (about a 1-second wake-up) and never locks you out. Free plans have no real backups, so run your own scheduled `pg_dump`. Moving to Neon Launch (pay as you go) costs cents to a few dollars a month at this size *(estimate)*.
- **Hosting warning:** the app is set up for Vercel (`vercel.json` crons). Vercel's free Hobby plan doesn't allow commercial use. Cloudflare needs the OpenNext adapter, and the crons have to move to Cloudflare Cron Triggers. That is a code change to test before launch.

## Unit economics: Squall (CRM subscriptions; 'per day' in this tool means per month: days_per_month is 1, and volume counts paying businesses)

Every number below comes from the input file. Nothing is looked up or guessed.

### One paying business-month

| line | per paying business-month |
| --- | ---: |
| Price | $49.00 |
| Stripe card fee 2.9% + $0.30 on $49 (estimate from public rate) | -$1.72 |
| Stripe Billing 0.7% on $49 | -$0.34 |
| **Contribution** (what each paying business-month leaves to pay the fixed costs) | **$46.94** (96%) |

### The margin that matters

Fixed costs: $9 a month (Neon Postgres, free plan (1 GB, 100 compute-hours a month) $0, Cloudflare R2 file storage, free tier (estimate) $0, Cloudflare Workers Paid, US$5 (about CA$6.90; estimate) $7, Domain, CA$25 a year $2, Resend email, free tier (3,000 emails a month) $0).

- **Break-even: 1 paying business-months a day.** Below that you lose money every month.
- **Profit margin at your plan** (30 a day): **95%** of every sale, after every cost.
- Capacity: 50 a day.

### Year 1, month by month

| month | paying business-months a day | revenue | profit | cumulative (after $378 startup) |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | $49 | $38 | -$340 |
| 2 | 2 | $98 | $85 | -$255 |
| 3 | 4 | $196 | $179 | -$77 |
| 4 | 7 | $343 | $320 | $243 |
| 5 | 10 | $490 | $460 | $703 |
| 6 | 13 | $637 | $601 | $1,305 |
| 7 | 15 | $735 | $695 | $2,000 |
| 8 | 17 | $833 | $789 | $2,789 |
| 9 | 19 | $931 | $883 | $3,672 |
| 10 | 20 | $980 | $930 | $4,601 |
| 11 | 22 | $1,078 | $1,024 | $5,625 |
| 12 | 24 | $1,176 | $1,118 | $6,743 |

- **Year 1 operating profit: $7,121** on $7,546 of revenue.
- After the $378 startup spend: $6,743.
- Startup money earned back: month 4.
- Cash you need before it pays for itself: **$378**.

### What if

| scenario | margin at plan | break-even a day | year 1 profit |
| --- | ---: | ---: | ---: |
| Base plan | 95% | 1 | $7,121 |
| Price -10% | 95% | 1 | $6,366 |
| Volume -20% | 95% | 1 | $5,675 |
| Unit costs +15% | 95% | 1 | $7,073 |

No red flags in these numbers. They are only as good as the inputs: check every cost against a real quote.

## Not done yet

- The buyer panel: run /founder-consumer
- Marketing: run /founder-marketing
- Brand: run /founder-brand
- Operations: run /founder-ops
- Launch plan: run /founder-launch

_The panel is simulated buyers and the numbers are projections from your inputs. Confirm demand with real customers and costs with real quotes before you spend. Not financial, legal or tax advice._
