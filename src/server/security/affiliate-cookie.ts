import "server-only";
import { cookies } from "next/headers";
import { AFFILIATE_COOKIE, CODE } from "@/lib/affiliates";

/** The affiliate link this visitor came from, if any. Whether it still counts is checked when it's used. */
export async function viaCode(): Promise<string | null> {
  const v = (await cookies()).get(AFFILIATE_COOKIE)?.value;
  return v && CODE.test(v) ? v : null;
}
