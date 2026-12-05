# CFO note: Squall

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

# Unit economics: Squall (CRM subscriptions; 'per day' in this tool means per month: days_per_month is 1, and volume counts paying businesses)

Every number below comes from the input file. Nothing is looked up or guessed.

## One paying business-month

| line | per paying business-month |
| --- | ---: |
| Price | $49.00 |
| Stripe card fee 2.9% + $0.30 on $49 (estimate from public rate) | -$1.72 |
| Stripe Billing 0.7% on $49 | -$0.34 |
| **Contribution** (what each paying business-month leaves to pay the fixed costs) | **$46.94** (96%) |

## The margin that matters

Fixed costs: $9 a month (Neon Postgres, free plan (1 GB, 100 compute-hours a month) $0, Cloudflare R2 file storage, free tier (estimate) $0, Cloudflare Workers Paid, US$5 (about CA$6.90; estimate) $7, Domain, CA$25 a year $2, Resend email, free tier (3,000 emails a month) $0).

- **Break-even: 1 paying business-months a day.** Below that you lose money every month.
- **Profit margin at your plan** (30 a day): **95%** of every sale, after every cost.
- Capacity: 50 a day.

## Year 1, month by month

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

## What if

| scenario | margin at plan | break-even a day | year 1 profit |
| --- | ---: | ---: | ---: |
| Base plan | 95% | 1 | $7,121 |
| Price -10% | 95% | 1 | $6,366 |
| Volume -20% | 95% | 1 | $5,675 |
| Unit costs +15% | 95% | 1 | $7,073 |

No red flags in these numbers. They are only as good as the inputs: check every cost against a real quote.
