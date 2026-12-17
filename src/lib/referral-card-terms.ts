/**
 * Plain-words starter terms and data policy for referral cards. Written from the business's own settings so the numbers always match
 * what the software actually does. It is general wording, not legal advice: the business should have it checked for where it operates.
 */
export type TermsSection = { title: string; body: string[] };

export type TermsInput = {
  business: string;
  /** "$50", already formatted in the business's currency. */
  amount: string;
  perHouse: number;
  neededBeforeOwn: number;
  extraTerms: string;
  contact: { email: string | null; phone: string | null; website: string | null };
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function referralCardTerms(t: TermsInput): { terms: TermsSection[]; privacy: TermsSection[]; short: string } {
  const b = t.business;
  const reach = [t.contact.email, t.contact.phone, t.contact.website].filter(Boolean).join(" or ");
  const contactLine = reach ? `Contact ${b} at ${reach}.` : `Ask ${b} directly.`;
  const terms: TermsSection[] = [
    {
      title: "What a card is",
      body: [
        `A referral card takes ${t.amount} off one bill with ${b}. Each card has its own ID and can be used once. It has no cash value, can't be exchanged for money and can't be sold.`,
        `Each customer is given ${t.perHouse} cards to pass on to people they know.`,
      ],
    },
    {
      title: "Who can use a card",
      body: [
        `A card is for new customers only. You are new if you have never paid ${b} for a visit before.`,
        "You can't use a card from your own household. A card won't work if the person who gave it has the same phone number, email address or home address as you.",
        "Each person can use one card, once. Cards can't be combined with each other.",
      ],
    },
    {
      title: "How the discount works",
      body: [
        `Give the card ID to ${b} when you book, or ask them to take it off your first bill. The discount is taken off that bill. It can't take a bill below zero, and any unused part of a card is lost.`,
        "Any tax is worked out on the full price, before the card is taken off, unless the law where you live says otherwise.",
      ],
    },
    {
      title: "The customer who gave the cards",
      body: [
        `The customer who was given the cards can use one of their own on a later bill once ${t.neededBeforeOwn} of their other ${plural(t.neededBeforeOwn, "card has", "cards have")} been used by ${plural(t.neededBeforeOwn, "a different new customer", "different new customers")} and ${plural(t.neededBeforeOwn, "that customer's bill has", "those customers' bills have")} been paid in full.`,
        "A bill only counts once it is paid in full. A bill that is unpaid, cancelled or refunded does not count, and if a counted bill is later refunded it stops counting. Each customer can use one of their own cards.",
      ],
    },
    {
      title: "Cancelling and changes",
      body: [
        `${b} may cancel a card, or refuse to take it, if it was used against these terms, for example by creating a second account or using a friend's details to get around the rules. A discount already taken off a bill that is later found to break these terms can be added back to that bill.`,
        `${b} may change or end the offer for cards that haven't been used yet. Where the law gives you rights that these terms can't take away, those rights still apply.`,
        ...(t.extraTerms ? [t.extraTerms] : []),
      ],
    },
  ];
  const privacy: TermsSection[] = [
    {
      title: "What is kept",
      body: [
        `${b} keeps a record of each card: its ID, who it was given to, and when, where and for how much it was used. When a card is used, ${b} checks the new customer's name, phone number, email address and home address against those of the customer who gave the card, only to make sure the rules above are followed.`,
      ],
    },
    {
      title: "Who sees it",
      body: [
        `Only ${b} and the people who work for it can see this information. The customer who gave a card can see how many of their cards were used and whether the bills were paid, but is never told the name, address or any other detail of the person who used it.`,
        `${b} keeps its customer records in Squall, the business software it uses, which stores them for ${b} and only for the purposes ${b} sets. Your details are not sold.`,
      ],
    },
    {
      title: "How it is used",
      body: [
        "Using or giving a card does not sign anyone up to marketing messages. Nobody is texted or emailed because a card was used. You'll only be contacted about the visit you asked for, or for something you've agreed to receive.",
      ],
    },
    {
      title: "Your choices",
      body: [`You can ask ${b} what it holds about you, to correct it, or to delete it, unless it has to keep a record of a bill for tax or accounting reasons. ${contactLine}`],
    },
  ];
  const short = `New customers only, one use per card, no cash value. The house's own card counts once others' bills are paid in full. Full terms and privacy: see the link on this card's page.`;
  return { terms, privacy, short };
}
