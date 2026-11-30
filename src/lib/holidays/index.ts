// Statutory holidays by province. Dates are local calendar dates (YYYY-MM-DD).
// Only PEI is configured for now; other provinces return null so callers can show "not configured".

export type Holiday = { date: string; name: string };

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Gregorian Easter Sunday (Anonymous algorithm). */
export function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

/** nth weekday (0=Sun..6=Sat) of month (1-12). */
function nthWeekday(year: number, month: number, weekday: number, n: number): number {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}

export function peiStatutoryHolidays(year: number): Holiday[] {
  const easter = easterSunday(year);
  const goodFriday = new Date(Date.UTC(year, easter.month - 1, easter.day - 2));
  return [
    { date: ymd(year, 1, 1), name: "New Year's Day" },
    { date: ymd(year, 2, nthWeekday(year, 2, 1, 3)), name: "Islander Day" },
    { date: ymd(goodFriday.getUTCFullYear(), goodFriday.getUTCMonth() + 1, goodFriday.getUTCDate()), name: "Good Friday" },
    { date: ymd(year, 7, 1), name: "Canada Day" },
    { date: ymd(year, 9, nthWeekday(year, 9, 1, 1)), name: "Labour Day" },
    { date: ymd(year, 9, 30), name: "National Day for Truth and Reconciliation" },
    { date: ymd(year, 11, 11), name: "Remembrance Day" },
    { date: ymd(year, 12, 25), name: "Christmas Day" },
  ];
}

export function statutoryHolidays(province: string, year: number): Holiday[] | null {
  switch (province) {
    case "PE":
      return peiStatutoryHolidays(year);
    default:
      return null;
  }
}

export const PROVINCES: { code: string; name: string }[] = [
  { code: "AB", name: "Alberta" },
  { code: "BC", name: "British Columbia" },
  { code: "MB", name: "Manitoba" },
  { code: "NB", name: "New Brunswick" },
  { code: "NL", name: "Newfoundland and Labrador" },
  { code: "NS", name: "Nova Scotia" },
  { code: "NT", name: "Northwest Territories" },
  { code: "NU", name: "Nunavut" },
  { code: "ON", name: "Ontario" },
  { code: "PE", name: "Prince Edward Island" },
  { code: "QC", name: "Quebec" },
  { code: "SK", name: "Saskatchewan" },
  { code: "YT", name: "Yukon" },
];
