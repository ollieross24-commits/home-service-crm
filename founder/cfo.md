# CFO note: Squall

**How to read this file:** the tool counts in days. Here one "day" means one month, and the volume is the number of paying businesses. Prices are CAD, before tax.

- **Margin:** each paying business leaves **$46.94 of $49** (96%) after Stripe fees. At 30 businesses, the profit margin is **93%**. Software costs almost nothing to serve: fixed costs are **$43 a month**, so **1 paying business** covers them.
- **Line to watch: how many businesses sign up (the ramp), not costs.** Half the ramp drops year 1 profit from **$6,707 to $3,093**. Raising unit costs 15% changes almost nothing ($6,659).
- **Cash needed:** **$378** (marketing $200, Apple $143.75, Google $34.50). Earned back in **month 4**.
- **Three ways to improve the result:**
  1. Charge list price after the founding 20. At $79 a month, year 1 profit goes from **$6,707 to $11,327** (same ramp).
  2. Skip the app stores in year 1. The app already installs from the browser (PWA). That saves **$178** of startup, and Apple may reject a web wrapper anyway.
  3. Sell annual plans. Each annual sale is one Stripe fee instead of 12 fixed $0.30 charges, and you get the cash up front. *(Small gain, under $4 a customer a year.)*
- **What this model leaves out:** your time. At 24 businesses you're answering support, moving data in and fixing payroll questions. If that is 5 hours a week, year 1 profit works out to about $26 an hour *(based on the base case)*. Add tax on the profit as income.
- **Board conditions about money:** cost and cash are met: tiny fixed costs and $378 cash. **Not met:** acquisition cost and churn are still unknown. The ramp is an estimate and has no evidence behind it yet.
- **Tax:** below CA$30,000 in sales over four quarters, Squall is a small supplier and doesn't have to charge GST/HST. You can register voluntarily. Ask an accountant before money moves. This is not financial, tax or legal advice.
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

Fixed costs: $43 a month (Supabase Pro database, US$25 (about CA$34.50; estimate at 1.38 CAD per USD) $34, Cloudflare Workers Paid, US$5 (about CA$6.90; estimate) $7, Domain, CA$25 a year $2, Resend email, free tier (3,000 emails a month) $0).

- **Break-even: 1 paying business-months a day.** Below that you lose money every month.
- **Profit margin at your plan** (30 a day): **93%** of every sale, after every cost.
- Capacity: 50 a day.

## Year 1, month by month

| month | paying business-months a day | revenue | profit | cumulative (after $378 startup) |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | $49 | $3 | -$375 |
| 2 | 2 | $98 | $50 | -$324 |
| 3 | 4 | $196 | $144 | -$180 |
| 4 | 7 | $343 | $285 | $105 |
| 5 | 10 | $490 | $426 | $531 |
| 6 | 13 | $637 | $567 | $1,098 |
| 7 | 15 | $735 | $661 | $1,758 |
| 8 | 17 | $833 | $754 | $2,513 |
| 9 | 19 | $931 | $848 | $3,361 |
| 10 | 20 | $980 | $895 | $4,256 |
| 11 | 22 | $1,078 | $989 | $5,246 |
| 12 | 24 | $1,176 | $1,083 | $6,329 |

- **Year 1 operating profit: $6,707** on $7,546 of revenue.
- After the $378 startup spend: $6,329.
- Startup money earned back: month 4.
- Cash you need before it pays for itself: **$378**.

## What if

| scenario | margin at plan | break-even a day | year 1 profit |
| --- | ---: | ---: | ---: |
| Base plan | 93% | 1 | $6,707 |
| Price -10% | 92% | 2 | $5,952 |
| Volume -20% | 92% | 1 | $5,261 |
| Unit costs +15% | 92% | 1 | $6,659 |

No red flags in these numbers. They are only as good as the inputs: check every cost against a real quote.
