# Vending & kiosks

A vending business is its own business in the app, separate from a service business. Pick "Vending" at sign-up, or, if you already run a service business, open the business switcher at the top of the menu and choose "Add a business". Vending pages appear under **Vending** in the menu, with an amber accent.

## Data
- **Locations & hosts** (`vending_sites`): where machines live. The host is a customer record (so texting, invoices and history tie in). Each location has one host split: % of sales before HST, % of profit (sales − HST − processing fees − product cost), a flat monthly rent, or nothing.
- **Machines** (`vending_machines`): code `VM-0001…`, type (snack, drink, combo, coffee, fresh food, rental kiosk, other), status (in storage, placed, maintenance, sold, retired), make/model/serial, card-reader platform, purchase cost, and a private token for its QR page.
- **Products** (`vending_products`) with unit cost, tax-included selling price, case size and reorder point. **Warehouse stock** is a ledger (`stock_moves`): receiving adds, loading a machine subtracts, counts post an adjustment.
- **Slots** (`machine_slots`): the planogram — code (A1…), product, capacity, optional price, and the level left at the last visit.

## Restocking
At each visit the driver counts every slot before filling. Units sold since the last visit = level left last time − counted now. Expired/damaged units removed are recorded; units added come out of warehouse stock. The visit stores units sold, what the machine should have taken in (sold × price) and its product cost; cash collected is booked to the books. Comparing "should have taken in" with cash + card shows shrinkage or reader problems.

**Forecast:** each slot's sales rate is its units sold over the days between visits in the last 120 days; estimated level now = level left − rate × days since the last visit. The restock board sorts machines by reported sell-outs, then lowest estimated fill. Tick machines and make a **route**; the route shows stops in order, a Google Maps directions link and a **load list** (units per product to fill the remaining stops, against warehouse stock). "Start visit" from a stop links the visit to the route.

## Money
- **Cash** (from visits), **card/cashless** and **rental** income (entered per period or imported as CSV: machine code, from, to, gross, fees, transactions[, units lost]) are stored in `machine_revenue` with the location at the time, and posted: Dr cash/bank + fees, Cr Vending & kiosk sales and HST collected. Vending prices are treated as **tax-included** at the business's default tax rate (15% in PEI).
- **Host payouts**: pick a location and period → the app totals revenue recorded there, removes HST (never shared), fees and product cost as the split requires, and shows the amount. Saving creates a draft; recording payment posts Dr Host commissions / Cr bank. Overlapping periods per location are refused.
- **Selling a machine** creates an invoice to the buyer (HST optional) and marks the machine sold; the margin vs. purchase cost shows in the profit report. (The invoice books to service revenue like other invoices.)
- **Vending profit**: per machine for a period — sales before HST, product cost, fees, its share of the location's host payouts (split by machine sales), profit and margin; rentals and units lost for kiosks; machines sold with margins.

## QR codes
Every machine has a QR code (PNG, and a printable 3×3" sticker). Scanning opens `/m/<token>` (no login): sold out (with which slot), took money / refund request (contact required), card reader, not working, damaged, rental problem, product request, other. Reports alert everyone who can service machines and show on the restock board; a restock visit closes sell-out and request reports automatically; money problems stay open until someone resolves them. Rate-limited per device with a spam trap.

## Not yet
- Live card sales: a machine's **Card reader ID** links a reader to it. Stripe Terminal sales arrive through the Stripe webhook (`charge.succeeded`, matched on the charge's `card_present.reader`, or a `machine` metadata key). Other platforms (Nayax, Cantaloupe, power-bank networks) post to the business's private feed URL `/api/vending/feed/<token>` with `{reader | machine, amount_cents, id, at?, fee_cents?}`, one sale or an array of up to 100. Each sale is booked as card revenue (and to the books) once; repeats with the same `id` are ignored. The restock board shows today's card total and the latest sales.
- More than one payee per location (e.g. host plus a locator or investor).
- Machines as capital assets with depreciation (CCA) — machine purchases go through Expenses.
- Fill levels from telemetry.
