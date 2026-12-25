import { buttonText } from "./outbound-messages";

/**
 * Messages to start from, so nobody faces an empty box. Each one can go out as it is: no gaps to fill in, no numbers or
 * promises that may not be true, and only details every prospect has. `BOOK` turns into their first booking page.
 */
const BOOK = "%book%";
type Ready = { group: string; name: string; /** Emails only. */ subject?: string; body: string };

const sign = "{{my_name}}\n{{my_company}}";
export const READY_MESSAGES: Ready[] = [
  { group: "First contact", name: "After a call they missed", subject: "Tried to reach you", body: `Hi {{first_name}},\n\nI called {{company}} earlier and didn't catch you. I had one question about how new customers find you.\n\n${BOOK}\n\n${sign}` },
  { group: "First contact", name: "After you met somewhere", subject: "Good to meet you", body: `Hi {{first_name}},\n\nIt was good to meet you. You mentioned a few things about {{company}} that I'd like to hear more about.\n\n${BOOK}\n\n${sign}` },
  { group: "First contact", name: "They asked for information", subject: "What you asked for", body: `Hi {{first_name}},\n\nThanks for asking about {{my_company}}. The quickest way to tell you what would help {{company}} is a short call. I'll ask a few questions, and you'll hear what I'd do first and what it costs.\n\n${BOOK}\n\n${sign}` },
  { group: "First contact", name: "With their website report", subject: "I had a look at your website", body: `Hi {{first_name}},\n\nI checked the front page of {{company}}'s website and wrote down what I'd fix first. It's yours to keep, whether we work together or not.\n\n[See the report]({{website_report}})\n\nIf something in it isn't clear, reply and I'll explain.\n\n${sign}` },
  { group: "Follow-up", name: "No answer yet", subject: "Did this reach you?", body: `Hi {{first_name}},\n\nI wrote a few days ago and know how full a week gets. Is this something you want to look at now, later, or not at all? One word back is plenty.\n\n${sign}` },
  { group: "Follow-up", name: "After a good call", subject: "Our call today", body: `Hi {{first_name}},\n\nThanks for your time today. I'm putting together what we talked about for {{company}} and will send it over.\n\nIf I should know anything else before I do, reply here.\n\n${sign}` },
  { group: "Follow-up", name: "Last one from you", subject: "Should I close this?", body: `Hi {{first_name}},\n\nI haven't heard back, so I'll stop writing about this. If the timing changes, reply to this email and we'll pick up where we left off.\n\n${sign}` },
  { group: "Follow-up", name: "Quiet for months", subject: "Checking in on {{company}}", body: `Hi {{first_name}},\n\nWe talked a while ago and the timing wasn't right. Has anything changed at {{company}} since then?\n\n${BOOK}\n\n${sign}` },
  { group: "Meetings", name: "They didn't show up", subject: "Sorry we missed each other", body: `Hi {{first_name}},\n\nWe had a meeting planned and didn't get to talk. No harm done.\n\n${BOOK}\n\n${sign}` },
  { group: "Proposals", name: "They have your proposal", subject: "Any questions about the proposal?", body: `Hi {{first_name}},\n\nHave you had a chance to read the proposal? If something should change, tell me what and I'll send a new one.\n\n${sign}` },
  { group: "Clients", name: "Welcome", subject: "Welcome to {{my_company}}", body: `Hi {{first_name}},\n\nThanks for choosing us. I'll be your contact, so reply to this email whenever something comes up.\n\nNext, I'll send you a short list of what I need from {{company}} to get started.\n\n${sign}` },
  { group: "Clients", name: "Their client page", subject: "Your page at {{my_company}}", body: `Hi {{first_name}},\n\nEverything you have with us is on one private page: proposals, payments, meetings and files. Keep the link, it always shows what's current.\n\n[Open your page]({{portal_link}})\n\n${sign}` },
  { group: "Clients", name: "Files you need", subject: "A few files I need from you", body: `Hi {{first_name}},\n\nI need a few files from you. The list is on your page, and you can send them right there from your phone or computer.\n\n${buttonText("Send the files", "{{portal_link}}")}\n\nIf you don't have something on the list, reply and tell me.\n\n${sign}` },
  { group: "Clients", name: "How are we doing?", subject: "One question about our work", body: `Hi {{first_name}},\n\nWe've been working together for a while now. What's one thing we could do better for {{company}}?\n\nI read every answer myself.\n\n${sign}` },
  { group: "Clients", name: "Ask for an introduction", subject: "Do you know somebody like you?", body: `Hi {{first_name}},\n\nMost of our work comes from people who already know us. Is there another business owner you'd introduce me to? A name is enough, and I'll say you sent me.\n\n${sign}` },

  { group: "First contact", name: "After a call they missed", body: "Hi {{first_name}}, it's {{my_name}} at {{my_company}}. I just tried calling. When's a good time to try again?" },
  { group: "First contact", name: "They asked for information", body: `Hi {{first_name}}, it's {{my_name}} at {{my_company}}. Thanks for getting in touch. ${BOOK}` },
  { group: "Follow-up", name: "No answer yet", body: "Hi {{first_name}}, {{my_name}} at {{my_company}} again. Now, later, or not at all? Any answer is fine." },
  { group: "Follow-up", name: "After you emailed", body: "Hi {{first_name}}, it's {{my_name}} at {{my_company}}. I sent you an email today. Did it reach you?" },
  { group: "Meetings", name: "They didn't show up", body: `Hi {{first_name}}, it's {{my_name}} at {{my_company}}. Sorry we missed each other. ${BOOK}` },
  { group: "Proposals", name: "They have your proposal", body: "Hi {{first_name}}, it's {{my_name}} at {{my_company}}. Any questions about the proposal? You can reply right here." },
  { group: "Clients", name: "Their client page", body: "Hi {{first_name}}, this is your own page at {{my_company}}, with your proposals, payments, meetings and files: {{portal_link}}" },
  { group: "Clients", name: "Welcome", body: "Hi {{first_name}}, it's {{my_name}} at {{my_company}}. Glad to have you with us. This is the number to text when you need something." },
];

/** The ones for this channel, with the first booking page in them when there is one. */
export function readyMessages(channel: "email" | "sms", bookKey: string | null) {
  const book = channel === "email" ? (bookKey ? buttonText("Pick a time", `{{book.${bookKey}}}`) : "Which day suits you? Reply with a time and I'll call.") : bookKey ? `Pick a time here: {{book.${bookKey}}}` : "Which day suits you for a quick call?";
  return READY_MESSAGES.filter((m) => (m.subject !== undefined) === (channel === "email")).map((m) => ({ group: m.group, name: m.name, subject: m.subject ?? "", body: m.body.replaceAll(BOOK, book) }));
}
