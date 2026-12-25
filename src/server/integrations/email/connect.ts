import "server-only";
import { Resend } from "resend";
import { clearPlatform, getConnection, removeConnection, saveConnection, setPlatform } from "../credentials";
import { platformEmail, type OrgEmailDomain, type PlatformEmail } from "./index";
import { precondition } from "@/server/domain/_core/errors";
import { connectHook, dropHook, hookSettings } from "./hook";
import { turnOffReplies } from "./replies";

/**
 * Connecting Resend. Resend has no "sign in with Resend" for other apps, so the platform owner pastes one API key;
 * everything after that (checking it, listing and adding sending domains, DNS records) happens here through
 * Resend's API.
 */

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const DOMAIN = /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** Checks a pasted key against Resend and saves it with the address the platform sends from. */
export async function connectPlatformEmail(apiKey: string, from: string) {
  const key = apiKey.trim();
  if (!/^re_[A-Za-z0-9_]+$/.test(key)) throw precondition("That doesn't look like a Resend API key. It starts with re_.");
  const address = from.trim();
  if (!EMAIL.test(address)) throw precondition("Enter the address emails should come from, like hello@yourdomain.com.");
  const r = await new Resend(key).domains.list();
  if (r.error) throw precondition(r.error.message.includes("restricted") ? "This key can only send emails. Create a key with Full access so Squall can set up domains." : `Resend said: ${r.error.message}`);
  const domain = address.split("@")[1].toLowerCase();
  const d = r.data?.data.find((x) => x.name === domain);
  // Replies come in through the old key's account, which may be another one.
  if ((await platformEmail())?.apiKey !== key) {
    await dropHook();
    await turnOffReplies();
  }
  await setPlatform("email", { from: address, at: new Date().toISOString() } satisfies PlatformEmail, { apiKey: key });
  // Hearing about emails that come back is worth having from the start. It can also be switched on later by hand.
  if (!(await hookSettings())) await connectHook(false).catch((e) => console.error(e));
  return { domain, verified: d?.status === "verified", known: Boolean(d) };
}

export async function disconnectPlatformEmail() {
  await dropHook();
  await turnOffReplies();
  await clearPlatform("email");
}

/** The platform's sending domains with their state, for the admin screen. */
export async function platformDomains() {
  const p = await platformEmail();
  if (!p) return [];
  const r = await new Resend(p.apiKey).domains.list();
  return (r.data?.data ?? []).map((d) => ({ id: d.id, name: d.name, status: d.status }));
}

/** Adds the platform's own sending domain in Resend (if it isn't there) and returns the DNS records to add. */
export async function addPlatformDomain() {
  const p = await platformEmail();
  if (!p) throw precondition("Connect Resend first.");
  const domain = p.from.split("@")[1].replace(/>.*$/, "").toLowerCase();
  return ensureDomain(p.apiKey, domain);
}

async function ensureDomain(apiKey: string, domain: string) {
  const resend = new Resend(apiKey);
  const list = await resend.domains.list();
  const found = list.data?.data.find((d) => d.name === domain);
  const id = found ? found.id : await resend.domains.create({ name: domain }).then((r) => {
    if (r.error || !r.data) throw precondition(`Resend said: ${r.error?.message ?? "couldn't add the domain"}`);
    return r.data.id;
  });
  await resend.domains.verify(id).catch(() => null);
  const got = await resend.domains.get(id);
  if (got.error || !got.data) throw precondition(`Resend said: ${got.error?.message ?? "couldn't read the domain"}`);
  return {
    id,
    name: got.data.name,
    status: got.data.status as string,
    records: (got.data.records ?? []).map((x) => ({ type: x.type, name: x.name, value: x.value, priority: "priority" in x ? x.priority : undefined, status: x.status as string })),
  };
}

/**
 * A business sending from its own domain, through the platform's Resend account. They type their domain; the
 * DNS records to add come back, and "Check" verifies them.
 */
export async function setOrgEmailDomain(organizationId: string, userId: string | null, domain: string, local: string) {
  const p = await platformEmail();
  if (!p) throw precondition("Email isn't switched on for Squall yet.");
  const name = domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  if (!DOMAIN.test(name)) throw precondition("Enter just the domain, like rosswashes.ca.");
  const box = (local.trim() || "hello").toLowerCase();
  if (!/^[a-z0-9._+-]+$/.test(box)) throw precondition("The part before the @ can only use letters, numbers and . _ + -");
  const d = await ensureDomain(p.apiKey, name);
  const meta: OrgEmailDomain = { domain: d.name, domainId: d.id, local: box, status: d.status, records: d.records };
  await saveConnection(organizationId, "email_domain", meta, null, userId);
  return meta;
}

export async function checkOrgEmailDomain(organizationId: string) {
  const p = await platformEmail();
  const c = await getConnection<OrgEmailDomain>(organizationId, "email_domain");
  if (!p || !c) throw precondition("Add your domain first.");
  const d = await ensureDomain(p.apiKey, c.meta.domain);
  const meta: OrgEmailDomain = { ...c.meta, status: d.status, records: d.records };
  await saveConnection(organizationId, "email_domain", meta, undefined, null);
  return meta;
}

export async function removeOrgEmailDomain(organizationId: string) {
  await removeConnection(organizationId, "email_domain");
}
