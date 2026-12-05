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
- Sign-up that asks the trade first and shapes the trial around it (see 3.1).
- Demo data for that trade, so the trial isn't empty.

### 3.1 Onboarding: one business name, many services

Every new trade is added to sign-up as it ships. One business name can offer any mix of trades on one subscription.

**Today**: sign-up (`src/app/(onboard)/setup/setup-forms.tsx`) asks one question, "Service business" or "Vending & kiosks" (pick one), then a list of services (window cleaning, pressure washing, … Christmas lights).

**Planned sign-up steps:**

1. **What do you do?** Pick every trade that applies, as cards with a picture each:
   - Exterior cleaning (windows, pressure washing, gutters, soft wash, roofs, solar panels)
   - Holiday & permanent lighting
   - Trash bin cleaning
   - Car detailing
   - Vending & kiosks
2. **Which services?** One list, grouped under each picked trade, with the common ones ticked. These become the price book.
3. **A short question per trade**, only for trades picked:
   - Lighting: seasonal, permanent, or both? Which permanent brands do you sell?
   - Trash bins: which town or area do you serve? Import its pickup schedule now, or later.
   - Car detailing: mobile, shop, or both?
4. Team size, goal, business name, address (as today).
5. **Your setup**: a summary of what they get for each trade (price book, screens, checklists, automations), then create the account.

**What picking a trade does:**

- Switches on that trade's screens and menu items (e.g. Lighting mockups, Bin routes, Vehicles).
- Seeds its starting data: services and prices, checklists, lead stages, automations, demo data.
- Adds its steps to the first-week checklist, mixed with the goal steps (five steps at most, as today). For example: lighting "Set your price per foot" and "Measure your first house"; bins "Import your area's pickup schedule"; detailing "Set package prices by vehicle size".
- The home screen leads with the busiest trade's work (e.g. the restock board for vending-only, today's route for bins-only, the dashboard for a mix).

**Later, in Settings → Services & trades**: switch trades on or off at any time. Switching one on seeds its data once (like `seedVendingServices` today). Switching one off hides its screens; nothing is deleted, and switching it back on brings everything back.

### 3.2 More than one business name: secondary plan

- The subscription covers **one business name with any number of trades**.
- **Each extra business name** (a separate brand, with its own customers, price book, invoices, books and HST number) costs a **secondary plan**, billed on the owner's existing subscription as an add-on, so there is one bill and one card.
- **Add a business** (the business switcher) shows the secondary plan price and asks the owner to confirm before the business is created. No separate free trial for extra businesses; if the owner is still in their trial, the extra business shares it.
- Removing an extra business (archive) stops its secondary plan charge from the next billing period.
- The platform owner's own businesses stay exempt, as today.
- Where someone wants two trades under one brand, the app steers them to adding a trade, not a business, so they don't pay twice by mistake.

**Changes to billing today**: each business currently has its own trial and its own full subscription (`src/server/domain/billing`). This becomes: the owner's first business holds the main subscription; each extra business they own adds one quantity of the secondary-plan price to that same Stripe subscription (needs a second price id beside `STRIPE_BILLING_PRICE_ID`). A business whose owner's subscription lapses is limited the same way the main one is.

## 4. Holiday & permanent lighting

### Seasonal lights (rent each year: install, then take down)

| Feature | What it does | How the business benefits |
|---|---|---|
| Measure from the map | Trace the roofline on a satellite view and get a priced quote (see 4.1) | Quote from the office without a site visit; quote in the driveway in minutes |
| Photo mockup | Draw the lights on a photo of the house, pick colour and pattern, set the photo to night (see 4.2) | Customers buy what they can see; higher close rate |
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

### 4.1 Measure from the map

The estimator opens the customer's address on a satellite view and traces each run of lights. Every run has a type, and each type has its own price per foot (set by the business, separately for seasonal and permanent products). The quote fills itself in as runs are drawn.

Satellite photos are taken from straight above, so a sloped edge looks shorter than it is. The app corrects for that with the roof pitch:

| Run type | How it's measured | Math |
|---|---|---|
| Eave / gutter line | Traced on the map | Length as drawn (it's level) |
| Ridge | Traced on the map | Length as drawn (it's level) |
| Rake (sloped gable edge, "peak") | Traced on the map + roof pitch | Drawn length × √(1 + (pitch ÷ 12)²) — e.g. 6/12 pitch × 1.118 |
| Hip or valley | Traced on the map + roof pitch | Drawn length × √(1 + (pitch ÷ 12)² ÷ 2) |
| Arch (over a door, window or entry) | Width traced on the map, height typed in | Arc length from width *c* and height *h*: radius *r* = (c²/4 + h²) ÷ 2h, angle θ = 2·asin(c ÷ 2r), length = r·θ |
| Vertical (house corners, columns, posts) | Can't be seen from above: height typed in, or by storeys (default 10 ft each) | Height × count |
| Ground (walkway, driveway, stake lights) | Traced on the map | Length as drawn |
| Trees | Tapped on the map, then height and wrap style | Trunk wraps and canopy wraps priced per tree or per foot |
| Bushes, wreaths, garland | Counted | Price each |

- **Pitch**: picked per roof section from common pitches (4/12 to 12/12), default 6/12. The crew confirms pitch on site.
- **Price rules**: price per foot per run type and product; extra charge for 2+ storeys or steep roofs; minimum job charge; a waste allowance (e.g. +5%) added to footage.
- **Totals**: footage per run type and per product, so the crew knows how much light and clip to load.
- **Check on site**: the measured footage shows on the install job; the crew can correct it, and the business sees how far off map measuring was over time.
- **Imagery: Esri (owner decision 2026-12-04)**. OpenStreetMap (used for today's maps) has no satellite photos, and the owner doesn't want to pay for imagery.
  - **Esri satellite basemap on the ArcGIS Location Platform free tier**: about 2 million map tiles a month free (then $0.15 per 1,000). A house measurement loads roughly 20–60 tiles, so tens of thousands of measurements a month stay free. Works with the existing Leaflet maps. Needs a free ArcGIS developer account (its API key in the server settings) and Esri's attribution on the map.
  - **Hard monthly cap in Squall**: the app counts satellite tiles loaded across all businesses and stops offering the satellite view before the free allowance runs out, so no bill can arrive. When capped, measuring falls back to the photo until the next month, and the owner gets an alert.
  - **Always free fallback: measuring from the photo** (4.2): mark a known size (garage door, front door) and draw. Needs no imagery service.
  - **The measuring math is Squall's own**: length along the earth's surface, plus the pitch and arch math above. It doesn't depend on the imagery provider, so a provider can be added or swapped later without changing how measuring works.
  - Not allowed by Esri's terms: downloading or saving imagery to avoid fees. The app shows live tiles only.
  - Free-tier amounts change; check the current terms before launch.
- **Not chosen**: Google Maps (about 10,000 free map loads a month, card required, then paid) and Google Earth (free to use, but its imagery can't be put inside another app). Could return later as an option where a business pastes its own Google key, along with Google's 3D tiles for true 3D measuring.
- **Later**: government aerial photos (e.g. PEI's orthophotos) are often sharper than satellite in rural areas, but PEI's are copyright of the province with no public map service found; worth asking the province.

### 4.2 Photo mockup

Built to take under two minutes on a phone, with a photo taken in the driveway or uploaded.

- **Draw**: tap points along the roofline to lay a strand; it snaps into straight runs and smooth arches. Drag points to adjust; undo; copy a run.
- **Light style**: C9, C7, mini lights, icicles, net lights on bushes, tree wraps, and permanent-light track. Bulb spacing (e.g. every 12 in) and bulb size adjustable.
- **Colour**: warm white, cool white, multicolour, or any colours picked from a palette.
- **Patterns (permanent lights)**: solid, alternating, chase, twinkle, and themed presets (Christmas, Halloween, Canada Day, team colours). Animated preview, exportable as a short video or GIF for the customer.
- **Photo adjustments**: brightness, contrast, and a "night" slider that darkens and tints the photo to dusk so the lights pop. Glow strength and glow size per strand.
- **Compare**: before/after slider; seasonal vs permanent side by side on the same photo.
- **Into the quote**: the finished mockup is saved on the estimate, shown on the customer's quote link and in the PDF, and copied to the install job so the crew installs what was sold.
- **Measuring from the photo (optional)**: mark something of known size (a garage door is usually 16 ft, a front door 80 in) and the strands drawn on the photo get lengths too. Useful for vertical runs and arches the satellite view can't show.
- Runs in the browser (canvas); no app download.


**Built (2026-12-05):** photo upload, strands drawn by tapping, five light styles, nine colour sets plus any colour, patterns, bulb size, evening/brightness/glow sliders, saved picture, download, and the mockup shown on the customer's online quote. **Not yet:** measuring footage from the photo, animated chase patterns, and before/after side by side.

### Commercial
Storefronts, HOAs and towns: several sites under one account, one contract, install and takedown per site.

## 5. Trash bin cleaning

| Feature | What it does | How the business benefits |
|---|---|---|
| Import the area's collection schedule | Load the town's or waste authority's pickup schedule (see 5.1); every customer is matched to their pickup day automatically | No asking customers their garbage day; plan routes around the real schedule |
| Garbage-day scheduling | Each address gets its pickup day and recycling week (A/B) from the imported schedule; cleans are scheduled for pickup day, after the truck | Bins are empty when the crew arrives; routes are grouped by day |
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

### 5.1 Importing the collection schedule

Towns and waste authorities publish schedules in different shapes, so the import takes several:

| What they publish | How it's imported |
|---|---|
| Zone map (GeoJSON, KML/KMZ, shapefile) | Zones with their pickup day and week are loaded onto the map; each customer is placed in a zone by their address pin |
| Street list (CSV or spreadsheet) | Columns for street, optional house-number range, day, week; matched to customer addresses |
| Calendar file (ICS) | Pickup dates, including holiday weeks when pickup moves a day |
| Only a PDF or a web page | Draw the zones by hand on the map and set each zone's day and week |

- **What the schedule holds**: pickup weekday, which stream goes out which week (garbage, compost, recycling — e.g. alternating weeks), and holiday changes.
- **Matching**: every customer, lead and door-knock pin gets its pickup day. Addresses outside every zone are flagged for the business to fix.
- **Planning**: the calendar and route builder group stops by zone and pickup day; a new sign-up is offered the next clean date from its pickup day.
- **Holiday shifts**: when pickup moves (e.g. after Christmas or Canada Day), scheduled cleans in that zone move with it and customers get a text.
- **Which bin**: the clean follows the stream picked up that day (or all bins, per the plan), so the crew cleans bins that were just emptied.
- **Updates**: re-importing a schedule shows what changed (zones, days) and which customers' clean days move, before anything is applied.

**Built (2026-12-05):** GeoJSON zones, street-list CSV and ICS imports; drawn zones; weekly and every-other-week days; holiday moves and cancellations; clean on pickup day or 1–2 days after; addresses placed by outline then street name; two-week pickup view; Book opens a job on the clean date. **Not yet:** KML/KMZ and shapefiles, house-number ranges, which stream goes out which week, leads and door pins, auto-moving booked jobs and texting customers on holiday shifts, and the re-import diff.
- **Shared schedules (later)**: once one business imports a town's schedule, other Squall businesses in that town could start from it.
- Many Canadian towns publish through a waste-calendar provider (e.g. ReCollect); pulling from those directly depends on their terms, so the first version imports files.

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

**Built (2026-12-05):** vehicle records with the size guessed from make and model, prices per size with a step-up for blank sizes, condition extras, quote a vehicle into an estimate, vehicles on the customer page, and the Vehicle check-in checklist. **Not yet:** packages with add-ons and online booking, a damage diagram, mobile travel fees and water/power notes, weather reschedule texts, coating warranties, memberships per vehicle, fleet accounts and the review gallery.

## 7. Order

1. **Trade-pack foundation**: multi-trade sign-up (3.1), Settings → Services & trades, per-trade starting data, per-trade screens switched on, wording changes, and the secondary plan for extra business names (3.2). Needed by all three.
2. **Holiday & permanent lighting.** Largest ticket, and existing window/gutter customers can add it for winter. Seasonal first (install/takedown pairing, inventory, quote builder), then permanent.
3. **Trash bin cleaning.** Mostly reuses service plans and auto-billing; the new work is garbage-day scheduling, skips and route mode.
4. **Car detailing.** Most new records (vehicles, check-in); the most competition, so build last.
5. Landing page and demo data for each niche as it ships.

Each step gets its own design and plan before it is built.

## 8. Open questions

- Pricing: main plan and secondary plan prices? Same main price whatever trades are picked?
- Vending: today it's always a separate business. Allow it as a trade under the same business name as service trades, or keep it separate (and charge the secondary plan)?
- A business someone else owns that you're only a member of: never counts toward your secondary plans (assumed).
- Lighting season is Oct–Jan. Ship seasonal lighting before next September to sell for the 2027 season?
- Map measuring and the photo mockup are the two largest lighting features. Ship both for the first lighting release, or measuring first?
- Detailing: mobile only, shop only, or both from the start?
