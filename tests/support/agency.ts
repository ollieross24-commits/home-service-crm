import { systemDb } from "@/server/db/client";
import { platformStaff } from "@/server/db/schema";
import { setupOrganization } from "@/server/domain/organizations";
import { actorFor, createUser } from "./factories";

/** An outbound-agency business owned by a platform owner. */
export async function createAgency(name = "Cold Calls Inc") {
  const owner = await createUser("Agency Owner");
  await systemDb().insert(platformStaff).values({ userId: owner.id, role: "owner" });
  const { organizationId } = await setupOrganization(owner.id, { name, province: "PE", timezone: "America/Halifax", industries: ["agency"] }, { additional: false });
  return { owner, organizationId, actor: await actorFor(owner.id, organizationId) };
}
