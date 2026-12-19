# PLAN.md — Milestone M5: Care Engine (Deterministic, No AI)

## Files to create/change
1. `packages/shared/src/careEngine.ts` — Pure deterministic reminder state machine (§6.2), quiet-hours check & deferral (R-5.3, DST-free IST), idempotency key builder, tick evaluator (`evaluateCareTick`), inactivity watchdog (R-5.4), and restock/purge trigger emission stubs.
2. `packages/shared/src/offlineSync.ts` — Offline schedule versioning/diffing (R-5.5), offline event queue deduplication, and late-intake reconciliation (R-5.6: never marks taken on acknowledgment alone, never double-decrements stock, marks `receivedLate`, resolves missed alert while keeping history).
3. `packages/shared/src/index.ts` — Export `./careEngine.js` and `./offlineSync.js`.
4. `packages/shared/src/__tests__/careEngine.test.ts` — Fake-clock tests proving: reminders fire once, retries at +10/+20, missed at grace end (critical 30m / routine 60m), no duplicate on tick overlap, DST-free IST handling, quiet-hours deferral, inactivity watchdog S2, offline late & duplicate sync reconciliation, and acknowledgment-only NEVER marks taken or decrements stock.
5. `supabase/functions/care-tick/index.ts` — Supabase Edge Function wrapper for `evaluateCareTick` (injectable clock, invokes agents service stub on triggers).
6. `docs/care-engine-contract.md` — Python parity documentation for the reminder state machine and idempotency keys.

## Risks & safest defaults
- Timezone math → compute IST (`UTC+05:30`, DST-free) explicitly via fixed offset helper so tests are deterministic across every machine timezone.
- Acknowledgment vs intake → `acknowledged` stops the current alarm sound only; `isIntakeTaken()` returns `false` and `shouldDecrementStock` is `false`.
- Late offline self-report → updates reminder to `self_reported` with `receivedLate: true`, resolves outstanding missed alert without erasing history, and decrements stock **at most once** keyed by `reminderId`.
