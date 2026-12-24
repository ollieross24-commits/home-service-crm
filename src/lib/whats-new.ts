/**
 * The "What's new" list shown to every user under the account menu. Newest first.
 *
 * Add an entry whenever a change people can see or use ships. Write it for the business owner, in plain words:
 * what they can now do, not how it works. Keep every entry's `id` unique and never reuse one: the "new" dot is
 * shown until a person has opened the page since the newest id changed.
 */
export type WhatsNewEntry = {
  id: string;
  /** YYYY-MM-DD. Leave out for older updates that were rolled together. */
  date?: string;
  title: string;
  /** One short sentence on what it is. */
  summary: string;
  /** What changed, one line each. */
  items: string[];
  /** Where to find it, e.g. "/gift-certificates". Shown as a link. */
  href?: string;
};

export const WHATS_NEW: WhatsNewEntry[] = [
  {
    id: "2026-12-outbound-apps",
    date: "2026-12-24",
    title: "Outbound: connect other apps",
    summary: "Leads from Facebook ads or another site can land in your prospects by themselves, through Make or Zapier.",
    items: [
      "Give each source its own private address, with a tag and whether those people asked to hear from you.",
      "Workflows can start when an app sends someone in. A ready-made one puts ad leads at the top of your call queue.",
      "A new workflow step sends a prospect on to a spreadsheet, or any other app Make or Zapier works with.",
    ],
    href: "/outbound/apps",
  },
  {
    id: "2026-12-outbound-split-tests",
    date: "2026-12-24",
    title: "Outbound: test two versions of a page",
    summary: "Show half your visitors a different headline or offer, and see which one brings in more answers.",
    items: [
      "Open a page, choose Test, and make version B.",
      "Squall counts visits and answers for each, and tells you when the difference is more than luck.",
      "Keep the better one with one tap. The other is saved in case you want it back.",
    ],
    href: "/outbound/pages",
  },
  {
    id: "2026-12-social-posts",
    date: "2026-12-24",
    title: "Social posts: plan them, then post in two taps",
    summary: "A calendar for Facebook, Instagram, Google, Nextdoor, LinkedIn, TikTok and X, with a reminder when it's time.",
    items: [
      "Start from 12 ready-made posts, or plan a few weeks of them at once.",
      "Turn a job's before and after photos into one picture for the post.",
      "See how it looks on each page, and what to fix before it goes up.",
      "When it's time, copy or share the words and pictures straight into the app.",
      "Link to your quote form and see which page brings in requests and customers.",
      "Want it to post by itself? Connect your own Make or Zapier account in the settings.",
    ],
    href: "/social",
  },
  {
    id: "2026-12-courses",
    date: "2026-12-24",
    title: "Courses for your clients and leads",
    summary: "Write short lessons with video, text and quizzes, and see how far each person gets.",
    items: [
      "Start from a ready-made course for new clients or for leads, or write your own.",
      "Show a course under Training in every client's account, or share a page anyone can join from.",
      "Open lessons over several days or one after another, and give a certificate at the end.",
      "Put a course in a message or workflow, and each person gets their own link.",
      "Follow up by itself when someone starts or finishes a course.",
    ],
    href: "/outbound/courses",
  },
  {
    id: "2026-12-affiliates",
    date: "2026-12-24",
    title: "Affiliates: pay people who send you clients",
    summary: "Give people a link to share. Squall tracks who they send you and works out what you owe them.",
    items: [
      "Choose what they earn: a share of each payment or a set amount, for as many payments as you like.",
      "People can ask to join from a page you share. Nobody's link counts until you say yes.",
      "Each person gets a private page with their link, what they've earned and what you've paid.",
      "If a client is refunded, the commission shrinks by itself.",
      "Squall doesn't send the money. You pay them yourself, then record it here.",
    ],
    href: "/outbound/affiliates",
  },
  {
    id: "2026-12-website-chat",
    date: "2026-12-24",
    title: "Chat on your own website",
    summary: "Add a chat button to your website with one line of code. Messages land in your Inbox.",
    items: [
      "Visitors leave their name, a phone number or email, and a message. New people become leads.",
      "What you write back shows up on their screen, and the button shows when there's something new.",
      "If they've left and asked for a text, you can send the same reply to their phone.",
      "It says something different when you're closed, following your hours and holidays.",
      "It's off until you switch it on. Pick the words, the colour and the corner.",
    ],
    href: "/settings/web-chat",
  },
  {
    id: "2026-12-stop-and-privacy",
    date: "2026-12-24",
    title: "STOP works for every number",
    summary: "Someone who replies STOP can't be texted again until they reply START, even if they aren't saved as a customer.",
    items: [
      "Trying to text them shows why it was held back.",
      "Missed call texts leave out any web address left in a voicemail, so nobody can use your number to pass on a link.",
      "If a rating changes several times, you're told about a low one once.",
    ],
    href: "/inbox",
  },
  {
    id: "2026-12-outbound-reports",
    date: "2026-12-24",
    title: "Outbound reports",
    summary: "See what's working in your outbound sales, for any person and the last 7, 30, 90 or 365 days.",
    items: [
      "Calls, meetings, new prospects, clients won and their monthly value, next to the same stretch before.",
      "How far new prospects got, and where the ones who became clients came from.",
      "Which ads and campaigns brought people who bought, not only people who clicked.",
      "Your team side by side, how messages did, who showed up to meetings, and why deals were lost.",
      "People who can't see reports elsewhere in Squall see only their own numbers here.",
    ],
    href: "/outbound/reports",
  },
  {
    id: "2026-12-proposals",
    date: "2026-12-24",
    title: "Proposals they can sign",
    summary: "For the outbound agency: send a price with one-time and monthly parts, and get it signed online.",
    items: [
      "Start from a ready-made proposal for a website, ads or a Squall account, or save your own as templates.",
      "Send it by email or text, or copy the link. You're told when they first open it.",
      "They pick any extras, sign with a finger or mouse, and keep the page as their copy.",
      "Signing wins the deal. One button then makes the customer and a draft invoice.",
      "Workflows can start when a proposal is sent, opened, signed or turned down. There's a ready-made one that follows up on unsigned proposals.",
    ],
    href: "/outbound/proposals",
  },
  {
    id: "2026-12-landing-pages",
    date: "2026-12-24",
    title: "Landing pages and forms",
    summary: "For the outbound agency: pages for your ads and links, where whoever fills in the form becomes a prospect.",
    items: [
      "Build a page from sections and see it as you type, on a computer or a phone. Three ready-made ones to start from.",
      "Or make only a form and put it on a website you already have.",
      "Ask your own questions, then say thanks, let them pick a time, or send them to another page.",
      "See visits, answers and which ad brought each person.",
      "A filled-in form can start a workflow, tag them, put them on a call list and alert you.",
    ],
    href: "/outbound/pages",
  },
  {
    id: "2026-12-outbound-workflows",
    date: "2026-12-24",
    title: "Workflows for prospects",
    summary: "For the outbound agency: follow-ups that run by themselves when something happens with a prospect.",
    items: [
      "Start one from a call result, a tag, a reply, a tapped link, a meeting, a missed meeting or a deal.",
      "Send texts and emails, wait, check something and go one of two ways, move deals, add to-dos and alert someone.",
      "Five ready-made ones to start from. All of them are off until you turn them on.",
      "It stops by itself when they reply, book, or ask you to stop. Only people with consent on record get messages.",
      "See who is in a workflow, what was done for them and what comes next.",
    ],
    href: "/outbound/workflows",
  },
  {
    id: "2026-12-booking-pages",
    date: "2026-12-24",
    title: "Booking pages",
    summary: "For the outbound agency: prospects pick a time you're free, and reminders go out by themselves.",
    items: [
      "Share a link, put it in an email, or add the page to a website.",
      "Meetings, jobs, time off and blocked time are never offered. With several people, meetings are shared out evenly.",
      "Prospects get a confirmation and reminders, and can move or cancel the meeting themselves.",
      "Book a meeting from a prospect's page while you're on the phone, and mark who showed up after.",
      "Meetings also show in the calendar link on your phone.",
    ],
    href: "/outbound/bookings",
  },
  {
    id: "2026-12-prospect-messages",
    date: "2026-12-24",
    title: "Text and email prospects",
    summary: "For the outbound agency: write to one prospect or many, now or later, and see who opened and tapped.",
    items: [
      "Texts and emails sit on the prospect's page, with saved messages and details filled in for you.",
      "Tick prospects or open a smart list to send the same message to everyone. You see who will be left out, and why, before it goes.",
      "Only people with consent on record get bulk messages. STOP and the stop link in emails work by themselves.",
      "Trigger links show who tapped them, and can tag them.",
    ],
    href: "/outbound/messages",
  },
  {
    id: "2026-12-sell-to-clients",
    date: "2026-12-24",
    title: "Sell Squall to clients",
    summary: "For the outbound agency: make your own plans and prices, and open a ready-made account for each client.",
    items: [
      "Set a monthly price, a setup fee, a free trial and how many people a plan covers.",
      "Copy one business's setup into a template, and every new account starts with it. Customers and money are never copied.",
      "Open an account from a won prospect and send the owner their link.",
      "Share a sign-up page for a plan, so people can join by themselves.",
      "See what clients pay you each month, and change a price, pause an account or make it free.",
    ],
    href: "/outbound/clients",
  },
  {
    id: "2026-12-free-ai-drafts",
    date: "2026-12-24",
    title: "Free AI drafts",
    summary: "Connect a free Cloudflare account and Squall can write the first draft for you. You read, change and send every one.",
    items: [
      "Draft a reply to a customer's text from the inbox.",
      "Draft a text to someone who gave you fewer than 4 stars.",
      "Sum up a prospect's history in a few sentences before you call.",
      "On Cloudflare's free plan it stops for the day when the free allowance runs out, so there's nothing to pay.",
    ],
    href: "/settings/integrations",
  },
  {
    id: "2026-12-star-reviews",
    date: "2026-12-24",
    title: "Reviews with stars first",
    summary: "Customers tap a star. Happy ones are sent to Google, and the rest tell you privately what went wrong.",
    items: [
      "Anyone who picks fewer than 4 stars is asked why. You get an alert and a to-do to make it right.",
      "Ask one customer by text or email, or print the QR code and hand it over after a job.",
      "See your average, who still needs a call, and who went on to Google.",
      "The automatic review request after a job now uses the star page too. You can switch back to sending people straight to Google.",
      "The Google link stays on the page for everyone, because Google removes reviews from businesses that only ask happy customers.",
    ],
    href: "/reviews",
  },
  {
    id: "2026-12-missed-call-text",
    date: "2026-12-24",
    title: "Missed call text back",
    summary: "When nobody picks up, Squall can text the caller within a few minutes so they don't ring the next company.",
    items: [
      "Pick a ready-made reply or write your own. If they left a voicemail, the reply can match what they asked for.",
      "Each caller gets one text a day, and nothing goes out if you already called or texted them back.",
      "It's off until you switch it on. If Quo already sends its own auto-reply, turn that off first so callers don't get two.",
    ],
    href: "/settings/lead-response",
  },
  {
    id: "2026-12-outbound-crm",
    date: "2026-12-24",
    title: "Outbound: deals, smart lists and a full history",
    summary: "The cold-call side now works like a proper sales CRM.",
    items: [
      "Give a prospect more than one deal, and build your own pipelines with your own stages.",
      "Drag deals between stages, and see what's likely to close each month.",
      "Filter prospects any way you like and save it as a smart list that keeps itself up to date.",
      "Add your own fields, tags, notes and to-dos. Everything that happened with a prospect is in one history.",
      "Change many prospects at once, merge duplicates and export to a spreadsheet.",
    ],
    href: "/outbound/prospects",
  },
  {
    id: "2026-12-security-check",
    date: "2026-12-22",
    title: "Security check-up",
    summary: "We went through all of Squall looking for ways information could leak or access could be misused, and closed the gaps.",
    items: [
      "Nobody can give someone more access than they have themselves, and a manager can't change or turn off someone above them.",
      "An agreement PDF meant for certain people opens only for them and whoever manages the team.",
      "Photos, receipts and files follow the same permissions as the record they're attached to.",
      "Tasks can only be ticked off or deleted by the people involved, or someone who can edit that record.",
      "Web links you save (thank-you page, review link, training videos) must start with http:// or https://.",
    ],
  },
  {
    id: "2026-12-onboarding-who-signs",
    date: "2026-12-19",
    title: "Pick who signs each agreement",
    summary: "When you add or edit an onboarding agreement, choose everyone or only certain people.",
    items: [
      "In Add agreement, pick Everyone or Only certain people and tick the names.",
      "People only see, and are only asked to sign, the agreements meant for them. Their progress counts just those.",
      "Changed your mind? Edit the agreement and change who it's for.",
    ],
    href: "/team",
  },
  {
    id: "2026-12-onboarding-agreement-pdfs",
    date: "2026-12-19",
    title: "Onboarding agreements: add your own PDF, sign them all with one printed name",
    summary: "In Team, Onboarding, Agreements you can now upload your own PDF, and new people sign everything waiting on their phone in one go.",
    items: [
      "Add agreement now has a Choose a PDF button (up to 4 MB). Or paste the text like before.",
      "New people read each agreement, tick the ones they're signing, and print their name once with a finger on a big pad made for phones.",
      "Every signed agreement is saved as a PDF: your original pages plus a signature page. Download it from the Agreements list under Signed copies, or the person can download their own.",
      "One person can sign as many agreements as you add. A PDF someone has signed can't be swapped, so add a new agreement instead.",
    ],
    href: "/team",
  },
  {
    id: "2026-12-staff-onboarding-agreements",
    date: "2026-12-19",
    title: "Onboarding agreements: upload a PDF, sign several at once",
    summary: "Send a new hire your own agreement form, and they sign everything with one printed name on their phone.",
    items: [
      "Upload your own PDF as an agreement, up to 4 MB. The signed copy is the original pages plus a signature page.",
      "Send more than one agreement to the same person at once. Pick several templates, or add a PDF to ones already waiting.",
      "The employee prints their name with a finger on a big pad, built for phones. One signature covers every agreement waiting for them.",
      "Under 18? The parent or guardian prints their name too.",
      "Signed copies are saved on the employee's profile as PDFs. Nothing is emailed until you press Email.",
    ],
    href: "/team",
  },
  {
    id: "2026-12-referral-cards",
    date: "2026-12-17",
    title: "Referral cards",
    summary: "Every customer gets a set of numbered cards to hand to friends, each worth money off a new customer's first visit.",
    items: [
      "Each card has its own ID. You can print a sheet of small cards, or the customer can share a card from their private page.",
      "A new customer uses a card on their first bill. Type its ID into Use referral card on the invoice.",
      "The customer can use their own card after enough friends have used theirs and paid their bills in full. A card on a bill that isn't paid yet shows as waiting, and stops counting if the bill is refunded. You set the amount, the number of cards, and how many must be used first.",
      "Every card links to plain-words terms and a privacy notice, and a short line is printed on the card. You can add your own extra terms on the Referral cards page.",
      "Cards are made automatically when a customer's first bill is paid, or from their page. Nothing is texted or emailed.",
      "See who has each card, who used it and on which invoice, on the Referral cards page.",
    ],
    href: "/customers/referral-cards",
  },
  {
    id: "2026-12-gift-payment-safety",
    date: "2026-12-16",
    title: "Gift certificates sold online are locked down",
    summary: "An online gift certificate can only be used once the full price has really been paid.",
    items: [
      "It stays unusable until Stripe confirms the full amount in your currency. A short payment never turns it on.",
      "If you refund the sale in Stripe, that much comes off the certificate's balance. A full refund cancels it.",
      "If a bank dispute pulls the money back, the certificate is cancelled. If you win the dispute, the balance comes back.",
      "The buyer's print link stops working for a cancelled certificate.",
    ],
    href: "/gift-certificates",
  },
  {
    id: "2026-12-whats-new",
    date: "2026-12-16",
    title: "A What's new page",
    summary: "Every change to Squall is listed here, newest first.",
    items: ["Find it in your account menu, top right.", "A small dot shows when there is something you haven't seen."],
  },
  {
    id: "2026-12-gift-signature",
    date: "2026-12-16",
    title: "Sign your gift certificates",
    summary: "Add your signature to the Authorized by line.",
    items: [
      "Sign with your finger or mouse, or upload a photo of your signature. The paper fades away so only the ink shows.",
      "Add your name after Authorized by, like Jane Ross, Owner.",
      "It shows on the screen copy, the printed PDF and the copy customers get.",
      "With a signature on, the Based in line is left off the back to make room.",
    ],
    href: "/settings/gift-certificates",
  },
  {
    id: "2026-12-missed-call-quo",
    date: "2026-12-16",
    title: "Missed-call texts now live in Quo",
    summary: "Squall's own missed-call text is gone, because Quo's auto-reply does this job better.",
    items: [
      "Set it up in Quo with four messages: during hours or after hours, with or without a voicemail.",
      "New-lead alerts and the speed-to-lead text are unchanged.",
    ],
    href: "/settings/lead-response",
  },
  {
    id: "2026-12-gift-portal",
    date: "2026-12-16",
    title: "Gift certificates in the client portal",
    summary: "Customers can see their certificates and how much is left on each.",
    items: [
      "Each certificate shows its design, the balance left, and every time it was used.",
      "They can view, print or download the PDF.",
      "Link a certificate to a customer when you make it, or from its page. Using it on their invoice links it automatically.",
      "Online buyers and gift recipients are matched by email.",
    ],
    href: "/gift-certificates",
  },
  {
    id: "2026-12-gift-design-and-invoice",
    date: "2026-12-16",
    title: "Design your gift certificates and use them on invoices",
    summary: "Make certificates look like your business, and take part of one off a bill.",
    items: [
      "Choose your colours, background, lettering, logo, slogan and the how-to-use steps, with a live preview.",
      "The QR code is made automatically from your website. You can point it somewhere else or turn it off.",
      "On an invoice, tap Use gift certificate, type the number and choose how much to apply.",
      "What's left stays on the certificate, and the card shows the updated balance.",
      "Tick email and/or text to send the customer the new balances and the updated certificate. Nothing is sent unless you tick it.",
    ],
    href: "/settings/gift-certificates",
  },
  {
    id: "2026-12-gift-certificates",
    date: "2026-12-16",
    title: "Gift certificates",
    summary: "Numbered, printable gift certificates, logged in Squall.",
    items: [
      "Make a certificate with its own number and print it on card stock, or download the PDF.",
      "Sell them online from your website with Stripe. The buyer gets a receipt and a printable copy by email.",
      "Add a shipping option if you mail a printed card.",
      "The money owed on unused certificates is tracked as a liability, not counted as income until it's used.",
    ],
    href: "/gift-certificates",
  },
  {
    id: "earlier",
    title: "Earlier updates",
    summary: "A few of the bigger things added before this page.",
    items: [
      "Quo texting and calls: a number for each business, on-my-way texts, and one text for a caller who rings several times.",
      "Delete customers, and merge duplicates.",
      "Online booking requests with arrival windows, plus rebook reminders and a day route planner.",
      "Service plan agreements and employee agreements that customers and staff can sign online.",
      "Weather forecasts on your jobs, snow-clearing runs, and before-and-after photos.",
      "A client portal with each customer's quotes, invoices, plans and visits.",
      "Reports, goals, payroll and commission tracking.",
    ],
  },
];

/** The newest entry's id: compared with what a person last opened to decide whether to show the dot. */
export const LATEST_WHATS_NEW_ID = WHATS_NEW[0].id;
