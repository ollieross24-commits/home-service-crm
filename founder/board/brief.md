# Squall

- What it is: an all-in-one operating system (CRM plus back office) for small home-service businesses. Leads, customers, estimates, jobs, scheduling, recurring service plans, door-to-door canvassing map, two-way SMS inbox, team, Canadian payroll, invoicing, card payments, built-in bookkeeping, reports and automations, on one database. Installable web app (PWA) for field crews. Optional vending/kiosk module.
- Who it is for: owner-operators of small home-service businesses, 1 to 15 people. The founder answered "all of the above": exterior cleaners (pressure washing, windows, gutters, soft wash) in Canada and the US, other home services (lawn, cleaning, HVAC and similar), and vending operators. Built first for, and used by, the founder's own exterior cleaning business in Prince Edward Island (owner plus about 5 crew).
- What it sells, at what price: a monthly SaaS subscription with a 14-day free trial, paid through Stripe. Proposed tiers: Solo (1 user) $30/month, Team (up to 5 users) $50/month, Crew (up to 15 users) $100/month. Currency not yet stated (the app is built in CAD).
- Where and how: online, self-serve sign-up at the app's login page. Hosted on Vercel and Supabase. Customers would find it through the founder's own marketing (channels not decided).
- Budget and constraints: about $200 total marketing budget and a few hours a week, run alongside the founder's exterior cleaning business. Goal at 12 months: side income, about 20 to 50 paying businesses covering costs plus some profit. Solo founder building the product with AI coding help.
- Product state (from the repo, December 2026): open sign-up and subscription billing are built but tested only against simulated Stripe. Known gaps: no email verification on sign-up, payroll rules loaded for PEI only and official CRA rates not yet entered, SMS through Quo (OpenPhone) only and not verified live, no native mobile app, no QuickBooks sync, no route optimisation, automations limited to five fixed recipes, Canada-only tax set-up (no USD or US sales tax), English only. Owner decision: no AI features in the app.

## Extra context for the board

- Main named competitors the founder already studied: Jobber (feature lists on getjobber.com, Capterra, TechRadar) and RevDek (which the founder's business uses today). Others not yet researched; see /founder-competitors.
- Features the founder considers differentiators: canvassing map with door logging and leaderboard, recurring service plans with e-signed agreements, Canadian payroll with CPP/EI/tax, built-in double-entry bookkeeping instead of QuickBooks, team onboarding (agreements, training checklist), named QR codes with revenue tracking, client hub, vending module.
- Payments for the businesses' own customers go through each business's own Stripe account (no platform fee taken).
- Market size, customer acquisition cost and churn are unknown. No paying customers outside the founder's own business yet.
