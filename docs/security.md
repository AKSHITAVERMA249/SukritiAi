# Security & Privacy Threat Model (M14, SPEC §11)

- **RLS Enforcement:** All 30 `public` tables have Row Level Security enabled (`pnpm db:check-rls` passes with 0 missing). Role checks go through `public.is_guardian(elder_id, min_role)`.
- **Append-Only Auditability:** `events` and `audit_log` reject `UPDATE`/`DELETE` via database trigger `prevent_row_mutation()`.
- **Biometrics (R-6.22 / R-11.6):** 1:1 on-device embeddings only (`mobilefacenet-onnx-v1`), separate biometric consent, raw face frames stay transient in memory and never upload to Storage.
- **Redacted Evidence & Retention:** `gateRedactedEvidence()` discards unredacted frames; `media_clips` expire after 30 days via `purge_expired_clips()`. Private buckets only (`60s` signed URLs).
- **Prompt-Injection Hygiene:** All user/OCR/extension text is treated strictly as data; `AGENT_TOOL_ALLOWLIST` blocks unauthorized tool calls; `Orchestrator` guards override/take-marked injections.
- **PII Redaction & Deletion:** `redactPII()` strips phones/emails from logs; `buildDeleteElderPlan()` enumerates all 29 elder-scoped tables (incl. `face_enrollments`, `memory_items`) and 3 private storage bucket prefixes.
- **Secrets:** Never commit `.env`; rotate any secret pasted into chat immediately.
