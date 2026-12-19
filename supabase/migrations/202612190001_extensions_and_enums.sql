-- M2: Extensions and Enums for Smriti AI (SUKRIti AI)
-- Authoritative schema per SPEC.md §12

create extension if not exists pgcrypto;
create extension if not exists vector;

-- Roles per SPEC R-2.1
create type public.guardian_role as enum ('owner', 'secondary', 'viewer');

-- Alert severities per SPEC §7.1
create type public.severity_level as enum ('S1', 'S2', 'S3', 'S4');

-- Reminder lifecycle state machine per SPEC §6.2
create type public.reminder_state as enum (
  'scheduled',
  'sent',
  'opened',
  'acknowledged',
  'verifying',
  'verified',
  'mismatch',
  'unsure',
  'guardian_confirmed',
  'self_reported',
  'retry1',
  'retry2',
  'missed'
);

-- Verification decision & verifier types per SPEC R-6.7 / R-6.10
create type public.intake_decision as enum ('verified', 'mismatch', 'unsure');
create type public.intake_verifier as enum ('camera', 'self', 'guardian', 'assisted');
create type public.identity_result as enum (
  'match',
  'no_match',
  'poor_quality',
  'not_checked',
  'assisted'
);

-- Medicine configuration enums per SPEC §6.1
create type public.with_food_timing as enum ('before', 'after', 'any');
create type public.medicine_criticality as enum ('critical', 'routine');

-- Activity signal categories per SPEC R-8.2
create type public.signal_category as enum (
  'routine_health',
  'serious_symptom',
  'mental_health_concern',
  'medicine_query',
  'other'
);

-- Alert & escalation states per SPEC §7.2
create type public.alert_status as enum ('open', 'acked', 'resolved', 'downgraded');
create type public.escalation_state as enum (
  'detected',
  'confirming_with_elder',
  'notify_g1',
  'wait_ack_t1',
  'notify_g2',
  'wait_ack_t2',
  'notify_all',
  'emergency_prompt',
  'closed'
);

-- Feature consent types per SPEC §3 & §11
create type public.consent_type as enum (
  'elder_notice_ack',
  'camera_verification',
  'face_recognition',
  'activity_monitoring',
  'browser_extension',
  'location_sharing',
  'whatsapp_alerts'
);
