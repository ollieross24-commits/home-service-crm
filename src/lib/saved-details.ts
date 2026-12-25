/**
 * Saved details: something written once, like this month's offer, and used in messages, pages, scripts and proposals as
 * {{saved.this_months_offer}}. Kept on its own because the public pages load it too.
 */

/** Each one by its key: { this_months_offer: "10% off" }. */
export type Saved = Record<string, string>;

const TAG = /\{\{\s*saved\.([a-z0-9_]+)\s*\}\}/gi;

/** Fills in only the saved details, for words that aren't about one person. One that's gone stays visible. */
export const fillSaved = (text: string, saved: Saved) => text.replace(TAG, (m, k: string) => (Object.hasOwn(saved, k.toLowerCase()) ? saved[k.toLowerCase()] : m));
/** The keys of the saved details some words use, without repeats. */
export const savedIn = (text: string) => [...new Set([...text.matchAll(TAG)].map((m) => m[1].toLowerCase()))];
/** The same details as fill-ins for a message or a script. */
export const savedVars = (saved: Saved): Record<string, string> => Object.fromEntries(Object.entries(saved).map(([k, v]) => [`saved.${k}`, v]));
/** A full web address and nothing else, so a button can lead there. */
export const isWebAddress = (v: string) => /^https?:\/\/[^\s<>"'()]+$/i.test(v) && URL.canParse(v);
