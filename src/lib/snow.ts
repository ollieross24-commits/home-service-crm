/** Every visit made by a storm run carries this title, so snow work can be told apart from other jobs. */
export const SNOW_JOB_TITLE = "Snow clearing";
export const SNOW_SERVICE = "Walkway Snow Clearing";

export const CONTRACTS = [
  { key: "per_visit", label: "Per visit", hint: "Billed for each clearing" },
  { key: "seasonal", label: "Seasonal", hint: "One fee for the winter" },
] as const;
export type SnowContract = (typeof CONTRACTS)[number]["key"];

/** The winter a date falls in, like "2026-27": winter runs from July to June. */
export function seasonOf(isoDay: string) {
  const y = Number(isoDay.slice(0, 4));
  const m = Number(isoDay.slice(5, 7));
  const start = m >= 7 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Minutes to drive between two stops: about 30 km/h in snow, never under 5 or over 30. */
export function hopMinutes(km: number) {
  return Math.min(30, Math.max(5, Math.ceil((km / 30) * 60)));
}
