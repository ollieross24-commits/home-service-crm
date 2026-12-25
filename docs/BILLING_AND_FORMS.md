# Platform billing, Stripe Connect and website forms

## 1. Charging businesses for the CRM (Stripe Billing)
- Every new business gets a **14-day free trial** (`TRIAL_DAYS`). The first business on a fresh install (yours) is **exempt** forever; businesses that existed before this feature were set to exempt too.
- Settings → Payments & subscription → **Subscribe** opens Stripe Checkout on *your* Stripe account. Remaining trial days carry over (Stripe needs 48 h+ left to keep a trial).
- Stripe webhooks (`/api/webhooks/stripe-billing`) set the status: active → **past due** (still allowed, banner asks them to update the card while Stripe retries) → **canceled** (the app sends them to `/billing`; nothing is deleted, subscribing again restores access). Each event is applied once; an event can only change the business whose Stripe customer it belongs to.
- **Manage billing** opens Stripe's customer portal (card, receipts, cancel).
- Billing is only enforced once `STRIPE_BILLING_PRICE_ID` and `STRIPE_BILLING_WEBHOOK_SECRET` are set. Until then nobody is blocked.

### One business name, many trades; extra names cost a secondary plan
- One subscription covers **one business name with any number of trades** (Settings → Services & trades).
- **Each extra business name** an owner adds (a separate brand with its own customers, books and team) is stored with `billing_status = 'addon'` and `billing_parent_id` = the owner's paying business. It has no trial or subscription of its own: it follows the paying business (trial, active, past due, canceled).
- Add a business shows the secondary plan price (read from Stripe) and needs the owner to tick a confirmation before it's created. While billing isn't switched on, nothing is charged and no confirmation is asked.
- The paying business's Stripe subscription carries one line for the main plan and one line for extra businesses (quantity = active extras). Adding or archiving an extra business updates the quantity (prorated); a checkout started later includes the extras; a subscription created after extras exist picks them up from the first webhook.
- Settings → Archive this business (owners with more than one business): hides it from the switcher, deletes nothing, and lowers the extras count. The paying business can't be archived while it carries extras.
- The platform owner's businesses stay exempt.

### Setup (your Stripe dashboard)
1. Products → add "CRM subscription" with a monthly recurring price (CAD). Copy the price id → `STRIPE_BILLING_PRICE_ID`.
   Add a second recurring price (same interval) for "Extra business" → `STRIPE_BILLING_EXTRA_PRICE_ID`.
2. Developers → Webhooks → add endpoint `<APP_URL>/api/webhooks/stripe-billing` with `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` → signing secret → `STRIPE_BILLING_WEBHOOK_SECRET`.
3. Settings → Billing → Customer portal: turn it on (allow card updates and cancellation).
4. Optional: Stripe Tax for HST on subscriptions.

## 2. Each business's own Stripe (Stripe Connect)
- A business presses **Connect Stripe**; the app creates a Stripe account owned by them (full Stripe dashboard, they pay their own Stripe fees) and sends them through Stripe's onboarding. When Stripe enables charges, their customers' invoice payments, refunds and disputes go through **their** account.
- A business that hasn't connected can't take card payments at all — their customers' money can never land in someone else's account. Only the exempt platform-owner business uses the platform account.
- Webhook events are accepted only from the account the payment was made on.

### One business name, many trades; extra names cost a secondary plan
- One subscription covers **one business name with any number of trades** (Settings → Services & trades).
- **Each extra business name** an owner adds (a separate brand with its own customers, books and team) is stored with `billing_status = 'addon'` and `billing_parent_id` = the owner's paying business. It has no trial or subscription of its own: it follows the paying business (trial, active, past due, canceled).
- Add a business shows the secondary plan price (read from Stripe) and needs the owner to tick a confirmation before it's created. While billing isn't switched on, nothing is charged and no confirmation is asked.
- The paying business's Stripe subscription carries one line for the main plan and one line for extra businesses (quantity = active extras). Adding or archiving an extra business updates the quantity (prorated); a checkout started later includes the extras; a subscription created after extras exist picks them up from the first webhook.
- Settings → Archive this business (owners with more than one business): hides it from the switcher, deletes nothing, and lowers the extras count. The paying business can't be archived while it carries extras.
- The platform owner's businesses stay exempt.

### Setup (your Stripe dashboard)
1. Connect → get started (platform profile, Canada).
2. Developers → Webhooks → add endpoint `<APP_URL>/api/webhooks/stripe`, **"Listen to events on connected accounts"**, events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `payment_intent.payment_failed`, `refund.created`, `refund.updated`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted` (monthly and yearly products in the shop; without them Squall asks Stripe itself, a little later), `charge.dispute.*`, `account.updated`, `charge.succeeded` (live vending card-reader sales) → signing secret → `STRIPE_CONNECT_WEBHOOK_SECRET`.

## Whop
Not built (owner chose Stripe). Stripe covers sign-up payments, trials, card updates and cancellations in one account.

## 3. Website forms
Settings → Website forms → **New form** (starts with name, phone, email, address, your services and notes). Each question has a type (short/long answer, email, phone, number, date, dropdown, checkboxes, address) and says where its answer goes on the lead; anything not mapped is added to the lead's notes as "Question: answer". Options: title, intro, button text and colour, thank-you message or redirect to your own thank-you page, lead source, and an optional CASL marketing-consent checkbox.

**Three ways to put it on a website:**
1. One line (recommended): `<div data-crm-form="ID"></div><script src="<APP_URL>/embed.js" async></script>` — iframe that resizes itself; works on WordPress, Wix (custom code), Squarespace (code block), Shopify, plain HTML.
2. An `<iframe>` for builders that only allow iframes.
3. Keep your own form: set its `action` to `<APP_URL>/api/forms/ID` with `method="POST"` and name the inputs after the questions' field names (labels also work). Visitors are redirected to your thank-you page. Developers can POST JSON to the same URL (CORS open).

Every submission: validated (required, email, 10-digit phone, needs phone or email), spam-filtered (hidden `_gotcha` field, 5 per 10 min per IP), saved as a lead with source and UTM tags (from the page URL), alerts the team, and triggers the instant-reply automation. The page it came from is kept with the submission.

The app itself refuses to be framed by other sites (`frame-ancestors 'self'`); only `/f/*` and `/q/*` can be embedded.
