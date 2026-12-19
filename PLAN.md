# PLAN.md — Milestone M2: Database Schema + RLS

## Files to create/change
1. `supabase/migrations/202612190001_extensions_and_enums.sql` — `pgcrypto`, `vector` (pgvector), enums (`guardian_role`, `severity_level`, `reminder_state`, `intake_decision`, `intake_verifier`, `identity_result`, `with_food_timing`, `medicine_criticality`, `signal_category`, `alert_status`, `escalation_state`, `consent_type`).
2. `supabase/migrations/202612190002_tables_and_indexes.sql` — All SPEC §12 tables (`profiles`, `elders`, `elder_guardians`, `device_sessions`, `elder_profiles`, `saathi_profiles`, `routines`, `medicines`, `medicine_schedules`, `medicine_stock`, `stock_purchases`, `reminders`, `intake_events`, `media_clips`, `face_enrollments`, `identity_checks`, `events`, `alerts`, `escalations`, `escalation_steps`, `escalation_config`, `activity_signals`, `conversations`, `messages`, `memory_items`, `mood_records`, `notes_tasks`, `consents`, `audit_log`, `push_subscriptions`), indexes, and idempotency unique constraints.
3. `supabase/migrations/202612190003_rls_helpers_and_policies.sql` — `is_guardian(uuid, guardian_role)` helper, `events` append-only trigger, `ENABLE ROW LEVEL SECURITY` on all 30 tables, owner/secondary/viewer/non-member policies per SPEC §2 (R-2.1, R-2.3, R-2.4).
4. `supabase/migrations/202612190004_storage_and_jobs.sql` — Private buckets (`clips`, `elder-photos`, `medicine-photos`), `storage.objects` RLS, `purge_expired_clips()` function, and guarded `pg_cron` job stubs (`care-tick`, `purge-clips`).
5. `supabase/tests/01_rls_and_schema.test.sql` — pgTAP tests asserting RLS enabled on every public table, owner allowed, secondary/viewer limited per R-2.1, non-member denied, `events` cannot be updated/deleted, and `purge_expired_clips()` removes expired rows.
6. `scripts/check-rls.mjs` — Static verification script listing any table in `supabase/migrations` without `ENABLE ROW LEVEL SECURITY`.
7. `packages/shared/src/database.types.ts` + export in `packages/shared/src/index.ts`.
8. `package.json` — Add `"db:check-rls": "node scripts/check-rls.mjs"`.

## Order of work
1. Author the 4 ordered SQL migrations.
2. Author pgTAP tests and static RLS check script.
3. Generate TypeScript `Database` types in `packages/shared/src/database.types.ts`.
4. Run `pnpm db:check-rls`, `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`.
5. Commit as `M2: database schema, RLS policies, storage, pg_cron stubs, and tests`.

## Risks & safest defaults
- `pg_cron` / `pg_net` may not be enabled in minimal local Postgres → guard `cron.schedule` inside `DO $$ ... EXCEPTION WHEN undefined_function/undefined_table` blocks so migrations remain portable.
- `supabase` CLI is not installed on this workstation → run static RLS audit and TS checks locally; `supabase db reset && supabase test db` runs in CI (and locally once installed).
- `events` append-only → enforce with BOTH missing UPDATE/DELETE policies AND a `BEFORE UPDATE OR DELETE` trigger raising an exception.
