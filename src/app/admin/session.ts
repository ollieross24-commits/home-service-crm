import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/server/auth/context";
import { staffRole } from "@/server/domain/platform";

/** The signed-in Squall staff member. Anyone else gets a plain "not found", so the console isn't advertised. */
export const requireStaffPage = cache(async () => {
  const s = await getSession();
  if (!s) redirect("/login");
  const role = await staffRole(s.user.id);
  if (!role) notFound();
  return { userId: s.user.id, name: s.user.name, role };
});
