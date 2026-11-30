import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, SYSTEM_ROLES, hasPermission, isPermission } from "@/server/auth/permissions";

describe("permissions", () => {
  it("owner wildcard grants everything", () => {
    for (const p of ALL_PERMISSIONS) expect(hasPermission(SYSTEM_ROLES.owner.permissions, p)).toBe(true);
  });

  it("system roles only reference known permissions", () => {
    for (const role of Object.values(SYSTEM_ROLES)) {
      for (const p of role.permissions) if (p !== "*") expect(isPermission(p), p).toBe(true);
    }
  });

  it("technicians cannot see financials, refund, or manage the team", () => {
    const t = SYSTEM_ROLES.technician.permissions;
    expect(hasPermission(t, "dashboard.financials")).toBe(false);
    expect(hasPermission(t, "payments.refund")).toBe(false);
    expect(hasPermission(t, "team.manage")).toBe(false);
    expect(hasPermission(t, "jobs.view")).toBe(false);
    expect(hasPermission(t, "jobs.view_assigned")).toBe(true);
  });

  it("admin cannot manage API keys or payment setup", () => {
    expect(hasPermission(SYSTEM_ROLES.admin.permissions, "api.manage")).toBe(false);
    expect(hasPermission(SYSTEM_ROLES.admin.permissions, "settings.billing")).toBe(false);
    expect(hasPermission(SYSTEM_ROLES.admin.permissions, "payments.refund")).toBe(true);
  });
});
