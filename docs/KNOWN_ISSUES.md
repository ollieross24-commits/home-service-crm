# Known Issues & Blockers

| # | Issue | Impact | Next step |
|---|---|---|---|
| 1 | GitHub repo could not be created from this session (GitHub app lacks repo-creation permission). | Work can't be saved beyond this temporary container. | Owner creates an empty private repo, e.g. `home-service-crm`, and grants Claude access. |
| 2 | Official CRA T4127 rates are not loaded: canada.ca couldn't be read from the build environment. Payroll can't be approved until someone enters and verifies them. | No approved pay runs until rates are entered. | Enter the current CA and PE figures under Payroll → Tax rates, verify, and compare the first run with PDOC (docs/PAYROLL.md). |
| 3 | Quo integration is built and tested with simulated webhooks only; payload fields and signature format unverified against live Quo. Calls, MMS sending and texts sent from the Quo app aren't in the inbox yet. | Inbox may miss messages until verified. | Connect Quo, send and receive one real text, check the webhook log in the database (webhook_events). |
| 4 | Production file storage must be configured (S3_* settings). | Without it, files go to local disk and are lost on redeploy. | Create a private Supabase Storage bucket before going live. |
| 5 | Calendar "distance tracker" and "performance view" need Google Maps / time-clock data. | Route links open Google Maps; no mileage totals. | Phase 5 (time clock) and Google Maps key. |
| 6 | Automations are a fixed set of five recipes, not a free-form rule builder. | Ask for new recipes. | Add recipes as needed; inbound email handling later. |
| 7 | Self-booking capacity = number of active crews, else technicians (min 1). | Simple model; doesn't consider skills/areas. | Revisit with real usage. |
| 8 | Stripe not connected in this environment; card flow tested with signed fixtures, not live payments. | First live payment should be watched. | Do a $1 test payment + refund after connecting Stripe. |
| 9 | Stripe processing fees aren't fetched from the balance transaction yet. | Fees missing from expenses for card payments. | Add balance-transaction lookup on payment webhooks. |
| 10 | Reports export CSV/JSON; native Excel (.xlsx) not yet. | CSV opens in Excel. | Add xlsx writer later if needed. |
| 11 | Bank statement import & reconciliation UI not built (table exists). | Reconcile manually for now. | Phase 9 or on request. |
| 12 | No automatic receipt reading; AI is limited to free drafts (owner decision). | Amounts typed by hand. | Revisit only if the owner asks. |
| 13 | Payroll gaps: stat holiday pay is a manual adjustment; tips aren't paid out through payroll; no PDF pay stubs, ROEs or electronic T4/PD7A filing; RRSP/union dues/taxable benefits not supported. | Some cases handled outside the app. | Add as needed. |
| 14 | Shifts and weekly schedules exist in the backend only; no scheduling screen yet. | Use availability, time off and the job calendar. | Build the schedule view. |
| 15 | Rule-set entry is a JSON editor with a template. | Error-prone typing. | A field-by-field form, or import from a published file. |
| 16 | Inbox updates by refreshing every few seconds, not live push. | New texts can take up to ~8 s to appear. | Supabase Realtime or SSE in production. |
| 17 | Alerts are in-app and optional email; no push notifications to phones or SMS copies to staff. | Staff must open the app to see alerts. | Web push in Phase 9. |
| 18 | Quote form has no photo upload, multi-step flow or custom questions yet. | Customers describe the job in the notes box. | Add uploads (file storage exists) and custom fields. |
| 19 | Canvassing uses OpenStreetMap tiles (free, light-use policy) — no satellite view, Street View or address lookup yet; addresses are typed in. Door outcomes are a fixed default set (editable list UI not built). | Fine for a small team. | Google Maps key for satellite/Street View/geocoding; a status editor in Settings. |
| 20 | Tax is left to the business (owner decision): the app only adds a flat 15% line when switched on. No tax reports, input tax credits or per-item rates. | The owner/accountant handles HST filing. | — |
| 21 | Card-reader and kiosk platform data is entered or imported by CSV; no live API connection. Fill levels are estimated from sales history, not telemetry. | Manual monthly step. | Integrate Nayax/Cantaloupe APIs when accounts are available. |
| 22 | One host split per location; no investor/locator splits. Machine purchases are expenses, not depreciated assets. | Fine for a small operator. | Add multiple payees; asset register with CCA classes. |
| 23 | Public sign-up has no email verification (email isn't connected) — anyone can create a business with any email. | Spam businesses possible. | Require email verification once Resend is connected; add a CAPTCHA. |
| 24 | Subscriptions and Stripe Connect are built against Stripe's documented APIs but tested only with simulated Stripe; no live Stripe account here. | First live subscription/connection should be watched. | Run one test-mode subscription and one Connect onboarding before launch (docs/BILLING_AND_FORMS.md). |
| 25 | Website forms don't support file/photo uploads or multi-step pages yet. | Customers describe the job in text. | Add uploads (storage exists). |
| 26 | On the free Vercel plan, reminders, follow-ups and scheduled campaigns run once a day. | Automations can be up to a day late. | Vercel Pro (per-minute job) or a Supabase pg_cron call to /api/cron/events. |
| 27 | Outbound messages, workflows and meeting reminders run when someone is using Squall, or once a day on the free Vercel plan. | Timed messages can be late, mostly overnight. | Have a free outside scheduler call `/api/cron/events` every 5 minutes (see DEPLOY.md), or move to Vercel Pro. |
| 28 | Client plans with your own prices and setup fees, affiliate commissions from Stripe payments and refunds, Quo texts and Cloudflare drafts were tested only with simulated services. | Watch the first real one of each. | Try one test client, one text and one draft after connecting. |
| 29 | Website chat checks for new messages every 4 seconds, not live push. | A reply can take a few seconds to show. | Same fix as 16. |
| 30 | Courses are free to take. There is no card payment for a course yet. | A paid course has to be sold with a proposal or invoice first. | Reuse the gift certificate checkout. |
| 31 | Social posts go up by hand from a reminder, or through the business's own Make or Zapier. Squall doesn't post by itself, and doesn't show likes or comments. | One or two taps per page. When Make or Zapier takes a post, Squall knows it was handed over, not that it's up. | A Meta developer app that Meta has approved, then Google, LinkedIn and TikTok apps. |
| 32 | Website reports read the front page once, as plain HTML. They don't measure full loading speed, follow links or see what scripts add later. Sites behind bot protection can't be checked. | A few sites get a shorter report, or none. | A free PageSpeed Insights key would add Google's own speed score. |
