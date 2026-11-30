# Known Issues & Blockers

| # | Issue | Impact | Next step |
|---|---|---|---|
| 1 | GitHub repo could not be created from this session (GitHub app lacks repo-creation permission). | Work can't be saved beyond this temporary container. | Owner creates an empty private repo, e.g. `home-service-crm`, and grants Claude access. |
| 2 | Payroll deductions are regulated; formulas and rates change each January (and sometimes July). | Wrong deductions = CRA penalties. | Data-driven rule sets; PDOC comparison tests; load the 2027 T4127 edition before the first 2027 pay run. Owner reviews the first live pay runs against PDOC. |
| 3 | Quo API capabilities (MMS, delivery webhooks, app-sent messages) unverified. | Inbox completeness. | Verify with real key in Phase 6. |
| 4 | Job photos not yet implemented (file storage adapter pending). | Technicians can't attach before/after photos yet. | Add storage (Supabase Storage S3) early in Phase 3. |
| 5 | Calendar "distance tracker" and "performance view" need Google Maps / time-clock data. | Route links open Google Maps; no mileage totals. | Phase 5 (time clock) and Google Maps key. |
| 6 | Estimates/notifications by SMS await Quo integration. | Email or manual sharing only. | Phase 6. |
| 7 | Self-booking capacity = number of active crews, else technicians (min 1). | Simple model; doesn't consider skills/areas. | Revisit with real usage. |
