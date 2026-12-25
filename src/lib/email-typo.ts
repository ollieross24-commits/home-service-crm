/** Spots the usual slips in an email address, like gmial.com. Shared by the forms and the server. */

const COMMON = ["gmail.com", "yahoo.com", "yahoo.ca", "hotmail.com", "hotmail.ca", "outlook.com", "live.com", "live.ca", "icloud.com", "msn.com", "aol.com", "comcast.net", "verizon.net", "sympatico.ca", "shaw.ca", "rogers.com", "telus.net", "eastlink.ca", "bellaliant.net"];
/** Real mail services that look like a slip of one of those. */
const REAL = new Set([...COMMON, "mail.com", "email.com", "ymail.com", "rocketmail.com", "gmx.com", "gmx.net", "me.com", "mac.com", "live.fr", "live.nl", "live.co.uk", "hotmail.co.uk", "hotmail.fr", "hotmail.de", "hotmail.es", "hotmail.it", "yahoo.co", "yahoo.fr", "yahoo.de", "yahoo.es", "yahoo.it", "yahoo.in", "yahoo.co.uk", "outlook.fr", "outlook.de", "outlook.es", "outlook.ca", "msn.ca", "aol.ca", "shaw.com", "roger.com", "telus.com", "tmail.com", "hmail.com", "zmail.com", "fmail.com", "umail.com", "bmail.com"]);

/** Whether one slip turns a into b: a letter missing, extra or wrong, or two swapped. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** The address they most likely meant, or null when it looks fine. Always a suggestion: a person decides. */
export function betterEmail(typed: string | null | undefined): string | null {
  const m = /^([^\s@]{1,64})@([^\s@]{3,100})$/.exec((typed ?? "").trim());
  if (!m) return null;
  const domain = m[2].toLowerCase().replace(/\.+$/, "");
  if (REAL.has(domain)) return null;
  // "gmail", "gmail.con" and "gmailcom" are more than a letter off, and never anything else.
  const bare = domain.replace(/[.,]*(c[aeiou]?[mno]{1,2}|cim|vom|xom|co)?$/, "");
  const meant = COMMON.find((c) => oneSlip(domain, c)) ?? COMMON.find((c) => c.endsWith(".com") && bare === c.slice(0, -4) && domain.length <= c.length + 1);
  return meant ? `${m[1]}@${meant}` : null;
}

/** The part after the @, when it's something that can be looked up. Names kept for testing never can. */
export function mailDomain(address: string): string | null {
  const d = address.trim().toLowerCase().split("@").at(-1) ?? "";
  return address.includes("@") && d.length <= 253 && /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(d) && !/(^|\.)(test|example(\.(com|net|org))?|invalid|localhost|local|internal|arpa|onion)$/.test(d) ? d : null;
}
