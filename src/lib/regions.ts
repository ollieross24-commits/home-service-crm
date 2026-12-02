/** Countries a business can be in, with the region list, labels and postal format for each. */
export type CountryCode = "CA" | "US";

type Country = {
  code: CountryCode;
  name: string;
  regionLabel: string;
  postalLabel: string;
  postalPlaceholder: string;
  postal: RegExp;
  regions: [code: string, name: string, timezone: string][];
};

export const COUNTRIES: Record<CountryCode, Country> = {
  CA: {
    code: "CA",
    name: "Canada",
    regionLabel: "Province or territory",
    postalLabel: "Postal code",
    postalPlaceholder: "C1A 1A1",
    postal: /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z] ?\d[ABCEGHJ-NPRSTV-Z]\d$/i,
    regions: [
      ["AB", "Alberta", "America/Edmonton"],
      ["BC", "British Columbia", "America/Vancouver"],
      ["MB", "Manitoba", "America/Winnipeg"],
      ["NB", "New Brunswick", "America/Moncton"],
      ["NL", "Newfoundland and Labrador", "America/St_Johns"],
      ["NS", "Nova Scotia", "America/Halifax"],
      ["NT", "Northwest Territories", "America/Yellowknife"],
      ["NU", "Nunavut", "America/Iqaluit"],
      ["ON", "Ontario", "America/Toronto"],
      ["PE", "Prince Edward Island", "America/Halifax"],
      ["QC", "Quebec", "America/Toronto"],
      ["SK", "Saskatchewan", "America/Regina"],
      ["YT", "Yukon", "America/Whitehorse"],
    ],
  },
  US: {
    code: "US",
    name: "United States",
    regionLabel: "State",
    postalLabel: "ZIP code",
    postalPlaceholder: "02108",
    postal: /^\d{5}(-\d{4})?$/,
    regions: [
      ["AL", "Alabama", "America/Chicago"], ["AK", "Alaska", "America/Anchorage"], ["AZ", "Arizona", "America/Phoenix"],
      ["AR", "Arkansas", "America/Chicago"], ["CA", "California", "America/Los_Angeles"], ["CO", "Colorado", "America/Denver"],
      ["CT", "Connecticut", "America/New_York"], ["DE", "Delaware", "America/New_York"], ["DC", "District of Columbia", "America/New_York"],
      ["FL", "Florida", "America/New_York"], ["GA", "Georgia", "America/New_York"], ["HI", "Hawaii", "Pacific/Honolulu"],
      ["ID", "Idaho", "America/Boise"], ["IL", "Illinois", "America/Chicago"], ["IN", "Indiana", "America/Indiana/Indianapolis"],
      ["IA", "Iowa", "America/Chicago"], ["KS", "Kansas", "America/Chicago"], ["KY", "Kentucky", "America/New_York"],
      ["LA", "Louisiana", "America/Chicago"], ["ME", "Maine", "America/New_York"], ["MD", "Maryland", "America/New_York"],
      ["MA", "Massachusetts", "America/New_York"], ["MI", "Michigan", "America/Detroit"], ["MN", "Minnesota", "America/Chicago"],
      ["MS", "Mississippi", "America/Chicago"], ["MO", "Missouri", "America/Chicago"], ["MT", "Montana", "America/Denver"],
      ["NE", "Nebraska", "America/Chicago"], ["NV", "Nevada", "America/Los_Angeles"], ["NH", "New Hampshire", "America/New_York"],
      ["NJ", "New Jersey", "America/New_York"], ["NM", "New Mexico", "America/Denver"], ["NY", "New York", "America/New_York"],
      ["NC", "North Carolina", "America/New_York"], ["ND", "North Dakota", "America/Chicago"], ["OH", "Ohio", "America/New_York"],
      ["OK", "Oklahoma", "America/Chicago"], ["OR", "Oregon", "America/Los_Angeles"], ["PA", "Pennsylvania", "America/New_York"],
      ["RI", "Rhode Island", "America/New_York"], ["SC", "South Carolina", "America/New_York"], ["SD", "South Dakota", "America/Chicago"],
      ["TN", "Tennessee", "America/Chicago"], ["TX", "Texas", "America/Chicago"], ["UT", "Utah", "America/Denver"],
      ["VT", "Vermont", "America/New_York"], ["VA", "Virginia", "America/New_York"], ["WA", "Washington", "America/Los_Angeles"],
      ["WV", "West Virginia", "America/New_York"], ["WI", "Wisconsin", "America/Chicago"], ["WY", "Wyoming", "America/Denver"],
    ],
  },
};

export const COUNTRY_LIST = Object.values(COUNTRIES);

export function isCountry(v: string): v is CountryCode {
  return v === "CA" || v === "US";
}

export function regionTimezone(country: string, region: string): string | undefined {
  return isCountry(country) ? COUNTRIES[country].regions.find((r) => r[0] === region)?.[2] : undefined;
}

/** Canadian postal codes are stored as "A1A 1A1"; ZIP codes as typed. */
export function normalizePostal(country: string, v: string) {
  const t = v.trim().toUpperCase();
  if (country === "CA") {
    const c = t.replace(/\s+/g, "");
    return c.length === 6 ? `${c.slice(0, 3)} ${c.slice(3)}` : t;
  }
  return t;
}

/** Field errors for an address, or {} when it is valid. */
export function addressErrors(a: { country: string; region: string; line1: string; city: string; postalCode: string }): Record<string, string> {
  const e: Record<string, string> = {};
  if (!isCountry(a.country)) {
    e.country = "Choose Canada or the United States";
    return e;
  }
  const c = COUNTRIES[a.country];
  if (!c.regions.some((r) => r[0] === a.region)) e.province = `Choose a ${c.regionLabel.toLowerCase().split(" ")[0]}`;
  if (a.line1.trim().length < 3) e.addressLine1 = "Enter the street address";
  if (a.city.trim().length < 2) e.city = "Enter the city or town";
  if (!c.postal.test(a.postalCode.trim())) e.postalCode = `Enter a valid ${c.postalLabel.toLowerCase()}, like ${c.postalPlaceholder}`;
  return e;
}
