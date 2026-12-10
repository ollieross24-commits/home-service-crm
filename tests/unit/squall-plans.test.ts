import { describe, expect, it } from "vitest";
import { planFor } from "@/lib/squall-plans";

describe("planFor", () => {
  it("prices service businesses by team size and vending-only ones flat", () => {
    expect(planFor(["exterior_cleaning"], 1).cents).toBe(3000);
    expect(planFor(["exterior_cleaning"], 2).cents).toBe(5000);
    expect(planFor(["exterior_cleaning"], 5).cents).toBe(5000);
    expect(planFor(["exterior_cleaning"], 6).cents).toBe(10000);
    expect(planFor(["exterior_cleaning"], 15).cents).toBe(10000);
    expect(planFor(["vending"], 9).cents).toBe(2500);
    expect(planFor(["exterior_cleaning", "vending"], 1).cents).toBe(3000);
  });

  it("uses the picked plan unless the team has outgrown it", () => {
    expect(planFor(["exterior_cleaning"], 1, "squall_service_team").key).toBe("squall_service_team");
    expect(planFor(["exterior_cleaning"], 1, "squall_service_crew").key).toBe("squall_service_crew");
    expect(planFor(["exterior_cleaning"], 7, "squall_service_team").key).toBe("squall_service_crew");
    expect(planFor(["exterior_cleaning"], 1, "squall_vending").key).toBe("squall_service_solo");
    expect(planFor(["vending"], 1, "squall_service_crew").key).toBe("squall_vending");
  });
});
