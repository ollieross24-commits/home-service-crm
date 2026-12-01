# How the books work

The app keeps proper double-entry books automatically. You never type journal entries; every money event posts one.

## Principles
- **Accrual basis.** Revenue counts when an invoice is issued, not when it's paid.
- **Integer cents, CAD.**
- **Nothing is edited or deleted.** Corrections are reversing entries. The database refuses unbalanced entries and the app can't delete payments, refunds or journal lines.
- **Exactly once.** Each posting is unique per (source, event), so retries and duplicate webhooks can't double-book.

## What posts what
| Event | Debit | Credit |
|---|---|---|
| Invoice issued | Accounts receivable (total) | Service revenue (subtotal − discount), GST/HST collected (tax) |
| Payment received | Bank / Cash / Stripe balance (amount + tip) | Accounts receivable (amount), Tips owed to crew (tip) |
| Card processing fee | Bank & payment fees | Stripe balance |
| Refund (or lost dispute) | Refunds & returns (pre-tax share), GST/HST collected (tax share) | Bank / Cash / Stripe |
| Invoice voided | Reverse of "invoice issued" | |
| Expense | Expense category account (pre-tax), GST/HST paid – ITC (tax) | Bank, Cash, or Owner's equity (if paid personally) |
| Expense corrected/deleted | Reverse of the previous posting, then the new one | |

Where money lands: card → Stripe balance; cash → Cash on hand; e-Transfer, cheque, other → Bank.

## Reports
- **Profit & loss**: net revenue (revenue − refunds) − operating expenses − crew compensation.
- **GST/HST return figures**: line 101 sales, line 105 tax collected, line 108 input tax credits, line 109 net. Not filed automatically; review with your accountant.
- **Balance sheet**: assets = liabilities + equity (earnings to date included). Checked by tests.
- **Cash flow**: movements in Bank, Cash and Stripe balance.
- **Completed vs collected revenue**: see PRODUCT_SPEC §7.

## Not yet included
Bank statement import/reconciliation (table exists; UI planned), accounts payable for bills paid later, multi-currency.
