# Known Issues & Blockers

| # | Issue | Impact | Next step |
|---|---|---|---|
| 1 | GitHub repo could not be created from this session (GitHub app lacks repo-creation permission). | Work can't be saved beyond this temporary container. | Owner creates an empty private repo, e.g. `home-service-crm`, and grants Claude access. |
| 2 | Payroll deductions are regulated; formulas and rates change each January (and sometimes July). | Wrong deductions = CRA penalties. | Data-driven rule sets; PDOC comparison tests; load the 2027 T4127 edition before the first 2027 pay run. Owner reviews the first live pay runs against PDOC. |
| 3 | Quo API capabilities (MMS, delivery webhooks, app-sent messages) unverified. | Inbox completeness. | Verify with real key in Phase 6. |
| 4 | Production file storage must be configured (S3_* settings). | Without it, files go to local disk and are lost on redeploy. | Create a private Supabase Storage bucket before going live. |
| 5 | Calendar "distance tracker" and "performance view" need Google Maps / time-clock data. | Route links open Google Maps; no mileage totals. | Phase 5 (time clock) and Google Maps key. |
| 6 | Estimates/notifications by SMS await Quo integration. | Email or manual sharing only. | Phase 6. |
| 7 | Self-booking capacity = number of active crews, else technicians (min 1). | Simple model; doesn't consider skills/areas. | Revisit with real usage. |
| 8 | Stripe not connected in this environment; card flow tested with signed fixtures, not live payments. | First live payment should be watched. | Do a $1 test payment + refund after connecting Stripe. |
| 9 | Stripe processing fees aren't fetched from the balance transaction yet. | Fees missing from expenses for card payments. | Add balance-transaction lookup on payment webhooks. |
| 10 | Reports export CSV/JSON; native Excel (.xlsx) not yet. | CSV opens in Excel. | Add xlsx writer later if needed. |
| 11 | Bank statement import & reconciliation UI not built (table exists). | Reconcile manually for now. | Phase 9 or on request. |
| 12 | Receipt OCR needs the AI phase (Claude API key). | Amounts typed by hand. | Phase 8. |
