-- M2: Core tables, foreign keys, uniqueness (idempotency), and indexes
-- Authoritative DDL per SPEC.md §12. All timestamps stored in UTC (timestamptz).

-- 1. User profiles (guardians)
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  phone text,
  email text,
  role_hint text not null default 'guardian',
  preferred_locale text not null default 'en' check (preferred_locale in ('hi', 'hinglish', 'en')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Elders (care recipients)
create table public.elders (
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  age int check (age is null or (age >= 1 and age <= 130)),
  language text not null default 'hi' check (language in ('hi', 'hinglish', 'en')),
  dialect text,
  city text,
  profile_photo_path text,
  timezone text not null default 'Asia/Kolkata',
  onboarding_completed boolean not null default false,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Elder ↔ Guardian membership & escalation order (RLS source of truth)
create table public.elder_guardians (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.guardian_role not null,
  relation text,
  escalation_order int not null default 1 check (escalation_order >= 1),
  created_at timestamptz not null default now(),
  unique (elder_id, user_id)
);
create index idx_elder_guardians_user on public.elder_guardians (user_id);
create index idx_elder_guardians_elder_role on public.elder_guardians (elder_id, role);

-- 4. Elder login-less device sessions (QR/link pairing, R-2.2)
create table public.device_sessions (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  device_label text,
  token_hash text not null unique,
  last_synced_at timestamptz,
  schedule_version int not null default 1,
  revoked_at timestamptz,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);
create index idx_device_sessions_elder on public.device_sessions (elder_id) where revoked_at is null;

-- 5. Core elder profile (versioned per R-3.2)
create table public.elder_profiles (
  elder_id uuid primary key references public.elders (id) on delete cascade,
  profile_version int not null default 1,
  conditions jsonb not null default '[]'::jsonb,
  allergies jsonb not null default '[]'::jsonb,
  doctor_name text,
  doctor_phone text,
  emergency_contacts jsonb not null default '[]'::jsonb,
  notes text,
  updated_at timestamptz not null default now()
);

-- 6. Saathi persona profile (SPEC §3 step 5 & §9)
create table public.saathi_profiles (
  elder_id uuid primary key references public.elders (id) on delete cascade,
  address_style text not null default 'aap' check (address_style in ('aap', 'tum')),
  humour_level text not null default 'gentle',
  likes jsonb not null default '[]'::jsonb,
  dislikes jsonb not null default '[]'::jsonb,
  hobbies jsonb not null default '[]'::jsonb,
  media_favorites jsonb not null default '[]'::jsonb,
  family_members jsonb not null default '[]'::jsonb,
  pets jsonb not null default '[]'::jsonb,
  past_stories jsonb not null default '[]'::jsonb,
  topics_to_avoid jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- 7. Daily routine & quiet hours (SPEC §3 step 3 & R-5.3)
create table public.routines (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null unique references public.elders (id) on delete cascade,
  wake_time time not null default '06:30',
  sleep_time time not null default '22:00',
  quiet_hours_start time not null default '22:00',
  quiet_hours_end time not null default '06:30',
  meals jsonb not null default '[]'::jsonb,
  hydration_times jsonb not null default '[]'::jsonb,
  walk_times jsonb not null default '[]'::jsonb,
  appointments jsonb not null default '[]'::jsonb,
  inactivity_hours int not null default 8 check (inactivity_hours between 2 and 24),
  updated_at timestamptz not null default now()
);

-- 8. Medicines (SPEC §6.1)
create table public.medicines (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  name text not null,
  strength text,
  form text not null default 'tablet',
  dose_units numeric(6,2) not null default 1 check (dose_units > 0),
  with_food public.with_food_timing not null default 'any',
  criticality public.medicine_criticality not null default 'routine',
  instructions text,
  reference_photos jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_medicines_elder_active on public.medicines (elder_id, active);

-- 9. Medicine schedules
create table public.medicine_schedules (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  medicine_id uuid not null references public.medicines (id) on delete cascade,
  time_of_day time not null,
  days_of_week int[] not null default array[0,1,2,3,4,5,6],
  grace_minutes int not null default 60 check (grace_minutes between 10 and 180),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index idx_medicine_schedules_elder on public.medicine_schedules (elder_id, active);

-- 10. Medicine stock (SPEC §6.4)
create table public.medicine_stock (
  medicine_id uuid primary key references public.medicines (id) on delete cascade,
  elder_id uuid not null references public.elders (id) on delete cascade,
  units_per_pack int not null default 10 check (units_per_pack > 0),
  units_remaining numeric(8,2) not null default 0 check (units_remaining >= 0),
  lead_days int not null default 7 check (lead_days >= 1),
  purchase_date date,
  planned_restock_date date,
  expiry_date date,
  updated_at timestamptz not null default now()
);
create index idx_medicine_stock_elder on public.medicine_stock (elder_id);

-- 11. Stock purchase log (R-6.16)
create table public.stock_purchases (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  medicine_id uuid not null references public.medicines (id) on delete cascade,
  quantity numeric(8,2) not null check (quantity > 0),
  purchased_on date not null default current_date,
  expiry_date date,
  logged_by uuid references auth.users (id),
  notes text,
  created_at timestamptz not null default now()
);
create index idx_stock_purchases_elder on public.stock_purchases (elder_id, medicine_id);

-- 12. Reminders (Care Engine state machine, §6.2)
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  medicine_id uuid references public.medicines (id) on delete set null,
  schedule_id uuid references public.medicine_schedules (id) on delete set null,
  kind text not null default 'medicine' check (kind in ('medicine', 'meal', 'hydration', 'walk', 'checkin', 'appointment')),
  title text not null,
  scheduled_for timestamptz not null,
  grace_ends_at timestamptz not null,
  state public.reminder_state not null default 'scheduled',
  retry_count int not null default 0,
  snoozed_until timestamptz,
  idempotency_key text not null unique,
  received_late boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_reminders_elder_sched on public.reminders (elder_id, scheduled_for desc);
create index idx_reminders_state on public.reminders (state, grace_ends_at);

-- 13. Intake events (R-6.10; never mark taken on OK alone)
create table public.intake_events (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  reminder_id uuid not null references public.reminders (id) on delete cascade,
  medicine_id uuid references public.medicines (id) on delete set null,
  decision public.intake_decision,
  verifier public.intake_verifier not null,
  confidences jsonb not null default '{}'::jsonb,
  reasons jsonb not null default '[]'::jsonb,
  assisted_by_name text,
  clip_id uuid,
  client_event_id text unique,
  recorded_at timestamptz not null default now(),
  received_late boolean not null default false
);
create index idx_intake_events_elder on public.intake_events (elder_id, recorded_at desc);
create index idx_intake_events_reminder on public.intake_events (reminder_id);

-- 14. Media clips metadata (face-redacted only, 30-day retention, R-6.11)
create table public.media_clips (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  reminder_id uuid references public.reminders (id) on delete set null,
  storage_path text not null,
  face_redacted boolean not null default true check (face_redacted = true),
  captured_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  purged_at timestamptz
);
create index idx_media_clips_expires on public.media_clips (expires_at) where purged_at is null;

alter table public.intake_events
  add constraint fk_intake_events_clip
  foreign key (clip_id) references public.media_clips (id) on delete set null;

-- 15. Consents (DPDP-aligned, R-11.1, R-6.22)
create table public.consents (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  consent_type public.consent_type not null,
  granted boolean not null default false,
  granted_by uuid references auth.users (id),
  granted_at timestamptz,
  withdrawn_at timestamptz,
  explanation_version text not null default 'v1',
  updated_at timestamptz not null default now(),
  unique (elder_id, consent_type)
);
create index idx_consents_elder on public.consents (elder_id);

-- 16. Face enrollments (encrypted 1:1 embeddings only, NO raw images, R-6.18)
create table public.face_enrollments (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  embedding vector(512) not null,
  model_version text not null,
  consent_id uuid not null references public.consents (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index idx_face_enrollments_elder on public.face_enrollments (elder_id);

-- 17. Identity verification results (R-6.19 / R-6.20)
create table public.identity_checks (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  reminder_id uuid not null references public.reminders (id) on delete cascade,
  result public.identity_result not null,
  similarity numeric(5,4),
  liveness boolean,
  ts timestamptz not null default now()
);
create index idx_identity_checks_reminder on public.identity_checks (reminder_id);

-- 18. Unified append-only events log (R-12.1 — single source of truth for timeline/trends/Ask)
create table public.events (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  type text not null,
  severity public.severity_level,
  payload jsonb not null default '{}'::jsonb,
  trace_id text,
  ts timestamptz not null default now()
);
create index idx_events_elder_ts on public.events (elder_id, ts desc);
create index idx_events_type on public.events (elder_id, type);
create index idx_events_trace on public.events (trace_id) where trace_id is not null;

-- 19. Alerts (SPEC §7)
create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  type text not null,
  severity public.severity_level not null,
  status public.alert_status not null default 'open',
  title text not null,
  summary_hi text,
  summary_en text,
  payload jsonb not null default '{}'::jsonb,
  idempotency_key text not null unique,
  acked_by uuid references auth.users (id),
  acked_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index idx_alerts_elder_status on public.alerts (elder_id, status, created_at desc);

-- 20. Escalation configuration per elder (R-7.3)
create table public.escalation_config (
  elder_id uuid primary key references public.elders (id) on delete cascade,
  t1_s3_seconds int not null default 180 check (t1_s3_seconds >= 30),
  t2_s3_seconds int not null default 180 check (t2_s3_seconds >= 30),
  s2_retry_seconds int not null default 1800 check (s2_retry_seconds >= 60),
  s2_secondary_seconds int not null default 3600 check (s2_secondary_seconds >= 60),
  confirm_window_seconds int not null default 45 check (confirm_window_seconds between 10 and 120),
  updated_at timestamptz not null default now()
);

-- 21. Escalations
create table public.escalations (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  alert_id uuid not null unique references public.alerts (id) on delete cascade,
  state public.escalation_state not null default 'detected',
  next_action_at timestamptz,
  closed_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_escalations_due on public.escalations (next_action_at) where state <> 'closed';

-- 22. Escalation steps (idempotent audit of every notification attempt, R-7.5)
create table public.escalation_steps (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  escalation_id uuid not null references public.escalations (id) on delete cascade,
  step_name text not null,
  channel text,
  target_user_id uuid references auth.users (id),
  status text not null,
  idempotency_key text not null unique,
  ts timestamptz not null default now()
);
create index idx_escalation_steps_esc on public.escalation_steps (escalation_id, ts);

-- 23. Activity signals (minimal coarse payload only, NO raw query or URL, R-8.2)
create table public.activity_signals (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  source text not null default 'in_app' check (source in ('saathi', 'in_app', 'extension')),
  category public.signal_category not null check (category <> 'other'),
  severity public.severity_level not null,
  coarse_topic text not null,
  ts timestamptz not null default now()
);
create index idx_activity_signals_elder_ts on public.activity_signals (elder_id, ts desc);

-- 24. Conversations
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  channel text not null default 'saathi' check (channel in ('saathi', 'guardian_ask')),
  created_by uuid references auth.users (id),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index idx_conversations_elder on public.conversations (elder_id, started_at desc);

-- 25. Messages
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  role text not null check (role in ('elder', 'guardian', 'assistant', 'system')),
  content text not null,
  trace_id text,
  ts timestamptz not null default now()
);
create index idx_messages_conversation on public.messages (conversation_id, ts);

-- 26. Episodic memory items (pgvector, R-9.2 / R-9.3)
create table public.memory_items (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  fact text not null,
  confidence numeric(4,3) not null check (confidence >= 0.6 and confidence <= 1.0),
  source text not null,
  embedding vector(1536),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_memory_items_elder on public.memory_items (elder_id);

-- 27. Mood records (score -2..+2, R-9.3)
create table public.mood_records (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  score smallint not null check (score between -2 and 2),
  topics jsonb not null default '[]'::jsonb,
  flags jsonb not null default '[]'::jsonb,
  ts timestamptz not null default now()
);
create index idx_mood_records_elder_ts on public.mood_records (elder_id, ts desc);

-- 28. Shared guardian notes & tasks
create table public.notes_tasks (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  kind text not null default 'note' check (kind in ('note', 'task')),
  title text not null,
  body text,
  done boolean not null default false,
  due_at timestamptz,
  created_by uuid not null references auth.users (id),
  assigned_to uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_notes_tasks_elder on public.notes_tasks (elder_id, created_at desc);

-- 29. Audit log (R-11.3 — append-only record of sensitive reads/changes)
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid references public.elders (id) on delete cascade,
  actor_user_id uuid references auth.users (id),
  action text not null,
  resource_type text not null,
  resource_id text,
  metadata jsonb not null default '{}'::jsonb,
  ts timestamptz not null default now()
);
create index idx_audit_log_elder_ts on public.audit_log (elder_id, ts desc);

-- 30. Push subscriptions (Web Push VAPID & FCM)
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade,
  elder_id uuid references public.elders (id) on delete cascade,
  platform text not null check (platform in ('web_push', 'fcm')),
  endpoint text not null unique,
  keys jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_push_subscriptions_user on public.push_subscriptions (user_id) where active = true;
create index idx_push_subscriptions_elder on public.push_subscriptions (elder_id) where active = true;
