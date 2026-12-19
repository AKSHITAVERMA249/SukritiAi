import { describe, expect, it } from "vitest";
import {
  InviteMemberSchema,
  buildElderPairingUrl,
  buildMemberAuditEntry,
  canEditCareSetup,
  canManageConsents,
  canManageMembers,
  canManageNotes,
  canViewAlerts,
  hasMinRole
} from "../auth.js";

describe("Auth & role helpers (SPEC R-2.1)", () => {
  it("enforces role hierarchy accurately", () => {
    expect(hasMinRole("owner", "owner")).toBe(true);
    expect(hasMinRole("owner", "secondary")).toBe(true);
    expect(hasMinRole("owner", "viewer")).toBe(true);

    expect(hasMinRole("secondary", "owner")).toBe(false);
    expect(hasMinRole("secondary", "secondary")).toBe(true);
    expect(hasMinRole("secondary", "viewer")).toBe(true);

    expect(hasMinRole("viewer", "secondary")).toBe(false);
    expect(hasMinRole("viewer", "viewer")).toBe(true);
    expect(hasMinRole(null, "viewer")).toBe(false);
  });

  it("gates capabilities per R-2.1", () => {
    expect(canEditCareSetup("owner")).toBe(true);
    expect(canEditCareSetup("secondary")).toBe(false);
    expect(canEditCareSetup("viewer")).toBe(false);

    expect(canManageMembers("owner")).toBe(true);
    expect(canManageConsents("owner")).toBe(true);
    expect(canManageMembers("secondary")).toBe(false);

    expect(canViewAlerts("owner")).toBe(true);
    expect(canViewAlerts("secondary")).toBe(true);
    expect(canViewAlerts("viewer")).toBe(false);

    expect(canManageNotes("secondary")).toBe(true);
    expect(canManageNotes("viewer")).toBe(false);
  });

  it("validates invite input and builds pairing URL and audit entry", () => {
    const parsed = InviteMemberSchema.parse({
      emailOrPhone: "priya@example.com",
      fullName: "Priya Sharma",
      relation: "Daughter",
      role: "secondary",
      escalationOrder: 2
    });
    expect(parsed.role).toBe("secondary");

    expect(buildElderPairingUrl("https://smriti.app/", "tok 123")).toBe(
      "https://smriti.app/elder/pair/tok%20123"
    );

    const entry = buildMemberAuditEntry({
      id: "aud-1",
      elderId: "elder-1",
      actorUserId: "owner-1",
      action: "member_invited",
      resourceType: "elder_guardians",
      resourceId: "mem-2",
      metadata: { role: "secondary", escalationOrder: 2 },
      ts: "2026-12-19T10:00:00.000Z"
    });
    expect(entry.action).toBe("member_invited");
    expect(entry.resourceType).toBe("elder_guardians");
  });
});
