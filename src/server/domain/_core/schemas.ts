import { z } from "zod";
import { parseMoneyToCents } from "@/lib/money";

/** Trimmed optional string; empty → null. */
export const optText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

/** A web address people can be sent to. Only http and https: a `javascript:` link would run as code on Squall's own pages. */
export const webUrl = (message = "Enter a full web address, starting with https://") => z.url({ protocol: /^https?$/, error: message });

export const optEmail = z
  .union([z.email("Enter a valid email"), z.literal("")])
  .optional()
  .nullable()
  .transform((v) => (v ? v.toLowerCase().trim() : null));

/** Accepts "12.50", 12.5 or cents via {cents}. Output: integer cents (>= 0). */
export const moneyInput = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const c = parseMoneyToCents(v);
  if (c === null || c < 0) {
    ctx.addIssue({ code: "custom", message: "Enter a valid amount" });
    return z.NEVER;
  }
  return c;
});

export const optMoneyInput = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v === undefined || v === null || v === "") return null;
    const c = parseMoneyToCents(v);
    if (c === null || c < 0) {
      ctx.addIssue({ code: "custom", message: "Enter a valid amount" });
      return z.NEVER;
    }
    return c;
  });

export const province = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, "Use a 2-letter province code")
  .optional()
  .nullable()
  .or(z.literal(""))
  .transform((v) => (v ? v : null));

export const postalCode = z
  .string()
  .trim()
  .toUpperCase()
  .optional()
  .nullable()
  .transform((v) => (v ? v.replace(/\s+/g, "").replace(/^([A-Z]\d[A-Z])(\d[A-Z]\d)$/, "$1 $2") : null));

export const boolish = z.union([z.boolean(), z.literal("on"), z.literal("true"), z.literal("false"), z.literal("")]).transform((v) => v === true || v === "on" || v === "true");

export const uuidOrNull = z
  .union([z.uuid(), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

export function displayNameOf(p: { firstName?: string | null; lastName?: string | null; companyName?: string | null }) {
  const person = [p.firstName, p.lastName].filter(Boolean).join(" ").trim();
  return person || p.companyName?.trim() || "Unnamed";
}
