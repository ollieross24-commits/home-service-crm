# Changelog

## 2026-12-26: Stay in Squall while you call
- **Outbound → Dialer, your own phone**: on a computer, a small Squall window stays on top of the phone app (Document Picture-in-Picture: Chrome, Edge and Firefox, not Safari). It has the prospect, the script and the result buttons, and shares its note with the page.
- **Outbound → Dialer, inside Squall**: calls in the browser through the business's own Twilio account, with mute, a keypad and a call bar that stays while you open other pages. The number shown is one bought at Twilio, or their own once Twilio has checked it.
- **Which one**: each person picks per device. A computer uses its own phone app until numbers are imported, then Squall. A phone always starts with itself.
- **Safety**: the browser only says which prospect to call. Squall looks up the number itself, checks the person's access and "do not call" again at that moment, and ends a call after two hours. Calls aren't recorded.
- **Settings → Integrations → Calls inside Squall**: paste the Account SID and Auth Token once. Not tried with a real Twilio account yet. Nothing rings in Squall when somebody calls back.

## 2026-12-25: Design pass over every screen
- **Rules**: `DESIGN.md` holds the direction, type sizes, colours and patterns. New screens follow it.
- **Menu bar**: measures itself and moves what doesn't fit under "More". Before, a business with many trades lost the account menu off the right edge.
- **Text**: 9 named sizes instead of dozens of one-off pixel values. Grey, warning, success and danger text darkened to at least 4.5 to 1.
- **Words**: dates through `formatDay`, stored codes through `codeWords`, no more "-$0.00".
- **Settings** in groups, a new sign-in page, a page for when something fails to load, tags as buttons in campaigns.

## 2026-12-24: Outbound sales, client accounts, star reviews, social posts and free AI drafts
The outbound part is only for the platform owner's own agency business. Reviews, missed call texts and AI drafts are for every business. Everything that sends by itself starts switched off.
- **Outbound → Prospects**: custom fields, tags, scores, notes, to-dos, smart lists that keep themselves up to date, changes to many people at once, duplicate merging, and a full history. Each person has a consent record for email and texts.
- **Outbound → Pipeline**: several pipelines with your own stages, more than one deal per prospect, close dates and a forecast. Deals tracked before were moved into a pipeline called Sales.
- **Outbound → Messages**: email and text one person or many, now or later, with saved templates and link tap counts. Texts need clear consent and go out only during the day where the person lives. Emails carry your mailing address and an unsubscribe link.
- **Outbound → Meetings**: booking pages with your hours, notice, buffers, questions, reminders, and links to move or cancel.
- **Outbound → Meetings, groups**: a booking page can take up to 100 people for the same time, by video or in person. It shows the places left and never who else is coming. Cancel a group for everyone at once, and mark who showed up. Migration 0101.
- **Outbound → Meetings, together**: a booking page can put everyone you pick in the same meeting. It only offers times when all of them are free, and holds, moves and frees their time as one. Migration 0107.
- **Outbound → Ad results**: remembers the tap on a Google, Facebook or Instagram ad when somebody then sends a form, books, orders or joins a course, and what came of it in the 90 days after: a meeting, a new client with what they're worth, or a purchase. Google Ads can pick the results up as a file with its own password, and Meta gets them through its Conversions API once connected. Neither gets a name, email address or phone number. You choose what counts and what it's called in Google. The tap is kept in the visitor's tab until they leave their details, and deleted here after 97 days. Setting it up takes the right to export and to see everybody's prospects. The same now goes for connected apps, whose address somebody limited to their own prospects could change before. Migration 0132.
- **Outbound → Workflows, more steps**: a step can make a proposal from a template and open it for signing, ask for a payment, give or end a place in a course, mark their last meeting, stop emails or texts to them, or take them off their owner. "Skip ahead to here" moves somebody down as soon as something happens, such as a booking, and cancels what was still waiting to go out. A step that asks for money can only be added, changed or switched on by somebody who may take payments. Workflows can also start when a detail changes, a note or to-do is added, a to-do is checked off, a text fails, somebody stops your messages, finishes a lesson, gets money back, or has an order marked as sent. {{proposal_link}} works in every message, but doesn't go to an address that only a visitor typed in. No migration.
- **Outbound → Shop, options**: a product can come in sizes, colors or packages: up to 3 options and 60 combinations, each with its own price and stock, or not for sale. Buyers pick one on the product page, in a Buy section on a landing page, and for a product offered next to another. Each combination is held, ordered and taken from stock on its own, and its name is on the order, the receipt and the invoice. Saving a product no longer overwrites stock that sold while the page was open. Migration 0131.
- **Outbound → Meetings, repeating**: book a call with a client every week, every 2 or 4 weeks, or every month on the same weekday (up to 26 dates, never more than a year). The dates are shown before anything is booked, and ones that aren't free are left out. The team can move or cancel one, or that one and the rest. The client gets one email with every date and can move one, or cancel one or the rest. Workflows start once per series. Personal calendars are read six months ahead, so later dates aren't checked against those. Migration 0130.
- **Tasks that repeat** (every business): every day, week, 2 weeks, month, 3 months or year. Checking one off makes the next, and taking the check back removes it again. Migration 0130.
- **Outbound → Meetings, prices**: a booking page can have a price, with or without tax, and your own words on what happens if they cancel. People pay by card before the time is theirs, and it's held for half an hour meanwhile. If a payment comes in after the time went to somebody else, the order says so and you decide. Refunds are sent by hand from the order. Migration 0105.
- **Outbound → Meetings → Your other calendars**: each person can connect their Google, Apple or Outlook calendar by its private address. Booking pages leave out times they're busy there. Only the busy times are kept, and the address is stored encrypted.
- **Outbound → Workflows**: start on a new prospect, a form, a missed meeting, a reply, a stage and more, then text, email, wait, check something, tag or add a to-do. They can also start by themselves before a date such as a renewal, or when a deal sits still, and wait for a good hour, split people into two groups, fill in a detail, close a deal, or start another workflow. Ready-made ones are included.
- **Outbound → Pages and forms**: landing pages and forms you can put on any site, with the ad or campaign each answer came from.
- **Outbound → Pages and forms → Test**: two versions of a page, half the visitors each, with a result that waits until it's more than luck. Nothing is stored on the visitor's device.
- **Outbound → Prospects → Website report**: checks the front page of a prospect's website for up to 13 things and makes a page to send them, with your name, their Google preview, and what to fix first. The dialer shows the top three problems. A landing page template lets visitors check their own site.
- **Outbound → Pages and forms → Form**: questions in steps, and follow-up questions that only show after certain answers.
- **Outbound → Pages and forms, Meetings**: a QR code to print for each page, form and booking page.
- **Outbound → Prospects, files**: photos and PDFs on each prospect, up to five attached to an email (3.5 MB together), and trigger links that open a file for as long as the link exists.
- **Outbound → Prospects, other people there**: the office manager, a partner or whoever picks up the phone, each with their own number, email, consent and stops. One tap makes somebody else the main contact. Texts from any of them show on the prospect, the dialer lists them under the main number, and merging two prospects keeps both. An address that asked to stop stays stopped, even on a new record.
- **Outbound → Prospects → Import a list**: any CSV, or rows pasted from a spreadsheet. You say what each column is, with a first guess for GoHighLevel exports, and can make a field on the spot. People on file are left alone or get their blanks filled in, a "do not call, email or text" in the file always counts, and an import can be undone. Importing never sends anything, starts a workflow or records consent. The top search finds prospects and the people there.
- **Outbound → Prospects, email replies**: an answer to an email shows on the prospect's page by itself, next to what was sent, moves workflows that wait for one, and notifies whoever wrote. It comes in through the free receiving address of the platform's Resend account, as a second reply address after the business's own, so the business's mailbox still gets everything. Out of office notes don't count, a plain "unsubscribe" stops their emails, a sender whose own mail service disowns the email is marked, and answers you send with "Reply all" from your mailbox show as yours. Off until it's switched on under Settings, Squall admin, and a test email came back. Migration 0111.
- **Outbound home, waiting for an answer**: everybody who wrote by text, email or website chat and hasn't heard back from a person, longest wait first. A person's text or email, a call that reaches them, a booking, closing the conversation or "Done" takes them off; automatic messages don't, and neither does one that fails to send. It's also a filter for prospects and a check in workflows, with a ready-made workflow that alerts you after an hour. Migration 0112.
- **Outbound home, goals**: dials and meetings a week and new monthly revenue a month for each person, next to what they did. The home page's week now starts on Monday for this, and the numbers at the top say "in the last 7 days". Setting goals and seeing other people's revenue needs access to reports. Migration 0112.
- **Outbound, sharing prospects out**: a workflow step can hand new prospects to several people in turn (whoever got somebody longest ago is next, people who left are passed over), a ticked or filtered group can be split evenly, and a prospect's owner can be changed on its page. Open deals that were with the owner before go along; won deals stay with whoever won them. Migration 0113.
- **Outbound, callers only see their own prospects**: one switch, off by default, under the three dots on Prospects. It's for people who can't see reports. They see their own prospects, ones without an owner, and ones they have a meeting, an open deal, a to-do or a conversation with. The database enforces it for everything they read (row-level security, migration 0114), and every change is checked for ids that aren't theirs. Alerts about a prospect only go to people who may see it. They can take a free prospect or let theirs go, but not hand them to others or change workflows. **For new tables**: anything with a `prospect_id` needs the `only_mine` policy and a line in `app_not_theirs`; a test fails without them.
- **Outbound, sending in batches**: a bulk email or text, or adding many prospects to a workflow, can go to some people at a time (every 15 minutes up to every week, optionally only Monday to Friday from 9 to 5 in the business's time). Each message gets its own time when it's written, so stopping, consent checks and the daily email limit work as before. Nothing is planned more than a year ahead. Migration 0115.
- **Outbound home, your own way**: each person can leave cards out, change their order and show how many prospects are on up to eight smart lists. New cards show somebody's own meetings in the next seven days and their to-dos for prospects. Without a saved layout the page looks as before. Migration 0116.
- **Website forms as a pop-up** (every business, and Outbound forms): `embed.js` opens a form over the page with `data-popup` (`after:8`, `scroll:50`, `leave` or `button`), or from any element with `data-open-form`. Who closed it or sent it in is remembered in the visitor's own browser only. It's a real dialog: Escape and the X close it, and a tap beside it only does when nothing was typed. The form editors write the code. No migration.
- **Outbound → Messages → Saved details**: words written once (an offer, a price, a web address) and used in messages, workflows, pages, scripts and proposals as `{{saved.name}}`. They're filled in when a message leaves or a page opens. One can't be deleted while something uses it. They don't work in form questions or in the permission line, so what somebody agreed to stays as it was. Migration 0117.
- **Outbound → Pages and forms → Form, points**: choices on a form can give points, which add up to the prospect's score. Filling the form in again replaces the earlier points. The next page, booking page or website can be kept for people with enough points. The workflow step Change their score adds or takes off points. Until now nothing changed a prospect's score, so it always read 0.
- **Outbound → Pages and forms → Form, quiz results**: a form whose answers give points can end with a result, up to eight of them, each from a number of points up. A result has a title, advice, an optional button (booking page, own page or website) and a tag, and the visitor's points can be shown. The result is kept with the answers and in the history, can also be saved in one of your own text fields, and is counted in the page's numbers. Doing the quiz again swaps the tag and the saved result, but never overwrites what the team wrote in that field. Points and the other results stay on the server until the form is sent. There's a ready-made Score quiz. Migration 0123.
- **Outbound → Pages and forms → Countdown**: a landing page section that counts down to one date and time, the same for every visitor, with the date and time zone written out. When it's over the page shows your closing words or leaves the section out. No migration.
- **Outbound → Workflows, score**: a workflow can start when a prospect's score reaches a number. It starts on the way up only, from form answers or from the step Change their score. No migration.
- **Outbound → Workflows, wait until something happens**: a step that holds somebody until they book, fill in a form, tap a trigger link, get a tag, buy something and more, for as long as you choose. One branch runs as soon as it happens, the other when the time is up. It counts from when they reach the step. When the thing it waits for would normally take them out of the workflow, like a booking, they go on instead. No migration.
- **Fixed**: connecting Resend or an email domain now says what's wrong instead of "Something went wrong".
- **Fixed**: editing a prospect no longer wipes where they came from.
- **Outbound → Messages, ready-made**: 13 emails and 7 texts to start from in every message box, with your booking page filled in, and a button that saves your own words to use again.
- **Outbound → Messages**: a bulk email can have two subjects. Half the people get each, and the results sit side by side.
- **Outbound → Messages → How emails look**: emails to many, workflow emails and meeting confirmations can carry your logo and brand color. Any email can have buttons, a preview, and a test sent to yourself. Emails to one person stay personal.
- **Outbound → Connected apps**: other apps send prospects in through a private address, and a workflow step sends them on, both through Make or Zapier.
- **Outbound → Proposals**: one-time and monthly prices, optional extras, online signing, then a customer and draft invoice in one step.
- **Outbound → Proposals → Paid when they sign**: a share of the one-time price, the first month, or both, by card right after signing. Signing makes the customer and an open invoice for the whole amount, and the card payment is a part payment on it. Only an email address decides whether somebody is already a customer. Somebody without the right to make invoices can only use terms that are already on the proposal or in a template. Workflows can start on "They pay for a proposal". Not tried with real Stripe yet.
- **Outbound → Prospects → Payments**: ask somebody for any amount by link, with or without tax, by email, by text or by hand. They pay by card on Stripe's page, and only then is there an order, a paid invoice and a receipt. Trying again closes the payment page from the last try, a canceled request can't be paid, and if somebody does pay twice or pays while it's being canceled, the order says so. It needs the right to take payments. All of them are in the Shop under Requests. `{{payment_link}}` puts the newest unpaid one in a message, and nothing is sent when there is none. Workflows can start on "You ask them for a payment", with a ready-made reminder. Not tried with real Stripe yet. Migration 0119.
- **Outbound → Pages and forms → Pictures**: a library of every picture on the pages, blog, courses and shop. Upload several at once, search, name them and say what they show, and pick one again in any editor. Each says where it's used. One that's in use can't be deleted, also not while a page with it is being saved. Pictures nothing uses are no longer deleted by themselves after a day; they're kept, up to 500, until somebody clears them out. The same picture twice is kept once. Closing a dialog anywhere in Squall now puts the keyboard back where it was. Migration 0120.
- **Outbound → Pages and forms → Visits**: for each page and form, visits and answers by day, where people came from (worked out from the link and the site they were on), phone or computer, and how many started the form, sent it, had a meeting and became a client. Also the pages after it in a funnel, and a link maker for one flyer or ad. Visits are only kept as daily counts. A form that is sent in also keeps its source and whether it came from a phone. Sources count from this version on. Migration 0121.
- **Outbound, pictures in emails**: any email to prospects (one, many, saved, workflow or proposal) can show up to ten pictures from the library, each with words for people who can't see it and, if wanted, something a tap opens. Each picture gets a JPEG copy for this, at most 1200 pixels wide, because Outlook on Windows can't show WebP. A picture that a saved email, a workflow or a waiting email uses can't be deleted; for one that already went out there's a warning. Texts can't carry pictures. Migration 0122.
- **Every business, emails that come back**: Resend tells Squall when an email bounced, was marked as spam or was held back, matched by a tag on each email. A bounced address gets no more emails from that business, except about somebody's own Squall account, until somebody presses "Try this address again" (three times at most, which also takes it off Resend's own list) or changes the address. Marked as spam is for good, and stops emails to that prospect. A full mailbox and other passing trouble only marks that one email. It shows on the customer and the prospect, in bulk results and outbound reports, as a filter for prospects ("Email doesn't work") and as something that starts a workflow. The sender hears about emails written by hand, proposals and meeting emails, and people who see invoices or estimates about those. It shares one webhook with email replies, is switched on when Resend is connected, and has its own card under Settings, Squall admin. Emails sent through a business's own Gmail aren't covered. Not tried with real Resend. Migration 0124.
- **Every business, email addresses checked early**: every email box, on public pages too, asks "Did you mean ...?" for a slip like gmial.com. Before a bulk email goes out, the dialog lists misspelled addresses with one button to fix them. An address whose domain takes no email at all is left out and says why. It can't tell whether one person's mailbox exists. When a lookup fails, the email goes out as usual. Migration 0125.
- **Every business, notes for the team**: a conversation in the inbox has a Note tab next to the reply. Notes are kept in a table of their own, so they can't be sent, shown to a website visitor or used in a reply the AI drafts. Typing @ offers teammates, who get an alert, in these notes, in notes on customers, leads, jobs and prospects, and in the team chat. Somebody who can't open the page gets no alert, and the writer is told. A mention in a private group no longer alerts people outside it. Conversations with more than 500 messages now show the newest ones instead of the oldest. Migration 0126.
- **Every business, change history**: Settings, Change history says in plain words who added, changed, deleted or downloaded what, with the old and the new value. It can be narrowed down by person, kind, action and day, and opened for one customer, lead, estimate, job, invoice or prospect. It now covers leads, gift certificates, deleted notes and files, and nearly everything in Outbound, and it no longer stores keys, private links or the words of notes. People only read about things they can open. Changes to affiliates and client accounts used to be written down without a name. Migration 0127.
- **Outbound → Prospects → Client page**: one private link per client that shows what they were sent or bought: proposals, what's left to pay, receipts, subscriptions, meetings, courses, and files somebody put there. Drafts, notes and scores never show. The link goes out by email or text, as `{{portal_link}}` in any message, or by copying it. It can be replaced, which ends the old one at once, or turned off. Somebody who lost it asks for it at `/client/find/<business>`; it's only emailed to an address that had it before and is still on that client's record, and the answer is the same for every address. An email address or phone number that a visitor filled in on an existing record is marked, and the link doesn't go there until somebody on the team says it's theirs. The history says when a client opened the page, once a day at most. Web addresses no longer go along to Cloudflare with what the AI reads. Migration 0128.
- **Outbound → Prospects → Client page, files from clients**: write down what a client has to send, and it waits on their page until a file comes in for it. They can send anything else too. PDFs and pictures only, checked by what's really in the file, up to 4 MB each (big phone photos are made smaller first), 40 a day and 60 in all per client. The files are kept with the prospect and only the team can open them; the page lists the names. One alert per batch, also when the browser says nothing about it. New in workflows: the step "Ask for files", "They send you a file" as a start and as something to wait for, and the ready-made "Collect files from a new client". Migration 0129.
- **Outbound → Pages and forms, photos and files**: a question kind that takes up to five PDFs or pictures, also in pop-up forms, forms on another website and under blog posts. Nothing leaves the visitor's device until they press the button; then each file goes ahead by itself (`/api/form-file/<form>`, 4 MB, big phone photos are made smaller first) and the form trades signed names for them. They are normal prospect files with kind `from_form`. They don't show under "Files you sent" on a client page, because anybody can type a client's email into a form. Files whose form never came are deleted by the daily job after a day. There's a new ready-made "New client form". No migration.
- **Outbound → Reports**: activity, how far prospects get, sources, ads, team, messages, meetings and lost reasons.
- **Outbound → Reports → Get this by email**: the main numbers in your inbox every Monday or on the 1st, next to the stretch before. Each person turns it on for themselves.
- **Outbound → Clients**: sell Squall on your own plans. Open accounts for clients from a template, share a sign-up page, and see who is on a trial or paying.
- **Outbound → Affiliates**: people who send you clients for a commission. Each gets a link, a private page with their numbers, and a record of payouts. Commission comes from what clients really paid in Stripe, before tax, and shrinks when a client is refunded. Squall never moves the money.
- **Outbound → Courses → Discussion**: people taking a course ask questions and answer each other, about the course or one lesson. Off until you turn it on for a course. The first thing somebody from the public page writes waits for your OK, others only see a first name with an initial, and web addresses in what they write are never links. You answer, pin, take down, or stop somebody writing. Somebody who asks for it hears about replies, by email or inside Squall for clients. Migration 0103.
- **Outbound → Shop**: products with a fixed price, sold from a shop page, from their own link, or in a Buy section on a landing page. Buyers pay by card on Stripe's page. After that the order page gives them what they bought: a link, a place in a course, a time to book, or your own words. Stock, shipping, tax, discount codes, and one suggested product at checkout. What's in an order is held for a while during payment, and is for sale again if they leave. Each sale makes a paid invoice and shows in the prospect's history. If a payment doesn't match the order, or a receipt can't be emailed, the order says so. No payments that repeat, and no bank debits. Not tried with a real Stripe account yet. Migration 0104.
- **Outbound → Shop → Subscriptions**: a product can be paid every month or year, until the buyer stops or for a fixed number of payments. Stripe charges the card, and Squall asks Stripe how each one stands, so nothing is lost when a message from Stripe doesn't arrive. Each payment makes an order, an invoice and a receipt. Buyers change their card or stop on their order page. A declined card sends the buyer one email for each bill and alerts the owner. When the payments end, what was paid for monthly is no longer handed out, and a course it opened closes. People who pay yearly get an email about 45 days before the next payment. Workflows can start when a payment fails or a subscription ends. A business can't be deleted while people still pay it. Migration 0106.
- **Outbound → Blog**: posts with headings, lists, pictures and videos, started from an outline or a free AI draft. A post can't go out while it still has a gap to fill in. It goes out now or on a date, shows up for search engines, and ends with a form, a booking button or a link to a page. Prospects from a form carry the post they came from, and old links keep working when an address changes. The blog lives on Squall's address, not on your own domain. Migration 0102.
- **Outbound → Courses**: lessons with video, text, pictures, links and quizzes. Share a page anyone can join from, show a course under Training in client accounts, or send it in a message. Each person has their own link and progress, and can earn a certificate.
- **Outbound → Pages and forms → Your web address**: landing pages, booking pages, the shop, the blog and courses on an address of your own. `src/proxy.ts` looks at the address of a request and opens only that business's public pages and private links there; the app, its sign-in and every other API answer "not found". The address counts once Squall reached itself through it, and it's checked again every day. Adding it to Vercel and to the domain's records is done by hand, and `APP_URL` has to be set first (see DEPLOY.md). Migration 0118.
- **Growth → Social posts**: a calendar for Facebook, Instagram, Google Business Profile, Nextdoor, LinkedIn, TikTok and X. Ready-made posts, separate words for each page, before and after pictures made from job photos, repeats, and links to the quote form that count requests by page. At the planned time you get a reminder, then copy or share the post. Posting without anyone touching it is optional and goes through the business's own Make or Zapier.
- **Growth → Reviews**: customers tap a star. Four or five leads with Google. Three or fewer asks what went wrong and alerts you. The Google link is always on the page, because Google doesn't allow asking only happy customers. **On your website** shows the reviews you pick on your own site, with the customer's yes and the average of every rating.
- **Settings → Lead response**: text back after a missed call, in your own words, one text a day per caller.
- **Settings → Integrations → AI drafts**: free drafts for replies and prospect summaries through your own Cloudflare account. Nothing is sent until a person presses send.
- **Settings → Website chat**: a chat button for the business's own website, one line of code. Messages land in the Inbox and new people become leads (prospects for the agency). Replies show in the visitor's window, and can also go by text if they asked for that.
- **Safety**: a number that replied STOP can't be texted until it replies START, even without a customer record.
- **Fixed: referral cards by themselves**: with "Give a customer their cards by themselves" on, no cards were made, because the event processor handed consumers the time of an event as text and the check on its age failed. It now hands over a real date.

## 2026-12-05 — Email estimates and invoices from your own Gmail
- **Email** on an estimate, invoice or service plan opens a ready-written message in Gmail (or your phone or computer's mail app) with the customer's address, subject and link filled in. Press Send there: it comes from your own address and replies land in your inbox. Squall marks the estimate or invoice as sent; a draft invoice is issued first. Invoices with a balance get a payment reminder instead.
- Businesses no longer email customers from Squall's shared address. Squall only sends customer emails itself (including automations and campaigns) once you add and verify your own domain in **Settings → Integrations → Email**. Until then, automatic emails are saved with "Connect your email domain" as the reason; texts still go out.
- Sign-in and password emails, team invitations and alerts to staff still come from Squall.

## 2026-12-04 — Team pay, goal planner, invoice designs, delete your data
- **Payroll → Team pay**: see and edit everyone's pay in one place: hourly, guaranteed wage, % of job, % commission and per-job. A **guaranteed wage** pays the greater of what someone earned (commission, % of job, per-job and hourly) or their hours × that wage. When it's higher, the pay stub shows a "Top-up to guaranteed wage" line.
- **Settings → Goals & growth → Plan your goal**: set a monthly or yearly revenue goal. Squall shows how many houses a day, a week and a month it takes, how many techs, and how many quotes a week at your quote close rate. Each house can also sign a service plan: set your **service plan win rate** (30% to start, change it any time) and plan price. The plans they sign count toward the goal, so a higher win rate means fewer houses to book. It ends with step-by-step how to get there.
- Revenue walls go from six to eleven ($5k to $420k a month), each with what usually gets a business past it. The dashboard shows how to break the next one.
- Planned changes ask plain questions ("houses a day for a new tech", "quotes a week for a sales rep") and work out the dollars from your average job and win rate. No more guessing a percent. The yearly forecast now adds the service plans your win rate signs from your current pace of jobs.
- **Settings → Invoices & estimates**: pick a layout (Classic, Modern, Bold, Minimal), your colour (or your brand colour), a clean or classic serif font, which columns show, the titles, a thank-you line, a footer for licence and business numbers, and default terms. A live preview shows the result. Customers see the same design on their link and when printing, and get a **Print / save PDF** button.
- **Account → Delete my account**: removes your login, signs you out everywhere and takes your name and email off the record. A business you run alone is deleted with it. **Settings → Delete business** (owner only): shows what will be removed and offers exports first. It cancels the Squall plan and deletes every customer, job, invoice and file. Both ask for your password, and deleting the business also asks for its name.

## 2026-12-04 — Plan page in settings
- **Settings → Plan** (every business): your Squall plan, what it costs (after any discount), how many active people you have and where the next plan starts, trial end or renewal date, and every plan side by side with what it includes.
- Owners can subscribe, open "Card and receipts" (Stripe's billing page), cancel at the end of the billing period, and undo a cancel with "Keep my plan". Others see the plan but can't change it.
- Switching between a service and a vending plan is done by changing what your business does, on the same page.
- **Settings → Card payments** is the new name for the page that connects your own Stripe for customer payments. The trial and payment banners now link to Plan.

## 2026-12-04 — Revenue page in Squall admin
- **Squall admin → Revenue**:
  - **MRR**: what paying businesses are billed each month after discounts, with the change over the last 30 days.
  - **ARR**: MRR × 12.
  - **Income**: what Stripe collected on subscriptions this month, last month, so far this year and over the last 12 months, before Stripe's fees.
  - **Charts**: income by month, and MRR over time. MRR is saved once a day from now on, so that line fills in as days go by.
  - **Breakdowns**: MRR by plan, the average per business, what discounts cost each month, what the businesses on a trial would add if they all subscribe, and the top paying businesses.

## 2026-12-04 — Squall admin console; phones never zoom or scroll sideways
- **Phones**: pages no longer zoom in when you tap a field, pinch-zoom is off, and nothing scrolls left or right. Only up and down.
- **Squall admin** (account menu → Squall admin, for Squall staff only):
  - **Overview**: monthly revenue from paying businesses (after discounts), how many are paying, on a trial, new this month, free, cancelled and suspended.
  - **Businesses**: search by business, owner, email or phone, and filter by status. Each business shows its plan, trial, discount, people and history. Staff can edit its name, email and phone, keep a private note, add trial days, give a percent-off discount for some months or for good (it goes on their Stripe subscription or their checkout), make it free for good, and suspend it with a reason. A suspended business can sign in and look but can't change anything, and sees why.
  - **People**: search everyone, edit a name, sign someone out on every device, or ban them with a reason. A banned person is signed out at once and can't sign back in.
  - **Staff**: add people as Owner, Admin, Support or Viewer. Owners do everything; admins handle comps, discounts, suspensions, bans and support staff; support edits details and extends trials; viewers only look. Squall always keeps at least one owner.
  - **Activity**: every change staff make, with who made it and when.
- Fixed: opening a demo business no longer gives someone Squall admin, and no longer makes their next business free. Demo and comped businesses are now "free (comped)". They're never charged, and their card payments don't go through Squall's own Stripe account.

## 2026-12-04 — Facebook and Instagram ads send people to your Squall form
- **Settings → Forms → (a form) → Use in Facebook and Instagram ads**: copy the ad link and paste it as the website URL in Meta Ads Manager. Meta fills in the campaign and ad names, so each lead shows which ad it came from.
- Leads from ads are credited to Facebook or Instagram automatically (from the link's tags, or Meta's click id), whatever the form's usual source is. Google Ads clicks are credited to Google the same way.
- **Settings → Integrations → Facebook and Instagram ads**: add your Meta Pixel ID. Your hosted forms then report each new lead to Meta, so it can show your ads to more people like the ones who asked for a quote.

## 2026-12-04 — Team profiles and a booking page for customers
- **Account → Your profile**: everyone can add a photo, a title, years in the trade and a short bio. Managers can edit anyone's. Photos are resized on the phone before upload and kept out of the audit log.
- **Customer booking page**: on any job, **Customer link** copies (or shares, on a phone) a private link for the customer. It shows the date and time window, the address, who's doing the work with their photo and bio, who booked it, the price breakdown with tax, a link to the invoice once there is one, your terms and your contact details. While the job is booked and not yet confirmed, the customer can tick the terms and confirm it.

## 2026-12-04 — Free after the trial: look around, vending's first location stays free
- Every new business gets 14 days with everything on. After that, without a plan, nothing is locked away: the dashboard, records and reports stay open to look at, and a banner explains. Adding or changing things asks for the plan. Billing, notifications and the business's own settings still save, so they can subscribe and tidy up.
- **Vending**: after the trial, the first location stays free for good, with its machines, slots, stock, visits, revenue and margins. A second location, routes, host payouts and the rest of the app need the $25 plan.
- **See a demo**: owners still on a trial (or past it) see "See Squall fully loaded" on the dashboard. It opens a made-up business with a year of jobs, customers, sales and payroll (one per person). Demo businesses never send texts or emails and can't connect Stripe, and a banner says you're in a demo.
- Nothing changes until subscriptions are switched on in Squall admin.

## 2026-12-04 — Growth plan for the forecast; schedule scrolls the whole day; demo payroll
- **Settings → Growth plan**: tap the months you close for weather, and add what's coming (for example "August: hire a 2nd tech", "Hire a sales rep", a new truck or a price rise) with how much each lifts revenue. Each kind starts with a typical lift you can change. The 12-month forecast puts nothing in closed months, leaves past closed months out of your growth rate, and lifts revenue from each change's month: half in the first month, all of it after. Planned changes show on the forecast chart, and the dashboard links to the plan.
- **Schedule**: the week and day grids now cover the whole day. They open just before your opening time, and you can scroll earlier or later.
- **Demo businesses** now include payroll: profiles and pay rates for the team (hourly, plus commission for the sales rep) and ten weeks of approved clock-ins, so a pay run can be tried end to end. If your own business has verified CRA tax tables, the demo gets a copy so deductions show. The demo also has an example growth plan (a 4th tech in four months).

## 2026-12-04 — Connect texting and email in a few clicks; Squall admin and demo businesses
- **Settings → Integrations → Texting (Quo)**: choose **Connect Quo**, paste a Quo API key, and Squall brings in your numbers and sets up incoming texts for you. Quo has no "sign in with Quo" button for other apps, so the key is the one thing to paste. If Quo doesn't hand back the webhook's signing secret, the card asks for it. Disconnect at any time.
- **Settings → Integrations → Email**: every business can send straight away from Squall's shared address under its own business name, with replies going to the business. To send from your own domain, type it in; Squall adds it and shows the DNS records to copy (tap to copy), and **Check records** verifies them.
- Stripe card payments can be connected right from the Integrations page; it goes to Stripe and comes back.
- **Settings → Squall admin** (platform owner only):
  - **Squall subscriptions**: one click creates the plans in Stripe (Service Solo $30, Team $50 for up to 5 people, Crew $100 for 6 to 15, Vending $25 a month) and the payment webhook. Nobody is asked to pay until this is on. A business's plan follows its active team size automatically.
  - **Shared email**: paste a Resend key and the address to send from; Squall shows the DNS records for that domain.
  - **Demo businesses**: builds a full made-up business (150 customers, 14 months of jobs and sales with busy summers, invoices, leads, estimates, service plans, expenses, a team and door-knocking pins) and opens it. It's free and appears in the business switcher. Remove it when done.
- Removing a business no longer fails on its audit history (migration 0041).

## 2026-12-04 — Choose whose jobs and customers each role sees
- In **Team → Access**, editing a role now asks one question for **Jobs** and for **Customers**: see **All**, only their own (**Assigned only** for jobs, **On their jobs** for customers), or **None**. This replaces the two overlapping "View all jobs" and "View assigned jobs" boxes.
- **Assigned only** jobs means the jobs they're assigned to, sold or booked. The schedule, My day, job pages and shared job cards in chat all follow it.
- **On their jobs** customers is new: they only see customers who have a job they can see, in the customer list, search, pickers, customer pages and shared cards.
- Built-in roles keep what they had. Technicians already see only their assigned jobs; set Customers to **On their jobs** on the Technician role if they shouldn't see everyone.

## 2026-12-04 — Dashboard: pick what to chart, and a 1-year forecast
- The dashboard's money panel now has the measures along the top: **Revenue**, **Profit**, **Expenses**, **ARR** (the yearly value of your running service plans) and **Collected**, each with its total. Pick one to chart it for the day, week, month or year.
- Money in and out shows as bars; ARR shows as a line, since it's a level that rises as plans are signed and falls as they end.
- **Next 12 months** is a forecast of your revenue for the coming year. It unlocks once you have three months with finished jobs. It works out how fast you're growing from your own months (and, after two years, your busy and slow seasons), and shows a likely range around it.
- It knows the usual revenue walls for a service business: about $10k a month (one person doing the work), $25k (a full crew), $50k (a second crew and someone booking), then about $1M, $2M and $5M a year. Growth slows as you get close to a wall and jumps for a few months once you push past it. Each wall shows whether you've broken it, when the forecast expects you to, or that it's further out.
- **Beat your forecast**: the forecast is always a goal. It shows what this month was expected to bring in (worked out from the months before it), how much is in so far, and whether you're on pace, ahead or behind.
- The monthly goal now fills a ring. The panel was rearranged and restyled.

## 2026-12-04 — Feels more like a phone app
- On a phone, every pop-up form now rises from the bottom as a sheet, like on an iPhone. Pull it down by the top bar to close it; a quick flick closes it and a short pull springs back. It follows your finger and slows down if you pull it up. Its buttons stay pinned to the bottom of long forms.
- The **More** menu works the same way, and it slides back down when it closes instead of disappearing.
- Buttons react the moment you touch them, and small buttons get extra invisible room on touch screens so every one is at least 44 points to tap.
- Headings are set slightly tighter, the way large text is set on Apple devices.
- Settings on your phone or computer are respected: **Reduce motion** turns the sliding and springing off, **Reduce transparency** makes the top and bottom bars solid, and **Increase contrast** adds solid bars with stronger borders.
- Double-tap zoom no longer delays taps.

## 2026-12-03 — Availability, team chat with shared cards, drawn territories
- **Availability** (under Work): everyone gets a calendar of the days they can work. Tap one or more days, choose any time or set hours, add a note, and save. The same screen asks for days off, and **Every week** keeps your usual days. Usual days show lightly, added days solid, time off crossed out.
- Owners and office staff open Availability on the whole team: a week with everyone's hours, how many people can work each day, and a link into each person's calendar to add or remove days for them. You get a notification when someone adds days.
- **Team chat** has its own spot under Work. **#general** is the whole team's group chat. **New group** makes a chat with just the people you pick, and everyone in it is notified of new messages. Tap anyone's name to message them directly. On a phone the chat opens on a list of conversations with the latest message, like a messaging app.
- Share a customer, job, lead, estimate or invoice in any chat with the paperclip. It shows as a card people can tap to open, if their role lets them see it. Technicians can only share jobs they're on.
- Messages read as bubbles, grouped by person and day.
- Territories: press **Territory** and draw around the area with your finger or mouse. The line is smoothed into a clean outline with a dot on each corner that you can drag to fine-tune. **Redraw** starts over, and **Tap corners** is still there if you'd rather place points one by one. The map stops panning while you draw.
- **Edit** on a territory now lets you change its shape the same way, as well as its name, rep and colour. Drawing an area to text works the same way.

## 2026-12-03 — Automations you build step by step
- Each automation opens in a builder: the trigger at the top and its steps underneath as blocks joined by lines. Drag a step from the left onto the canvas, or tap it to add it to the end already connected. Drag blocks around to arrange them. Drag from a block's bottom dot to another block to connect them; tap a line to remove it. Delete removes the selected block and joins the steps either side.
- Steps: **Send message**, **Notify admin**, **Create task** (with who and when it's due), **Notify team** (everyone, office, technicians or sales reps), **Wait** (minutes, hours or days) and **Stop if they reply** (waits, then ends the sequence if the customer texted back).
- The text and the email are edited separately, on their own tabs, each with an on/off switch, buttons to drop in fields like first name or estimate link, and a live preview with sample details. With both on, choose whether the email only goes when the text can't, or both go. **Send me a test** sends it to your own phone and email.
- Versions: **New version** copies the one you're looking at so you can try changes without touching what's running. **Make live** switches new runs over; runs already under way finish on the version they started with.
- Anything that would stop a version from working (a step that isn't connected, an empty message, a loop) is listed in plain words and Save waits until it's fixed.
- The automations page shows each one as a card with its steps, an on/off switch and which version is live. History shows every step that ran.
- Existing automations keep working: each became Version 1 with its old message.

## 2026-12-03 — Territories, knock timing and knocking sessions
- Territories are coloured by when they were last worked: red **Don't knock** for 3 months, amber **Almost ready** from 3 to 4 months, green **Good to knock** after that. Each one has its name and state on the map.
- Switch the map's door colours from **Outcome** to **Knock timing** to see the same rule door by door. Only doors that were knocked show red; houses with no pin haven't been knocked and are fine. Tap a door to see when it's ready again.
- A territory counts as worked whenever a door inside it is logged. **Worked today** marks it by hand.
- The new **Territories** tab lists every area with its state, who it's assigned to, the doors logged inside and buttons to show it, edit it (name, rep, colour), text it or delete it. Assigning a rep sends them a notification.
- Sales reps only see the territories assigned to them, and their map opens on them.
- **Start knocking** starts a session: pick 1 to 4 hours or no set end. A timer sits in the corner of the map with doors and doors per hour. Tap it for the full session: time left, doors, talks, sales, revenue quoted, per-hour rates and the streets you've worked, with **Keep knocking** and **Stop**. Your location is shared with the office while you're out.
- The **Sessions** tab keeps every session: you see yours, owners see the whole team.
- **Text an area**: outline houses on the map or pick a territory. Squall counts who can be texted there (customers who allow texts and leads who agreed to hear from you) before you write the message, and adds "Reply STOP to opt out."
- **My day** now only shows for technicians and sales reps.

## 2026-12-03 — Photos on website forms
- Website forms have a new **Photos** question. Customers can take pictures or pick them from their phone (up to 6). Each photo is shrunk on their phone before sending, so it goes quickly even on mobile data.
- New forms include "Photos of the job (optional)". To add it to an existing form, open the form and add a question of type Photos.
- The photos show on the lead under **Photos**. Tap one to see it full size.
- Uploaded files (job photos, receipts, logos and form photos) are now kept in a private storage bucket in your Supabase project, so they survive restarts and redeploys.
- Fixed: the "send me offers" tick box on forms drawn on your own website wasn't being saved.
- Fixed: on sign-up, the cursor could jump back to the first box while you were typing in another one.
## 2026-12-05 — Installs, takedowns and light storage
- **Lighting → Installs & takedowns** lists every house with Christmas lights booked for the season. Jobs with the Christmas Lights service show up by themselves.
- **Make takedown jobs** creates the takedown for every house that doesn't have one (or one at a time), with the storage spot in the crew's instructions. Each house shows where it stands: install booked, up, takedown booked, taken down.
- Each house records whose lights they are, how many feet, what goes up and where they're stored. Next season's install picks those up automatically.
- **Permanent systems** keep their install date, warranty end and controller or app.

## 2026-12-05 — Light mockups on a photo of the house
- **Lighting → Photo mockup**: take or choose a photo of the house, then tap along the roofline to draw lights. Pick C9 bulbs, mini lights, permanent pucks, icicles or garland; warm or cool white, multicolour, red & green, candy cane and other sets, or any colour for permanent lights; steady, pairs or every-third patterns; bulb size per strand.
- Sliders turn a daytime photo to evening, set the photo's brightness and the glow around each bulb.
- **Save mockup** keeps the picture; **Download** saves a copy to share by text or social media.
- **Show on a quote** puts the mockup at the top of the customer's online quote, so they see their own house lit up before they accept.

## 2026-12-05 — Car detailing: vehicles and prices by size
- **Detailing → Vehicles** keeps each customer's vehicles (year, make, model, colour, plate, notes). The size is picked from the make and model (a RAV4 is a small SUV, an F-150 a full-size truck, a Sprinter oversize) and can be changed.
- **Prices by vehicle size** sets each detailing service's price for cars, small SUVs, large SUVs and trucks, and oversize vehicles. A blank size steps up from the car price. Condition extras (pet hair, heavy dirt, odour, stains) have their own prices.
- **Quote** on a vehicle: tick the services and any condition extras, see the total for that size, and make an estimate in one tap.
- A customer's page shows their vehicles when the business does detailing. The Vehicle check-in checklist (walk-around photos, existing damage, sign-off) comes with the trade.

## 2026-12-05 — Bin cleaning: plan around garbage day
- **Bins → Pickup schedule** imports your city's garbage schedule: a GeoJSON map of collection zones from its open-data site, a spreadsheet with Street and Day columns, or a calendar file (.ics) of pickup dates. Or draw an area on the map and pick its day.
- Areas can be every week or every other week, and holiday changes move or cancel a pickup.
- Customers are placed in an area by their address (inside the outline, or by street name). Each gets a clean date: pickup day after the truck, or one or two days later (your choice).
- The next two weeks show which areas the truck visits each day and how many bins to clean. **Book** opens a new job on that day; customers already booked show it.

## 2026-12-04 — More trades under one business, and measuring houses for lights
- Sign-up asks which trades you run and you can tick more than one: exterior cleaning, holiday & permanent lighting, trash bin cleaning, car detailing and vending. Each trade adds its own starting services, checklists and first-week steps. A short extra step asks how you work (seasonal or permanent lights, mobile or shop detailing, and so on).
- Settings → **Services & trades** switches trades on or off later.
- A second business name is the secondary plan: it's billed as an extra on the first business's subscription, and you confirm the charge before it's created. Owners with more than one business can archive one from Settings.
- **Lighting → Measurements**: find a house on the satellite map and trace eaves, ridges, peaks, hips, walkways and arches. Peaks and hips are corrected for the roof pitch, arches use their width and height, and corners, trees, bushes and wreaths are typed in. Footage and price add up as you draw.
- **Lighting prices** sets a price per foot for each kind of run, separately for seasonal and permanent lights, plus extras for two-storey and steep roofs, a waste allowance and a minimum job price.
- **Make a quote** turns a measurement into an estimate with one line per kind of run.

## 2026-12-03 — A phone layout that feels like an app
- On phones and tablets the icon strip down the left is gone. A floating bar along the bottom holds Home, Schedule, Inbox and Map (whatever your role can open), and **More** slides up a sheet with every section and the business switcher.
- The top bar shows the business name with round search, create, notification and account buttons.
- Home has a row of quick-create buttons (Job, Estimate, Invoice, Expense, Customer, Lead) under the greeting.
- The door-knocking map and the inbox leave room for the bar, so nothing hides behind it.
- Schedule opens on today on a phone: a strip of the week's seven days along the top (a dot marks days with work), then that day's jobs as a list in time order with times, address, crew and status. Tap a day to switch. Week, month and revenue are still one tap away.

## 2026-12-03 — A quicker sign-up and a first-week checklist
- Sign-up asks one thing per screen with a progress bar along the top: what kind of business, what you offer, how big the team is and what you want sorted first. Single-choice answers move on as soon as you tap them. Team size and goal can be skipped.
- Then the business name and address, a short summary of what's been set up for you, and only then your name, email and password.
- The services you pick become your price book (nothing picked means the usual four).
- The dashboard's ten setup chips are now **Your first week**: up to five steps in the order that suits what you picked, with the next one open and a button to do it. Logo, review link and email sending sit underneath as small links. **Hide** puts it away.

## 2026-12-03 — Faster door logging, lead pins that follow the address
- Dropping a door on the map: tap the map (or Door here) and a pulsing pin appears. It isn't saved until you pick what happened. Drag it, or tap somewhere else, to move it. When the tap is just beside a house, the pin snaps onto it.
- The street address fills in at the top; tap it to change it. The statuses come first as big buttons, and one tap saves the door. "Add a note first" is there if you want one.
- Every saved door shows a toast with **Undo**. On a computer, 1 to 9 pick a status, N adds a note and Esc closes.
- A lead's pin now always matches its address. Change the address (or pick a new spot on the map) and the pin moves, door pins included. Remove the address and a "New lead" pin goes away.
- Leads imported from a spreadsheet are pinned too, without sending the new-lead auto-reply.

## 2026-12-03 — Easier numbers, addresses and new customers and jobs
- Number boxes no longer need ".00". Type 120, 120.5, $1,250 or 99.999 and it's understood. Tapping a box that shows 0.00 selects it, so what you type replaces it.
- Address boxes search as you type and fill in the city, province, postal code and map point when you pick a match. **Pick on map** lets you tap or drag a pin instead, and the street address is looked up for you. Addresses are looked up with OpenStreetMap (Photon); nothing else about the customer is sent.
- **New customer** asks for name, phone, email and address. Other phone, how they found you, tags, access notes, custom fields and message settings are under "More details". "This is a business" adds a business name.
- **New job**: tap **New customer** to add someone (name, phone, address) without leaving the page; they're created when you save the job. If a customer has no address yet, you can add it right there. Title, notes, indicators and job costs are tucked under "Notes, title and costs".
- Door-knocking map: a new pin fills in its own street address. Every new lead (from a form, the quote page or added by hand) is pinned on the map as "New lead" in teal; a lead made from a door keeps that door's pin.

## 2026-12-02 — Door-knocking map and come-back reminders
- New pins: each status has its own colour and a small symbol (✓ sold, ✕ not interested, ↻ come back, + interested, $ quoted, ⊘ do not knock). "Not home" is a small grey dot so the doors that matter stand out. The basemap is muted so the pins carry the colour.
- Zoomed out, doors that would overlap become one bubble with a count. Tap it to zoom in.
- The legend shows how many doors have each status and still hides a status when tapped.
- **Come back**: picking "Come back" asks when (Tomorrow, In 3 days, Next week, or any day and time), who goes back (managers can pick anyone), and whether to remind them the day before or that morning. A door with a come-back shows it at the top with Change and Clear. Knocking the door again settles it.
- The reminder arrives as a notification and an email (switch either off in Account settings). It goes out at the start of the chosen day, business time, and only once. It's checked every day and whenever the map or My day opens.
- Come-backs that are due pulse on the map. A **Come-backs** filter shows only those doors, each labelled with its day. The map's side panel lists what's coming up, and My day has a "Doors to go back to" card.

## 2026-12-02 — Import from another CRM, fuller My day
- **Import data** (Settings, or Import on Customers): upload the zip or CSVs from your old CRM. The file is read in the browser and shows what's in it before anything is saved. RevDek exports come across whole: customers with addresses and map positions, jobs (finished ones marked done), paid invoices, expenses and canvassing pins. Other CRMs and plain spreadsheets work too; column names are matched loosely (First name / first_name / Client name, Street 1, Postal code and so on).
- Imported invoices, payments and expenses are booked on the day they happened, so past months' reports are right. The books stay append-only.
- Nothing imported sends a message or starts an automation. Customers that already exist (same phone or email) are matched rather than duplicated, and running the same file again adds nothing. Old jobs aren't offered under "Invoice finished jobs". Team members in the export are listed for you to invite.
- Menus at the top now open right under the section you clicked. On phones the menu is a sidebar: a slim strip of icons that expands to show every page by name and minimises again.
- **Logo upload**: drop or choose an image in Settings instead of pasting a link. It's resized in the browser and shown on quote forms, estimates, invoices and the client hub.
- **My day** for technicians: a week card with commission per hour worked (commission only, divided by time on site), up or down on last week, a Mon–Sun chart, and a list of jobs finished this week. If nothing is timed yet it shows the week's commission; if no rate is set it says so.

## 2026-12-02 — Squall: profit per job, service plans, onboarding, live vending sales
- The app is now called **Squall**.
- **Profit per job**: revenue minus each person's pay on it (per job, % of the job split across the crew, hourly from time on site, the seller's commission) and the job's own costs. Costs can be added while creating a job or later from the job page.
- **My performance** for technicians: what they earned this week, month or 90 days, time on site from their GPS-stamped start and finish, and their average hourly pay. The "My day" pay card shows earned today, what finishing today adds and this week.
- **Service plans** rebuilt: Active / Awaiting signature / Cancelled / Templates tabs, ARR, average plan, 90-day churn, visits in 14 days, renewals in 60 days, a 12-month ARR chart and a mix donut by cadence or service line. Templates fill in a new plan; "Create and send to sign" emails the agreement, and the signed copy is saved as a PDF on the customer. Opening a plan shows the customer beside it.
- **Team hub**: onboarding (agreements signed by typed name, training videos, a checklist), a leaderboard, and per-role menus. New hires get a **Getting started** page from My day.
- **Tracked QR codes**: one code per sign or flyer, each counting scans, leads, customers won and revenue. The lead shows which sign it came from and the offer to honour.
- **Website forms render right on your site** (no iframe), styled from the form builder (light/dark, corners, font, answer boxes) with a live preview. `data-mode="iframe"` keeps the old behaviour.
- **Live vending card sales** from Stripe Terminal readers or any platform that can post to a feed URL; shown live on the restock board and booked to the books.
- **Batch invoicing** ("Invoice finished jobs" on Invoices), a **client hub** link per customer, and a fuller getting-started checklist on the dashboard.
- People with a handful of pages see them as plain links; a vending-only business has its vending pages in the bar.

## 2026-12-01 — Ready for Supabase + Vercel
- Each Vercel deploy creates or updates the database tables first, sets the app's restricted database login, and removes Supabase's public Data API access to every table. That access would otherwise have exposed logins and sessions.
- Works through Supabase's connection pooler (no prepared statements on the transaction pooler; fewer connections per serverless instance).
- The site address is filled in from Vercel automatically, including preview deployments.
- With Vercel's Supabase integration connected, the database connection is built from the integration's settings; only the app login password and three secrets are added by hand.
- Scheduled jobs run daily to fit the free Vercel plan. Step-by-step guide in docs/DEPLOY.md.

## 2026-12-01 — Vending is its own business, with a switcher
- A business is now either a service business (exterior cleaning) or a vending business, never both. An owner who runs both adds the second one from the business switcher at the top of the menu ("Add a business"). Each has its own customers, leads, money, team, settings and home screen.
- The switcher lists every business you belong to with your role in each. Picking one opens that business's home: the dashboard for service, the restock board for vending. Your choice is remembered on that device.
- Vending businesses use an amber accent and service businesses teal, so it's clear which one you're in.
- A second business inherits the owner's billing: if the first is exempt the new one is too, otherwise it starts its own 14-day trial. Only owners can add businesses.
- Sign-up asks for one business type. Settings → Company no longer switches the type; it points to "Add a business". Existing businesses set to both keep working as before.
- Tests: 150 unit/integration, 27 end-to-end — all passing.

## 2026-12-01 — Tax is one switch
- Owner decision: tax rules and filing are left to the business. Settings → Tax is now a single switch, "Add 15% tax to new estimates, invoices, jobs and plans" (on by default). Each estimate, invoice, job and plan has its own "Add 15% tax" checkbox instead of per-line tax rates.
- Removed: the tax-rate table, per-service tax settings in the price book, the GST/HST return report, the HST field on expenses (one amount now), and automatic tax-included math on vending sales, payouts and margins. Documents only show a "Tax (15%)" line when tax was added. The optional tax number still prints on invoices.
- Unchanged: payroll deductions (CPP, EI, income tax) — tell us if those should go too.

## 2026-12-01 — Subscriptions, Stripe Connect and website forms
- Businesses that sign up get a 14-day trial, then subscribe through Stripe Checkout on the platform's Stripe account; webhooks activate, flag failed payments and pause accounts (data kept). Settings → Payments & subscription; Stripe customer portal for card changes and cancelling. Your business and existing businesses are exempt.
- Stripe Connect: each business connects its own Stripe in one click; its customers' card payments, refunds and disputes go through its own account. Businesses that haven't connected can't take cards (fixes the risk of every business's payments landing in the platform account). Webhook events are checked against the account the payment was made on.
- Website form builder: custom questions mapped to lead fields, embed by one line of script, iframe, or posting from your own HTML form/JSON; validation, spam protection, UTM capture, consent, submissions list.
- Security: the app now refuses to be shown inside other websites (clickjacking protection); only public forms can be embedded.
- Tests: 146 unit/integration, 25 end-to-end — all passing.

## 2026-12-01 — No AI in the app
- At the owner's request there are no AI features inside the website. Removed the AI permissions (and from existing roles), the planned "Claude AI" integration entry and the "receipt reading arrives with AI" note. Docs and roadmap updated: Phase 8 is now the integrations API only.

## 2026-12-01 — Open sign-up and the vending & kiosk module
- Anyone can create an account and their own business from the login page (set `PUBLIC_SIGNUP=false` to make it invitation-only). Each business is fully separate. At sign-up you pick what the business does: exterior cleaning, vending, or both; change it later in Settings → Company → Business type.
- Vending businesses start with a location pipeline (New location → Contacted → Site visit → Proposal sent → Placed) and vending price-book items.
- New Vending section: restock board, machines, locations & hosts, products & stock, routes, host payouts and vending profit (see docs/VENDING.md). Includes per-machine QR codes with a public problem-report page, printable stickers, rental kiosks, card/rental CSV import, host commission splits and payouts, and selling machines with margins.
- New ledger accounts (created for existing businesses too): Vending & kiosk sales, Equipment sales, Vending products, Host commissions.
- Fix: several list totals (pay run totals, campaign sent counts, plan visit counts and others) could read the wrong rows because a column reference inside a subquery wasn't qualified. All such references are now fully qualified, with regression tests.
- Tests: 137 unit/integration, 23 end-to-end — all passing.

## 2026-12-01 — Phase 7 (part 3): Canvassing
- Door-to-door map (OpenStreetMap tiles via Leaflet, no API key): tap the map or press "Door here" to log the house you're at; seven door outcomes (Not home, Come back, Not interested, Interested, Quoted, Sold, Do not knock) with colours and a legend that filters the map.
- Each door keeps its full visit history (who, when, outcome, note) and current status; reps log repeat visits in one tap; "Create lead" turns a door into a lead with the Door Knock source and the door's location, once.
- Territories: managers outline an area on the map and assign it to a rep.
- Live team locations: a rep can share their position while the map is open (sent once a minute, removed when they leave or turn it off); only people with "See team locations" see it, and only positions from the last 15 minutes.
- Leaderboard for today / this week / this month: doors, conversations, leads and sales per rep.
- Tests: 128 unit/integration, 22 end-to-end — all passing.

## 2026-12-01 — Phase 7 (part 2): Marketing campaigns
- Text and email campaigns to a customer segment (tags, town, last service — including win-back, with or without a service plan) with a live count of who will receive it and why others are left out.
- CASL built in: only customers with express consent (opted in, e.g. on the quote form) or implied consent (a completed job in the last 2 years) are included; unsubscribed people are excluded and re-checked right before each message. Texts end with "Reply STOP to opt out."; emails carry the business name, address, phone and a signed one-click unsubscribe link (/u/…) that takes effect immediately.
- Draft, send now or schedule, stop; sent in batches by the every-minute cron; per-recipient results (sent / not sent with reason / skipped).
- Review-request emails now use the same unsubscribe link.
- Merging customers keeps one campaign-recipient row when both received the same campaign.
- Tests: 123 unit/integration, 21 end-to-end — all passing.

## 2026-12-01 — Phase 7 (part 1): Quote form, QR code, automations
- Public request-a-quote page (/q/<business>) with services from the price book, address, notes and an optional marketing-consent checkbox (CASL express consent, recorded with source and time and carried to the customer on conversion). Spam honeypot and per-address rate limit. Each request becomes a lead (source Website, or QR code when scanned) and alerts the team.
- Settings → Quote form & QR: share link, website embed code, QR code (PNG and print SVG).
- Automations with run history: appointment reminder (before scheduled jobs; re-planned when a job moves), review request (after completion; needs the review link; once per customer per 6 months; opt-out line), overdue invoice reminder, estimate follow-up, instant reply to website leads. Text with email fallback, editable messages with merge fields, on/off, cancel planned runs. Conditions are re-checked right before sending; undeliverable messages are recorded as failed with the reason.
- The every-minute cron now also plans and sends due automations.
- Tests: 117 unit/integration, 20 end-to-end — all passing.

## 2026-12-01 — Phase 6 (part 2): Texting documents and notifications
- "Text" buttons on estimates, invoices (or a reminder when there's a balance) and service plans (to sign). A document is only marked sent when Quo accepted the text; otherwise the reason is shown.
- Alerts for: new leads, estimates opened/accepted/declined, job assignments, payments, plans signed, time-off requests and decisions, pay stubs ready and paid, new team members, incoming texts, assignments and chat mentions. The person who caused an event isn't alerted about it; events older than a day never produce alerts.
- Notification settings on the Account page: per alert, in-app on/off and an email copy. Only alerts you have access to are offered.
- Tests: 108 unit/integration, 19 end-to-end — all passing.

## 2026-12-01 — Phase 6 (part 1): Inbox and team chat
- Inbox: SMS conversations through Quo, one thread per phone number, matched to customers (or leads) by phone; open/unread/mine/closed filters and search; assign to a team member (they're notified); close/reopen; unread counts cleared on reading; refreshes every few seconds.
- Sending: from a conversation, a new number, or a customer profile ("Text" button). Honest status per message: not sent (with the reason), queued, sent, delivered, failed. Saved replies.
- Receiving: signed, idempotent Quo webhook; new texts notify the assignee or the office.
- Consent: STOP/START keywords switch the customer's text opt-in; texting an opted-out customer is blocked.
- Settings → Integrations shows Quo's real status and setup steps, and lets you add the texting number.
- Team chat: #general plus custom channels, direct messages, @mentions and DMs notify, unread counts, delete own messages (managers can delete any).
- Fix: form fields with a custom id now link their label correctly.
- Tests: 103 unit/integration, 19 end-to-end — all passing.

## 2026-12-01 — Phase 5: Team, time clock and payroll
- Time clock on My day and a Time clock page: clock in/out with location captured once per punch, unpaid breaks, weekly timesheets, manager add/edit/approve; paid time is locked.
- Team member page: province of employment, SIN (encrypted, visible only with "View SIN & TD1"), TD1 claims, hire date, vacation override, CPP/EI exemptions; pay-rate history (hourly, per job, % of job, sales commission); availability; time-off requests and approvals.
- Province chosen when accepting an invitation (defaults to PEI).
- Payroll: pay runs (weekly, every two weeks, twice a month, monthly) built from approved time, completed jobs and commissions; vacation pay by years of service; adjustments; CPP, CPP2, EI, federal and provincial tax from the T4127 formulas with year-to-date maximums; approval freezes stubs, locks time and posts to the books; record payments per person; CRA remittances with due dates; T4 box totals and CSV; employees see their own stubs.
- CRA rates are entered as data and must be verified by a person before any pay run can be approved (see docs/PAYROLL.md).
- Dashboard money card shows approved-but-unpaid crew pay and service-plan yearly value.
- Tests: 94 unit/integration, 17 end-to-end — all passing.

## 2026-12-01 — Phase 4: Recurring service plans
- Plans with monthly, every-2-weeks, quarterly, 3×/year, 2×/year, annual or custom (every N days/weeks/months) schedules; terms of 3–36 months; plan discounts; per-visit or up-front billing; auto-renew with reminder window.
- Plan builder with live visit dates, per-visit price, contract value and ARR.
- Agreement templates with merge fields and versioning; agreement text frozen and fingerprinted when sent; signed agreements can't be altered (database trigger); online signing or "signed on paper".
- Visits generated on signing; jobs created automatically ~30 days before each visit, exactly once (locked and linked one-to-one); visit status follows its job; per-visit plans invoice automatically when the visit's job is completed.
- Cancel (stops future visits and cancels unstarted jobs), skip a visit, renewal reminders, auto-renewal into one new term, expiry.
- Plans dashboard: active/pending, ARR, ARR over 12 months, renewals in 60 days, service-line and frequency mix, remaining visits, plan revenue by year; plans on customer profiles.
- Daily scheduled run (/api/cron/daily) for visit jobs and renewals.
- Tests: 83 unit/integration, 16 end-to-end — all passing.

## 2026-12-01 — Phase 3: Money
- Invoices: from jobs or manual, draft → issue (posts to books) → email (honest status) / copy link, reminders, void with reversal; customer pay page with tip options and save-card consent; payment instructions setting.
- Payments: cash/e-Transfer/cheque/other recorded with tips and overpayment protection; Stripe checkout behind a provider interface; verified, idempotent webhooks (payments, failures, refunds, disputes); refunds with proportional HST; payments list.
- Built-in bookkeeping (see docs/ACCOUNTING.md): chart of accounts, automatic double-entry postings, balanced-entry database check, P&L, GST/HST return figures, balance sheet, cash flow, receivables aging, journal + CSV export.
- Expenses with receipt photos/PDFs, categories (custom categories get their own account), HST input tax credits, corrections by reversal.
- File storage (local disk or any S3-compatible bucket) with content-type sniffing; job before/after photos from the phone camera.
- Reports: monthly revenue, top customers, crew performance, sales performance, lead sources, retention, expenses by category, invoices — CSV and JSON export.
- Dashboard money card (collected, expenses, net profit, owed, last payment); customer balance and total paid.
- Tests: 68 unit/integration, 15 end-to-end — all passing.

## 2026-11-30 — Phase 2: Core CRM
- Price book, custom fields, lead sources, pipeline stages, checklists, job indicators, crews.
- Customers: list/search/filter/sort/paginate, CSV export, profile (stats, jobs, estimates, notes, tasks, addresses, consent), duplicate detection, merge, archive.
- Leads: board (drag & drop), table, funnel + conversion by source, CSV import (header mapping, duplicate skip, per-row errors) and export, conversion to customer.
- Estimates: builder with optional add-ons/discounts/HST, customer page with live totals, drawn signature + document fingerprint, online self-booking with capacity check, decline, staff acceptance, duplicate; accepted estimates create jobs and convert leads.
- Jobs: create/edit, schedule/reschedule/unschedule with business-hours/holiday rules and override, database-enforced no double-booking, statuses with history and GPS, checklists, printable job sheets.
- Calendar: week, day-by-person, month, revenue views; drag & drop; unscheduled panel; route links.
- My day (mobile) for technicians; Dashboard v1 with defined metrics and charts; global search.
- Tests: 54 unit/integration, 12 end-to-end — all passing.

## 2026-11-30 — Phase 1: Foundation
- Next.js 16 + TypeScript app, Tailwind design system (light/dark), app shell with grouped collapsible navigation, global search (Ctrl K), quick-create menu, notifications.
- PostgreSQL schema and migrations; row-level security on every tenant table; audit triggers; transactional event outbox with an idempotent processor and cron endpoint.
- Authentication: first-run setup, sign in, password reset, invite-only sign-up, sessions list/revoke, password change.
- Permissions: 60+ permission codes, built-in Owner/Admin/Office/Technician/Sales roles, custom roles editor.
- Team: invite (with honest email status), accept, change role, deactivate (signs out), reactivate, profile fields.
- Settings: company details, business hours, PEI statutory holidays + custom closed days, scheduling/billing rules, tax rates (HST 15%), integrations status, email log, audit log.
- Modules not yet built show an honest "Planned" page.
- Tests: 21 unit/integration (tenant isolation, permissions, invitations, events, holidays) + 8 end-to-end browser tests — all passing.

## 2026-11-30
- Planning docs created: product spec, architecture, schema, roadmap, integrations, API, testing, known issues, feature checklist.
- Owner decisions recorded (PRODUCT_SPEC.md §3).
- Owner decision: crew are employees; province selected at onboarding; PEI payroll rules first. Payroll scope expanded (PRODUCT_SPEC §4a).
- No application code yet.
