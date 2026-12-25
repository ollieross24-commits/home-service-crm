import "server-only";

export const ROBOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|monitor|curl|wget/i;

/** Whether a person is looking at a public page, not a search engine, a link preview or the browser reading ahead. */
export const isVisit = (h: Headers) => !ROBOT.test(h.get("user-agent") ?? "bot") && !h.get("next-router-prefetch") && h.get("purpose") !== "prefetch";
