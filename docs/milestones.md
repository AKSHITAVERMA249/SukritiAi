# Milestones & Dependency Order

Matches `PROMPTS.md` and `AGENTS.md`. Each milestone is verified and committed separately (`M<n>: <what>`).

| Milestone | Scope | Depends On | Key Risks |
| :--- | :--- | :--- | :--- |
| **M0** | Foundations docs (`architecture.md`, `milestones.md`, `open-questions.md`) | — | Spec ambiguities affecting schema/consent |
| **M1** | Monorepo scaffold, CI, injectable Clock (TS/Py), adapter interfaces + mocks | M0 | Tooling drift between pnpm/Node and uv/Python |
| **M2** | Supabase schema, enums, pgvector, RLS + helper `is_guardian`, Storage, pg_cron stubs, DB tests | M1 | Missing RLS policy or append-only gap on `events` |
| **M3** | Auth (guardian OTP), elder QR device session, invites, role guards, `audit_log` | M2 | Stale session after guardian removal |
| **M4** | 6-step resumable Onboarding wizard + private photo uploads + `demo:seed` | M3 | Partial draft state on refresh |
| **M5** | Care Engine (`care-tick`), deterministic reminder state machine, quiet hours, offline sync/dedupe | M2, M4 | Duplicate fires on tick overlap; late-intake double decrement |
| **M6** | `services/agents` LangGraph supervisor, parallel `safety_classify`, Health Agent, eval dataset | M1, M2 | Emergency false negatives; prompt injection |
| **M6A** | Real provider adapters (LLM, Vision, STT/TTS, Push, WhatsApp, SMS, Call) + webhooks | M1, M6 | Provider timeouts & delivery-status mapping |
| **M7** | Alerting & durable escalation state machine (S1–S4, Ack, fall-through, SOS endpoint) | M5, M6 | Split-brain timers or duplicate notifications |
| **M8** | Elder web app (`/elder`): Home, Reminder, Conversation, persistent mic, SOS, WCAG AA | M3, M5, M6 | Small targets or missing mic on a sub-route |
| **M8A** | Capacitor Android wrapper: native exact alarms, offline Hindi audio, boot receiver, FCM, call fallback | M8 | OEM battery killing (Xiaomi/Oppo/Samsung) |
| **M9A** | On-device face enrollment & 1:1 verification + explicit tap-to-camera lifecycle | M4, M8 | Raw frames leaking to storage; camera opening while hidden |
| **M9** | Camera verification + Verification Agent + face redaction + 30d purge | M9A, M6 | Look-alike pills auto-verified; unredacted frames |
| **M10** | Restock Agent + stock math + lead/expiry alerts + Medicines & Stock UI | M5, M7 | Double decrement on retries or skipped doses |
| **M11** | Guardian monitoring PWA (screens 1–7, 10) + Realtime (`<2s`) + Ack sync | M7, M9, M10 | Cross-role leak in UI or slow realtime updates |
| **M12** | Saathi persona + pgvector memory + extraction pipeline + guardrails eval | M6, M11 | Unwanted medical advice or exceeding 4/day cap |
| **M13** | In-app "Poochiye" activity signals + Activity Agent + Guardian Agent (`Ask`) + optional MV3 ext | M6, M11 | Raw query text leaking to guardians |
| **M14** | Privacy, consent withdrawal (`<1 min`), export/delete-all, audit & prompt-injection hardening | M11–M13 | Orphaned storage objects or vector embeddings |
| **M15** | `/demo` control panel, full validation report, pilot kit, README | All | Flaky E2E timing without fake clock |
