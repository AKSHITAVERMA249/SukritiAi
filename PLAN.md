# PLAN.md — Milestone M3: Auth, Roles, Device Session

## Files to create/change
1. `packages/shared/src/auth.ts` — Role capability helpers (`hasMinRole`, `canEditCareSetup`, `canViewAlerts`, `canManageMembers`, `canManageNotes`), Zod schemas (`InviteMemberSchema`, `DeviceSessionSchema`), `buildElderPairingUrl`, `buildMemberAuditEntry`.
2. `packages/shared/src/index.ts` — Export `./auth.js`.
3. `packages/shared/src/__tests__/auth.test.ts` — Unit tests for role hierarchy (R-2.1), invite validation, pairing URL, and audit entry creation.
4. `apps/web/src/auth/AuthContext.tsx` — Guardian auth (email/phone OTP flow), elder device-session pairing, member invite/role/removal with immediate access revocation, and `audit_log` tracking (backed by localStorage/BroadcastChannel in `DEMO=1`, ready for Supabase Auth/Realtime when `DEMO=0`).
5. `apps/web/src/auth/RouteGuards.tsx` — `RequireGuardianAuth`, `RequireGuardianRole`, `RequireElderDevice`.
6. `apps/web/src/routes/LoginPage.tsx` — Guardian email/phone OTP login UI (+ Demo role switcher when `DEMO=1`).
7. `apps/web/src/routes/ElderPairPage.tsx` — Exchanges owner-generated pairing link (`/elder/pair/:token`) into login-less elder device session (R-2.2).
8. `apps/web/src/routes/MembersAndPairingPanel.tsx` — Owner-only guardian invite (role + escalation order), remove guardian, elder QR/link generator + revoke, and audit log viewer.
9. `apps/web/src/routes/ElderShell.tsx`, `apps/web/src/routes/GuardianShell.tsx`, `apps/web/src/App.tsx` — Wire auth provider, route guards, and role-aware UI.
10. `apps/web/src/__tests__/auth.test.tsx` — Component/integration tests covering every M3 acceptance criterion.

## Risks & safest defaults
- No live Supabase Auth server locally → keep full interactive state inside `AuthContext` under `DEMO=1` with `BroadcastChannel` for cross-tab session revocation simulation; swap cleanly to Supabase client when `DEMO=0`.
- Elder device session must never show settings → `ElderShell` renders no navigation to `/guardian` or settings routes.
- Never hardcode secrets or store service role keys in client code.
