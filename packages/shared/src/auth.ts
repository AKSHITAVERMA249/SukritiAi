import { z } from "zod";
import type { GuardianRole } from "./types.js";
import { GuardianRoleSchema } from "./types.js";

/** Role hierarchy matching SQL public.guardian_role_rank (SPEC R-2.1). */
export const ROLE_RANK: Record<GuardianRole, number> = {
  viewer: 1,
  secondary: 2,
  owner: 3
};

export function hasMinRole(role: GuardianRole | null | undefined, minRole: GuardianRole): boolean {
  if (!role) return false;
  return ROLE_RANK[role] >= ROLE_RANK[minRole];
}

export function canViewAlerts(role: GuardianRole | null | undefined): boolean {
  return hasMinRole(role, "secondary");
}

export function canManageNotes(role: GuardianRole | null | undefined): boolean {
  return hasMinRole(role, "secondary");
}

export function canEditCareSetup(role: GuardianRole | null | undefined): boolean {
  return hasMinRole(role, "owner");
}

export function canManageMembers(role: GuardianRole | null | undefined): boolean {
  return hasMinRole(role, "owner");
}

export function canManageConsents(role: GuardianRole | null | undefined): boolean {
  return hasMinRole(role, "owner");
}

export const InviteMemberSchema = z.object({
  emailOrPhone: z.string().trim().min(5, "Enter a valid email or phone number"),
  fullName: z.string().trim().min(2, "Name is required").max(80),
  relation: z.string().trim().max(40).optional(),
  role: GuardianRoleSchema,
  escalationOrder: z.number().int().min(1).max(20)
});
export type InviteMemberInput = z.infer<typeof InviteMemberSchema>;

export const GuardianMemberSchema = z.object({
  id: z.string(),
  elderId: z.string(),
  userId: z.string(),
  fullName: z.string(),
  emailOrPhone: z.string(),
  relation: z.string().optional(),
  role: GuardianRoleSchema,
  escalationOrder: z.number().int().min(1),
  createdAt: z.string()
});
export type GuardianMember = z.infer<typeof GuardianMemberSchema>;

export const DeviceSessionSchema = z.object({
  id: z.string(),
  elderId: z.string(),
  deviceLabel: z.string(),
  pairingToken: z.string(),
  createdBy: z.string(),
  createdAt: z.string(),
  revokedAt: z.string().nullable()
});
export type DeviceSessionRecord = z.infer<typeof DeviceSessionSchema>;

export interface AuditLogDraft {
  id: string;
  elderId: string;
  actorUserId: string;
  action:
    | "member_invited"
    | "member_role_updated"
    | "member_removed"
    | "device_session_created"
    | "device_session_revoked";
  resourceType: "elder_guardians" | "device_sessions";
  resourceId: string;
  metadata: Record<string, string | number | boolean | null>;
  ts: string;
}

export function buildElderPairingUrl(origin: string, token: string): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return `${cleanOrigin}/elder/pair/${encodeURIComponent(token)}`;
}

export function buildMemberAuditEntry(params: {
  id: string;
  elderId: string;
  actorUserId: string;
  action: AuditLogDraft["action"];
  resourceType: AuditLogDraft["resourceType"];
  resourceId: string;
  metadata?: AuditLogDraft["metadata"];
  ts: string;
}): AuditLogDraft {
  return {
    id: params.id,
    elderId: params.elderId,
    actorUserId: params.actorUserId,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    metadata: params.metadata ?? {},
    ts: params.ts
  };
}
