/** Star ratings at or above this lead with the Google link. Below it, we ask what went wrong. */
export const GOOD_FROM = 4;
export const isGood = (rating: number) => rating >= GOOD_FROM;

export type ReviewSettings = {
  /** Ask for stars on our own page first. Off sends people straight to Google. */
  starsFirst?: boolean;
};

export const RATING_WORDS = ["", "Very unhappy", "Unhappy", "It was okay", "Happy", "Very happy"] as const;

export const ASK_TEXT = "Hi {first_name}, thanks for choosing {company}! How did we do? Tap a star to tell us: {review_link}";
export const ASK_SUBJECT = "How did we do, {first_name}?";
export const ASK_EMAIL = "Hi {first_name},\n\nThanks for choosing {company}. How did we do? It takes one tap to tell us:\n\n{review_link}\n\nThank you,\n{company}";

export type RatingRow = { rating: number };

/** Average to one decimal, how many of each star, and the share that were 4 or 5. */
export function summarize(rows: { rating: number; count: number }[]) {
  const by = [1, 2, 3, 4, 5].map((star) => ({ star, count: rows.find((r) => r.rating === star)?.count ?? 0 }));
  const total = by.reduce((a, b) => a + b.count, 0);
  if (!total) return { total: 0, average: null, goodShare: null, by };
  return { total, average: Math.round((by.reduce((a, b) => a + b.star * b.count, 0) / total) * 10) / 10, goodShare: by.filter((b) => isGood(b.star)).reduce((a, b) => a + b.count, 0) / total, by };
}
