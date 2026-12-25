# What would make Squall amazing

Written December 2026 after a full look through the app. Ordered by how much each item helps an owner.

## Before selling it widely

1. **Run timed work every minute.** `vercel.json` runs the background jobs once a day, so follow-ups, reminders and
   campaigns can go out up to a day late. This needs Vercel Pro (the free plan is also not meant for commercial use),
   then a tighter schedule for `/api/cron/events`.
2. **Test real money and real calls once.** A live Stripe payment, refund and payout, a gift certificate sale, a text
   and a missed call through Quo. Automated tests use stand-ins for these.
3. **A public front page, privacy policy and terms for Squall itself.** `/` goes straight to login today.
4. **Safer sign-in.** Confirm the email at sign-up, and offer a second step (authenticator app) for owners.
5. **Error alerts.** Nobody is told when a page crashes for a customer.

## Biggest wins for daily use

6. **Phone notifications.** New lead, message, payment and "job moved", without needing a text or email.
7. **Works with no signal.** My day, job notes, photos and door knocks save on the phone and send later.
8. **QuickBooks and Xero sync.** Invoices, payments, tax and expenses.
9. **Tap to Pay.** Take a card on the doorstep. Browsers cannot do this, so it needs a phone app.
10. **Live inbox.** Messages appear at once instead of on a timer.

## Later

11. Canadian payroll rates loaded and checked by an accountant. Payroll should not be relied on before then.
12. Bank reconciliation screen, and Stripe fees in the books.
13. Zapier or outgoing webhooks for customers, jobs and invoices. Outbound prospects and social posts already have them.
14. French.
