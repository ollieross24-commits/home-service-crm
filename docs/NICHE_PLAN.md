# Niche plan: holiday & permanent lighting, trash bin cleaning, car detailing

Status: **Draft — awaiting owner review** · Last updated: 2026-12-04

## 1. Why

Squall is sold as a subscription (14-day trial, Stripe Billing, Stripe Connect for each business's own payments — see `BILLING_AND_FORMS.md`). General field-service CRMs (Jobber, Housecall Pro) serve these three trades poorly, and none of them has a clear leader:

| Niche | Who buys | What general CRMs miss |
|---|---|---|
| Holiday & permanent lighting | Lighting installers, and window/gutter cleaners adding lights for winter | Paired install/takedown jobs, light inventory per customer, roofline quoting by the foot, permanent-light warranties and controllers |
| Trash bin cleaning | Owner-operators running a truck or trailer route | Scheduling by the street's garbage day, tiny-ticket subscriptions with auto-billing, "bins weren't out" skips |
| Car detailing (mobile and shop) | Mobile detailers, detail shops, ceramic coating installers | Vehicle records and size-based pricing, damage check-in, coating warranties that need yearly inspections |

Car detailing has dedicated competitors (Urable, Mobile Tech RX). Squall's edge there is the all-in-one: bookkeeping, Canadian payroll, canvassing and marketing in the same app.

Success: a business in each niche can sign up, pick its trade, and run its first week without custom setup, and the features below are the reason it chooses Squall over a general CRM.

## 2. What every niche already gets

These exist today and need no new work, only niche-specific starting data:

- Leads pipeline, quote forms on their website, door-knocking map and territories
- Estimates with optional items, e-signature, public links
- Jobs, calendar, crews, checklists, before/after photos
- Recurring service plans with agreements and auto-renew
- Invoicing, card payments through their own Stripe, card on file
- Inbox (SMS/email), automations, campaigns, review requests, referrals
- Expenses, built-in bookkeeping, HST, payroll, profit reports

## 3. How a niche plugs in

The app already has business kinds in `src/lib/industries.ts` (`exterior_cleaning`, `vending`). Vending is a separate kind because it has no jobs. These three niches all run on jobs and scheduling, so they should be **trade packs inside a service business**, not separate kinds:

- A business picks one or more trades at sign-up (or later in Settings). A window cleaner can switch on Lighting for winter.
- A trade pack switches on its own screens and records, and seeds its starting data: price-book items, checklists, lead stages, automations, first-week checklist.
- Wording follows the trade where it matters (e.g. "Vehicle" on detailing jobs, "Bins" on bin plans).

Each niche also needs, for selling:

- A landing page aimed at its searches ("holiday lighting software", "permanent lights CRM", "trash bin cleaning software", "mobile detailing app").
- Sign-up that asks the trade first and shapes the trial around it.
- Demo data for that trade, so the trial isn't empty.

## 4. Holiday & permanent lighting

### Seasonal lights (rent each year: install, then take down)

| Feature | What it does | How the business benefits |
|---|---|---|
| Roofline quote builder | Measure each run (eaves, peaks, ridges) in feet, plus trees by height and wrap, bushes and wreaths; price per foot by product (C9, mini lights, LED) | Quote in the driveway in minutes and close on the spot |
| Photo mockup | Draw the lights on a photo of the house inside the quote | Customers buy what they can see; higher close rate |
| Install + takedown pairing | Accepting the quote creates both jobs: install in the chosen window, takedown in January | No forgotten takedowns; January is planned before December starts |
| Customer light inventory | Per customer: strands, clips, lengths per run, who owns them, storage bin label and shelf, QR label on the bin | Next year's install is faster and nothing gets lost in storage |
| Season capacity planner | Install slots per crew per day against what's sold; booking cutoff date on quote forms | Never oversell the season; know when to stop selling or hire |
| Pre-sell next season | At takedown, send next year's agreement with an early-booking discount; renews as a yearly service plan | Revenue for next season is booked before the season begins |
| Service calls ("strand out") | Customer reports an outage from a text link or QR code; free-within-season calls tracked separately | Fast fixes, fewer phone calls, clear cost of warranty work |
| Company light stock | Stock of lights and parts with reorder points (reuse the vending stock ledger) | Know what to order before the rush |

### Permanent lights (sold once: LED track under the roofline, controlled from an app)

| Feature | What it does | How the business benefits |
|---|---|---|
| Product line catalog | Brands and products (Trimlight, Gemstone, JellyFish, Oelo, …) with dealer cost per foot, controllers and power supplies | Accurate quotes and real margin per job |
| Seasonal vs permanent on one quote | Good/better/best: rent seasonal this year vs buy permanent, with a 3-year cost comparison | Turns seasonal renters into permanent sales |
| Install record | Zones, controller model and serial, power supply locations, which app account the homeowner uses, saved patterns | Any tech can handle a service call without guessing |
| Homeowner handoff sheet | Printable/linked sheet: how to use the app, zones, warranty terms, who to call | Professional finish, fewer "how do I" calls |
| Warranty tracking | Warranty expiry per component; claims logged against the brand | Claims get paid; no free work past warranty |
| Financing link | Link to the business's financing provider on the quote | Bigger tickets close more often |
| Yearly check-up plan | Optional service plan for a yearly inspection and pattern refresh | Recurring revenue from one-time sales |
| Upgrade campaign | Ready-made segment: seasonal customers without permanent lights; summer pre-sale campaign | Fills the off-season with permanent installs |

Not storing: Wi-Fi passwords or the homeowner's app password. Record which account is used, never its secrets.

### Commercial
Storefronts, HOAs and towns: several sites under one account, one contract, install and takedown per site.

## 5. Trash bin cleaning

| Feature | What it does | How the business benefits |
|---|---|---|
| Garbage-day scheduling | Each address stores its pickup day and recycling week (A/B); cleans are scheduled for pickup day, after the truck | Bins are empty when the crew arrives; routes are grouped by day |
| Per-bin subscriptions | Plans by number of bins and frequency (monthly, every 2 months, quarterly, one-time); price per extra bin | Simple pricing customers understand |
| Automatic card billing | Charge the card on file each visit or each month; retry failed cards and text the customer | No invoices to chase on a $15 job |
| Self-serve sign-up | Website form checks the address is in the service area, shows the next clean date from the pickup day, takes the card | Sells 24/7 with no quoting |
| "Bins out" reminders | Text the night before or the morning of | Fewer wasted stops |
| Skip with photo | One tap marks "bins not out" with a photo; skip policy per business (charge, credit or reschedule) | Disputes settled by the photo |
| Fast route mode | 50–100 stops a day: one tap to complete with a photo, next stop opens automatically | Higher stops per hour |
| Wastewater log | Log where and when dirty water was dumped | Meets municipal rules if inspected |
| Street density map | Map of customers by pickup day; neighbour discount and door-hanger campaigns (reuse canvassing) | Denser routes, cheaper customer growth |
| Add-ons | Pad cleaning, deodorizer, bin liners | Higher revenue per stop |
| Apartments & HOAs | One account with many bins or dumpster pads, one monthly invoice | Bigger accounts on the same route |
| Route reports | Stops per hour, revenue per route day, churn per month | Know which days and streets make money |

## 6. Car detailing

| Feature | What it does | How the business benefits |
|---|---|---|
| Vehicle records | Per customer: year, make, model, colour, plate, size class (car, SUV, truck, van) | Repeat customers re-book in one tap |
| Size and condition pricing | Packages price by size class; surcharges for pet hair, heavy stains, sand | Quotes that cover the real work |
| Packages and add-ons | Good/better/best packages with add-ons; online booking with a vehicle picker and deposit | Bigger tickets; fewer no-shows |
| Damage check-in | Walk-around photos and damage marks on a car diagram at arrival; customer signs | Protection from "you scratched my car" claims |
| Mobile logistics | Water and power available? Garage or driveway? Travel fee by distance; drive-time buffer between jobs | No wasted trips; travel is paid for |
| Weather reschedule | Rain day: text every affected customer with new times | One message instead of twenty calls |
| Ceramic coating & PPF warranties | Certificate with product, layers, install date; yearly inspection reminders the warranty requires | High-margin repeat visits; warranty claims hold up |
| Maintenance memberships | Weekly, biweekly or monthly wash plans per vehicle, billed automatically | Steady income between big details |
| Fleet & dealership accounts | Many vehicles under one account, by unit or stock number, one monthly invoice | Large accounts with predictable work |
| Photo gallery to review | Before/after gallery sent with the review request and ready for social posts | More reviews and free marketing |

## 7. Order

1. **Trade-pack foundation**: trade selection at sign-up and in Settings, per-trade starting data, per-trade screens switched on, wording changes. Needed by all three.
2. **Holiday & permanent lighting.** Largest ticket, and existing window/gutter customers can add it for winter. Seasonal first (install/takedown pairing, inventory, quote builder), then permanent.
3. **Trash bin cleaning.** Mostly reuses service plans and auto-billing; the new work is garbage-day scheduling, skips and route mode.
4. **Car detailing.** Most new records (vehicles, check-in); the most competition, so build last.
5. Landing page and demo data for each niche as it ships.

Each step gets its own design and plan before it is built.

## 8. Open questions

- Pricing: one subscription for every trade, or a higher tier for some (e.g. permanent lighting)?
- Lighting season is Oct–Jan. Ship seasonal lighting before next September to sell for the 2027 season?
- Photo mockup: drawing on a photo is the most complex lighting feature. Launch without it and add it later?
- Detailing: mobile only, shop only, or both from the start?
