# PLAN.md — Milestone M4: Onboarding Wizard (6 Steps)

## Files to create/change
1. `packages/shared/src/onboarding.ts` — Zod schemas for all 6 SPEC §3 onboarding steps (Guardian account, Elder profile + Face enrollment stub for M9A, Routine with derived quiet hours, Medicines with R-6.1 validation requiring ≥1 pill photo + ≥1 strip/box photo for `critical`, Saathi profile, Consents & controls), `deriveQuietHours(wakeTime, sleepTime)`, `buildOnboardingCompletionBundle()` (builds core profile, routine, schedules, stock, saathi seed, consents, `onboarding_completed` event), and `bumpProfileVersion()` (R-3.2).
2. `packages/shared/src/index.ts` — Export `./onboarding.js`.
3. `packages/shared/src/__tests__/onboarding.test.ts` — Unit tests for R-6.1 validation, quiet-hours derivation, R-3.1 completion bundle, and R-3.2 profile_version bump.
4. `scripts/demo-seed.mjs` — `pnpm demo:seed` script that generates `supabase/seed.demo.json` (and prints summary) with an equivalent dataset matching the 6-step wizard.
5. `package.json` — Wire `"demo:seed": "node scripts/demo-seed.mjs"`.
6. `apps/web/src/routes/OnboardingWizard.tsx` — Resumable 6-step wizard (localStorage draft persisted on every edit so refresh resumes mid-wizard), Hindi/English UI toggle, photo metadata upload (private bucket path convention `<elder_id>/<file>`), Face enrollment stub labelled for M9A, inline validation errors, completion summary showing `profile_version`, `onboarding_completed` event, and post-completion edit bump.
7. `apps/web/src/routes/GuardianShell.tsx` — Add `/guardian/onboarding` route & navigation tab (owner-only).
8. `apps/web/src/__tests__/onboarding.test.tsx` — Tests covering 6-step completion, mid-wizard refresh resume, R-6.1 validation error on critical medicine without photos, Hindi/English toggle, and post-completion edit bumping `profile_version`.

## Risks & safest defaults
- No live Supabase Storage locally → represent uploaded photos as validated private-bucket paths (`elder-photos/<elder_id>/...`, `medicine-photos/<elder_id>/...`) without persisting raw face frames.
- Face enrollment (SPEC §6.3b) belongs to M9A → display an explicit stub card explaining separate biometric consent and 5-capture enrollment will activate in M9A.
