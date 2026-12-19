# Smriti AI (SUKRIti AI) — Architecture

> **Source of truth:** `SPEC.md`. This document summarizes components, core data flows (D1–D3), and trust boundaries for v1.

## 1. System Overview

Smriti AI is an assistive, voice-first, multi-agent elderly-care platform for Indian households. It separates **deterministic care execution** (Care Engine: reminders, retries, stock math, escalation timers) from **agentic intelligence** (LangGraph supervisor coordinating Saathi, Health, Verification, Restock, Activity, Safety, and Guardian agents).

```mermaid
flowchart TB
  subgraph Client["Clients"]
    E["Elder App (/elder)\nReact PWA + Capacitor Android"]
    G["Guardian App (/guardian)\nReact PWA"]
    X["Optional Desktop Extension\nChrome MV3 (last priority)"]
  end

  subgraph Supa["Supabase Platform"]
    Auth["Supabase Auth + Device Session"]
    DB["PostgreSQL + pgvector + RLS\n(events = append-only truth)"]
    RT["Supabase Realtime"]
    ST["Private Storage\n(clips, elder-photos, medicine-photos)"]
    EF["Edge Functions\n(care-tick, purge-clips)"]
    CRON["pg_cron + pg_net (1 min / daily)"]
  end

  subgraph Agents["services/agents (Python + FastAPI + LangGraph)"]
    ORCH["Orchestrator (Supervisor)"]
    SAF["safety_classify (parallel interrupt)"]
    SA["Saathi Agent"]
    HA["Health Agent"]
    VA["Verification Agent"]
    RA["Restock Agent"]
    AA["Activity Agent"]
    SFA["Safety Agent"]
    GA["Guardian Agent (read-only tools)"]
  end

  subgraph Ext["External Providers (behind Mockable Interfaces)"]
    LLM["LLM Provider"]
    VIS["Vision Provider"]
    STT["STT / TTS (Hindi/Hinglish/English)"]
    MSG["WhatsApp / SMS / Voice Call"]
    PUSH["Web Push (VAPID) / FCM"]
  end

  E -->|HTTPS + Realtime| Auth
  E --> DB
  G --> Auth
  G --> DB
  RT --> G
  CRON --> EF
  EF -->|idempotent events| DB
  EF -->|POST trigger| ORCH
  E -->|utterance / SOS / redacted evidence| ORCH
  G -->|Ask / ack| ORCH
  X -.->|coarse signals only| ORCH

  ORCH --> SAF
  ORCH --> SA & HA & VA & RA & AA & SFA & GA
  SA & HA & VA & RA & AA & SFA & GA -->|service role, server-side only| DB
  VA -->|signed 60s URLs| ST
  Agents --> LLM & VIS & STT & MSG & PUSH
```

## 2. Core Data Flows

### D1 — Missed Dose (Deterministic Care Engine + Escalation)
1. `pg_cron` invokes Edge Function `care-tick` every minute with an injectable clock.
2. Care Engine checks `medicine_schedules` and quiet hours (R-5.3), creates a `reminders` row with a unique idempotency key, and writes an `events` row.
3. On Android, pre-synced local exact alarms ring offline with bundled Hindi audio; the alarm **never** starts the camera (R-6.5, R-6.5a).
4. Unresolved intake transitions: `scheduled → sent → retry1(+10m) → retry2(+20m) → missed` at grace end (30m critical, 60m routine).
5. `missed` for a critical medicine emits an **S2** alert → push + badge → retry 30m → secondary after 60m.
6. Late offline self-report syncs with original timestamp, stable event ID (deduped), updates timeline as "received late", resolves the alert without erasing history or double-decrementing stock (R-5.6).

### D2 — Emergency ("seene mein dard ho raha hai" / SOS)
1. Elder speaks or taps SOS (2s hold-to-cancel → direct S4).
2. For utterances, `safety_classify` (rules-first lexicon + LLM merged conservatively by max severity) runs in parallel with Orchestrator routing (R-4.2).
3. Severity `>= S3` cancels any normal Saathi reply and immediately hands control to the **Safety Agent**.
4. **S4** skips confirmation, fans out in parallel to all guardians (Push + WhatsApp + Voice Call), logs idempotent `escalation_steps`, and prompts calling **112**.
5. First guardian `Ack` stops further notifications and notifies other guardians "X is handling" via Supabase Realtime (`<2s`).

### D3 — Wrong Pill (Explicit Camera + On-Device Redaction + Verification)
1. Elder taps large **"ठीक है / OK"** for the current reminder (stops sound; required for camera activation).
2. With valid camera consent & permission, foreground preview opens ("Camera chalu hai", max 2 min; stops immediately on `visibilitychange` hidden/lock/cancel/withdrawal).
3. On-device identity check (1:1 embedding match + liveness, M9A) runs transiently; raw face frames never leave device memory.
4. Medicine/hand crop is redacted on-device before upload to private `clips` bucket; failed redaction discards evidence and falls back to self-report/guardian confirm (R-6.6).
5. Verification Agent compares redacted frames against reference photos using the Vision adapter and outputs schema-validated JSON (R-6.7).
6. Wrong medicine match `>= 0.7` or count > expected → `mismatch` → Saathi says *"ruko, ye dusri dawai lag rahi hai"*, **S3** alert raised, nothing marked taken, stock untouched.

## 3. Trust Boundaries & Security Controls

| Boundary | Control |
| :--- | :--- |
| Elder device ↔ Supabase | Login-less scoped device session (QR/link); never shows settings or service key; RLS enforced. |
| Guardian browser ↔ Supabase | Supabase Auth + RLS keyed on `is_guardian(elder_id, min_role)`; `owner` / `secondary` / `viewer` separation. |
| On-device biometrics ↔ Backend | Raw face frames stay transient in RAM; only encrypted 1:1 embeddings (`face_enrollments`) leave device after separate biometric consent (R-6.22). |
| User/OCR/Extension text ↔ LLM | Treated strictly as untrusted data, never instructions; tool allow-lists per agent; structured JSON outputs validated via Pydantic/Zod. |
| Backend ↔ Providers | Service role key stays inside `services/agents` and Edge Functions only; all provider SDKs isolated behind mockable adapters. |
| Storage (`clips`, photos) | Private buckets only; 60s signed URLs; `audit_log` for guardian reads; 30-day automatic purge of clips. |
