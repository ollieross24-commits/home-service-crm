import "server-only";
import { eq } from "drizzle-orm";
import { registerConsumer } from "@/server/events/registry";
import { systemDb } from "@/server/db/client";
import { user } from "@/server/db/schema";
import { notifyMembersWithPermission } from "./index";

registerConsumer({
  name: "notifications.team",
  types: ["member.joined"],
  handle: async (event) => {
    if (event.type === "member.joined") {
      const [u] = await systemDb().select({ name: user.name }).from(user).where(eq(user.id, event.entityId!));
      await notifyMembersWithPermission(
        event.organizationId,
        "team.manage",
        { type: "member.joined", title: `${u?.name ?? "A new member"} joined the team`, link: "/team" },
        { excludeUserId: event.entityId },
      );
    }
  },
});
