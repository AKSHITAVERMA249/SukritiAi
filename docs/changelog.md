# Sukriti AI (Smriti AI) — Change Log

Complete history of milestones, features, audit fixes, CI fixes, and Android APK releases on `main`.

---

## Android Release Tags

| Tag | `versionCode` | `versionName` | Highlights |
| :--- | :---: | :--- | :--- |
| **`android-1.9-test`** *(pending)* | 10 | `1.9-test` | Seamless Demo Mode login, rich demo dataset, phone heartbeat (`touch_device_heartbeat` RPC), SOS delivery receipts per contact, shared live `dose_reviews` table + RLS, onboarding photo pickers, `bhajan.py` mypy fix |
| `android-1.8-test` | 9 | `1.8-test` | GitHub Release APK naming, Saathi web search & bhajan lookup, single female voice (`ritu`), auto-complete camera-verified medicine steps, selfie camera throughout checks |
| `android-1.7-test` | 8 | `1.7-test` | Live two-phone onboarding & pairing RPCs, elder emergency triage & escalation, GitHub Actions Android APK workflow |
| `android-1.4-test` | — | — | Private elder memory summaries & guardian review (`recall.py`, `elder-memory`, `202612200001_private_recall.sql`) |
| `android-1.3-test` | — | — | Opt-in Android wake phrase, continuous voice sessions, guided medicine evidence |
| `android-1.2-test` | — | — | Live speech transcription with pause detection and immediate Hindi feedback |
| `android-1.1-test` | — | — | Grandmother brand logo & adaptive Android launcher icon |
| `android-1.0-test` | — | — | Native Android voice alarms (`Alarms.java`, `Ringer.java`), on-device face matching, Tesseract medicine label OCR |

---

## Milestone & Feature Timeline

### Phase 1 — Core Foundation (M1–M15)
- **`37d2889` M1:** pnpm monorepo scaffold (`apps/web`, `packages/shared`, `services/agents`), injectable `Clock`, mock adapters, foundation docs.
- **`e8b73ee` M2:** 4 SQL migrations (`202612190001`–`0004`), 30 public tables with RLS + `is_guardian`, append-only triggers on `events`/`audit_log`, private storage buckets, pgTAP tests, `check-rls.mjs`.
- **`c75909b` M3:** Auth context, role hierarchy (`owner` > `secondary` > `viewer`), route guards, device pairing, `audit_log`.
- **`9e2656c` M4:** 6-step resumable onboarding wizard (EN/HI), R-6.1 photo validation, `scripts/demo-seed.mjs`.
- **`fe09ecb` M5:** Deterministic Care Engine state machine (`careEngine.ts`), offline sync & late reconciliation (`offlineSync.ts`), `care-tick` Edge Function.
- **`e289ad1` M6:** Supervisor orchestrator (`asyncio` + Pydantic v2), parallel safety interrupt, Health Agent, 160-utterance `emergency_hi_en.jsonl` eval.
- **`8b60597` M6A:** Env-selected live HTTP adapters (`httpx`), retry/backoff, `POST /webhooks/delivery`.
- **`c521cb6` M7:** Gemini defaults, durable S1–S4 `EscalationExecutor`, `/alerts`, `/sos`, `/ack`, `/elder-confirm`.
- **`95a8566` M8:** Elder app (`/elder`, `/elder/reminder`, `/elder/chat`), persistent 72px `Boliye` mic, 2s cancel SOS.
- **`249df06` M8A/M9A/M9:** Capacitor config, 1:1 identity & camera guard, medicine verification & redaction gate.
- **`ad53468` M10–M15:** Restock math, Guardian dashboard, Saathi memory, activity signals, privacy, `/demo` panel, security & validation reports.

### Phase 2 — Live Integrations, Voice & Deployment
- **`f5f56ff`:** Live Supabase DB queries, mutations, and Realtime subscriptions in `GuardianShell`.
- **`936da81` / `2eda307` / `e2e7225`:** Browser Web Speech → `MediaRecorder` + Gemini STT + Sarvam TTS + live repeating medicine alarm (chime + vibrate + Hindi voice).
- **`bf8d9ac` / `72177f8` / `ea9b27f`:** Single-project Vercel deployment (`apps/web/dist` + `api/index.py` bundling `services/agents`).
- **`2a3dbb3` / `552c7f8` / `231267d` / `9f2ff7f`:** Connected elder/guardian rehearsal flows, Sarvam Hindi STT + dialogue, Gemini Flash alias fallback.

### Phase 3 — Native Android, Private Memory & Voice Polish
- **`0ae83e9`–`9ddfd17` (`android-1.0` → `android-1.4`):** Native Android app, logo/launcher icon, wake phrase & continuous voice, on-device face matching, medicine label OCR, private elder memory & guardian review.
- **`38b89c4` / `a427828` / `f7b9da0` / `f3647dc`:** Multi-turn Hindi conversation loop, per-medicine guided checks, camera-gated confirmations, improved OCR + onboarding strength field.
- **`b6b2d43` / `97156c0` / `8c47331` / `66b81a1` (`android-1.7-test`):** Parallel orchestrator latency cuts, emergency triage & escalation, live two-phone pairing RPCs (`202612200003`–`0004`).
- **`99bc2fa` / `9955a3c` / `ef7e908` / `213aa26`:** Inline MP3 TTS, female voice (`ritu`), warmer companion tone, voice confirmation on alarms.
- **`3df170f` / `f631327` / `1e7f25d` / `79ccfc3` / `89c54bc` / `44fcd1a` / `273a55d` / `f0141b2` / `0041abf` / `69f2191` / `c00e866` (`android-1.8-test`):** GitHub Actions APK build & release publisher, Sukriti AI branding, grouped voice-guided medicine checks, single female voice, bhajan lookup (`bhajan.py`), web search tool (`web_search.py`), selfie camera checks, new chat button.

### Phase 4 — Audit Fixes, Demo Readiness & Guardian Controls
- **`c24a31e`:** Applied 7 review fixes (safety regex/negation → 1.00 in-set F1, Gemini header auth, explicit CORS + optional bearer/HMAC auth, UUID alert IDs, S2 stop rule, parallel LLM safety merge, atomic `log_stock_purchase` RPC `202612200002`), added `docs/presentation-guide.md`.
- **`76d3a23` / `50c7297` / `22f9bbb` / `63750f0` / `9a42eac` / `c570b7c`:** Fixed CI (`purge_expired_clips`, pgTAP plan in `recall.sql`, `uv sync --extra dev` + `--no-sync`, pnpm `packageManager` dedupe, `@smriti/shared` build before `typecheck`, `rehearsal.ts` non-UUID `due` target, pinned Supabase CLI `3.7.0`).
- **`3ba8782`:** Upstream fix restoring `["push", "whatsapp"]` escalation and updating `elder.test.tsx` / `guardianStatus.test.tsx`.
- **`da091dc`:** Seamless **"Continue in Demo Mode"** (works around Supabase free-tier email OTP rate limit), rich auto-fill demo dataset, Guardian Phone Status card, SOS delivery receipts per contact, Dose-level review & correction with history, `voiceInput.ts` strict-null fix, `elder.test.tsx` camera prompt update.
- **`android-1.9-test` (this release):**
  - Fixed `mypy` annotation in `services/agents/src/smriti_agents/bhajan.py` (`page: dict[str, object]`).
  - Added migration `supabase/migrations/202612210001_heartbeat_and_dose_reviews.sql`: `touch_device_heartbeat(p_device_token)` RPC + append-only `public.dose_reviews` table with RLS (`31/31` tables audited).
  - Wired live elder phone heartbeat (on mount + every 5 min) in `ElderShell.tsx` and live shared `dose_reviews` read/write/Realtime in `liveData.ts` + `GuardianShell.tsx`.
  - Added **Upload photo** file pickers (private Storage in live mode, instant demo path in demo mode) in `OnboardingWizard.tsx`.
  - Bumped `AndroidManifest.xml` to `versionCode="10" versionName="1.9-test"`.
