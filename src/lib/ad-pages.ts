import { z } from "zod";
import type { FormField, FormSettings } from "@/server/db/schema";

/**
 * Landing pages for a service business's ads. One is a website form with an offer beside it, drawn by Squall. The other
 * is designed by whatever AI edits the owner's website: it makes up its own questions, and Squall takes any of them.
 */

export const HEARD_QUESTION = "How did you hear about us?";
export const HEARD_OPTIONS = ["Google", "Facebook", "Instagram", "A friend or neighbour", "Saw your truck or a sign", "You came to my door", "I've used you before", "Somewhere else"];
export const heardField = (id = "heard_about"): FormField => ({ id, label: HEARD_QUESTION, type: "select", required: false, options: HEARD_OPTIONS, mapTo: "heardAbout" });

const HEARD_WORDS: [key: string, words: RegExp][] = [
  ["google", /\bgoogle\b/i],
  ["facebook", /\b(facebook|fb)\b/i],
  ["instagram", /\b(instagram|insta|ig)\b/i],
  ["referral", /\b(friends?|neighbou?rs?|family|referr(al|ed)|word of mouth)\b/i],
  ["door_knock", /\bdoor\b/i],
  ["repeat", /\b(used you before|repeat customer|past customer)\b/i],
  ["yelp", /\byelp\b/i],
  ["angi", /\bangi\b/i],
];

/** The lead source an answer stands for. An answer that names none, or more than one, isn't guessed at. */
export function heardSource<T extends { key: string; name: string }>(answer: string, sources: T[]): T | null {
  const said = answer.trim().toLowerCase();
  const same = sources.find((s) => s.name.trim().toLowerCase() === said);
  if (same) return same;
  const keys = HEARD_WORDS.filter(([, words]) => words.test(answer)).map(([key]) => key);
  return keys.length === 1 ? (sources.find((s) => s.key === keys[0]) ?? null) : null;
}

// ---- The offer ----

const line = (max: number) => z.string().trim().max(max);
export const offerInput = z.object({
  headline: line(120),
  detail: line(400),
  points: z.array(line(140)).max(6, "Use up to 6 points").transform((p) => p.filter(Boolean)),
  terms: line(300),
  image: z.union([z.literal(""), line(500).regex(/^https:\/\/[^\s"'<>]+$/i, "The picture's address should start with https://")]),
  imageAlt: line(160),
  showPhone: z.boolean(),
});
export type Offer = z.infer<typeof offerInput>;
export const EMPTY_OFFER: Offer = { headline: "", detail: "", points: [], terms: "", image: "", imageAlt: "", showPhone: true };

// ---- Pages an AI designs ----

/** What an AI-made page can fill on a lead. Any other question is kept with its own words. */
export const AI_FIELDS: FormField[] = [
  { id: "name", label: "Name", type: "text", required: false, mapTo: "fullName" },
  { id: "first_name", label: "First name", type: "text", required: false, mapTo: "firstName" },
  { id: "last_name", label: "Last name", type: "text", required: false, mapTo: "lastName" },
  { id: "company", label: "Company", type: "text", required: false, mapTo: "company" },
  { id: "phone", label: "Phone", type: "phone", required: false, mapTo: "phone" },
  { id: "email", label: "Email", type: "email", required: false, mapTo: "email" },
  { id: "address", label: "Street address", type: "address", required: false, mapTo: "address" },
  { id: "city", label: "Town", type: "text", required: false, mapTo: "city" },
  { id: "postal_code", label: "Postal code", type: "text", required: false, mapTo: "postalCode" },
  { id: "services", label: "Services wanted", type: "text", required: false, mapTo: "services" },
  { id: "heard_about", label: HEARD_QUESTION, type: "text", required: false, mapTo: "heardAbout" },
  { id: "message", label: "Message", type: "textarea", required: false, mapTo: "message" },
  { id: "photos", label: "Photos", type: "photos", required: false, mapTo: "none" },
];

/** Other spellings an AI is likely to use for the same thing, so a lead never loses its phone number over a name. */
const ALSO: Record<string, string> = {
  fullname: "name", yourname: "name", firstname: "first_name", lastname: "last_name", companyname: "company", businessname: "company",
  phonenumber: "phone", yourphone: "phone", telephone: "phone", tel: "phone", mobile: "phone", cell: "phone",
  emailaddress: "email", youremail: "email", streetaddress: "address", town: "city", postalcode: "postal_code", postcode: "postal_code", zip: "postal_code", zipcode: "postal_code",
  service: "services", notes: "message", comments: "message",
  heardabout: "heard_about", heardaboutus: "heard_about", howdidyouhear: "heard_about", howdidyouhearaboutus: "heard_about",
};
const RESERVED = /^(_|utm_)|^(marketingConsent|website_url|gclid|gbraid|wbraid|fbclid)$/;
const MOST_ANSWERS = 60;

function words(v: unknown): string {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map(words).filter(Boolean).join(", ");
  if (typeof v === "object") return Object.entries(v).map(([k, x]) => [k, words(x)]).filter(([, x]) => x).map(([k, x]) => `${k}: ${x}`).join(", ");
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v).trim();
}

/** Sorts what an AI-made page sent into the fields Squall knows and the questions it made up itself. */
export function readOpenAnswers(raw: Record<string, unknown>): { data: Record<string, unknown>; extra: { label: string; answer: string }[] } {
  const data: Record<string, unknown> = {};
  const rest: [string, unknown][] = [];
  const known = new Set(AI_FIELDS.map((f) => f.id));
  for (const [k, v] of Object.entries(raw)) if (known.has(k) || RESERVED.test(k)) data[k] = known.has(k) && !Array.isArray(v) ? words(v) : v; else rest.push([k, v]);
  const extra: { label: string; answer: string }[] = [];
  for (const [k, v] of rest) {
    const id = ALSO[k.toLowerCase().replace(/[^a-z0-9]/g, "")];
    const answer = words(v).slice(0, 2000);
    if (!answer) continue;
    if (id && !words(data[id])) {
      data[id] = Array.isArray(v) ? v : answer;
      continue;
    }
    if (extra.length >= MOST_ANSWERS) continue;
    // "roof_type" reads as "Roof type"; a question written out stays as it is.
    const plain = (/\s/.test(k) ? k : k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase()).replace(/\s+/g, " ").trim().slice(0, 200);
    if (plain) extra.push({ label: plain[0].toUpperCase() + plain.slice(1), answer });
  }
  return { data, extra };
}

/** What the owner pastes into the AI that edits their website. */
export function aiInstructions(p: { submitUrl: string; orgName: string; settings: Pick<FormSettings, "brief" | "askConsent"> }): string {
  const brief = p.settings.brief?.trim();
  return `Build an ad landing page on my website for ${p.orgName}, and connect its form to Squall, my CRM.

THE OFFER
${brief || "Ask me what the offer is before you start: what I'm selling, the price or discount, who it's for, where I work and when it ends."}

THE PAGE
- One page, one offer, one thing to do: fill in the form. Leave out the site's menu if you can.
- Match my website's look. It has to load fast and work well on a phone, because most people come from an ad.
- Only use facts I gave you or that are already on my website. Don't make up reviews, prices, guarantees or deadlines.
- You design the questions. Ask only what helps me quote this offer, and always ask for a phone number or an email.

THE "${HEARD_QUESTION}" QUESTION
- Add it near the end of the form. Never make it required.
- Suggested choices: ${HEARD_OPTIONS.join(", ")}.
- Send the answer as heard_about. Leave it out when they skip it.

SENDING THE FORM
Send JSON from the visitor's browser with fetch, as a POST to:
${p.submitUrl}

Don't send it through my website's server: Squall limits how many forms one address can send. There is no key or password.

Use these exact names when you ask for these things:
- name (or first_name and last_name)
- phone
- email
- address, city, postal_code
- company
- services: a list of the services they want
- message: anything they typed in their own words
- heard_about: the question above

For every other question, use the question itself as the name, like "How many storeys is your home?": "2". The answers show up on the lead just like that. Send text or a list of texts.

Also send:
- _page: location.href. This tells me which ad they came from, so keep everything after the ? in the address. If the form is on a later page, pass those along.
- _gotcha: the value of a text field that people can't see. Hide it with CSS, and give it tabindex="-1", autocomplete="off" and aria-hidden="true". Only bots fill it in.${
    p.settings.askConsent
      ? `
- marketingConsent: "on", only if they ticked an optional checkbox that starts empty and says: "Send me offers and seasonal reminders from ${p.orgName}. You can unsubscribe any time."`
      : ""
  }

Example:
const res = await fetch("${p.submitUrl}", {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json" },
  body: JSON.stringify({
    name: "...",
    phone: "...",
    "How many storeys is your home?": "2",
    heard_about: "Google",
    _page: location.href,
    _gotcha: hiddenField.value,
  }),
});
const result = await res.json();

WHAT COMES BACK
- Sent: { "ok": true, "message": "...", "redirectUrl": null }. Show the message in place of the form, or go to redirectUrl if there is one.
- Not sent: { "ok": false, "message": "...", "fieldErrors": { "phone": ["..."] } }. Show the message, keep everything they typed and let them try again.
- Turn the button off while it sends, so nobody sends twice.
- If my website already has a Meta Pixel or Google tag, count a lead only after "ok" is true.

PHOTOS (only if they help with the quote)
Send FormData instead of JSON, with the same names and up to 6 images as "photos". Keep the Accept header, leave out Content-Type, and shrink the images first so everything together is under 4 MB.

WHEN YOU'RE DONE
Send one test with the name "Test" and tell me to look for it under Leads in Squall.`;
}
