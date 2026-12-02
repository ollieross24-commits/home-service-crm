import "server-only";
import type { Actor } from "@/server/domain/_core/actor";
import { assignableMembers, listCrews } from "@/server/domain/jobs";
import { listJobIndicators } from "@/server/domain/pricebook";
import { getOrganization } from "@/server/domain/organizations";

export async function schedulingOptions(actor: Actor) {
  const [members, crews, indicators, org] = await Promise.all([
    assignableMembers(actor),
    listCrews(actor),
    listJobIndicators(actor),
    getOrganization(actor),
  ]);
  return {
    members: members.map((m) => ({
      userId: m.userId,
      name: m.name,
      color: m.color,
    })),
    crews: crews.map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
      members: c.members.map((m) => ({ userId: m.userId, name: m.name })),
    })),
    indicators: indicators
      .filter((i) => i.active)
      .map((i) => ({ id: i.id, name: i.name, color: i.color })),
    interval: org.settings.bookingIntervalMinutes ?? 30,
    tz: org.timezone,
  };
}
