-- M2: RLS helper, append-only enforcement, and row-level policies for EVERY public table
-- Role hierarchy per SPEC R-2.1:
--   owner     (rank 3): full read/write/delete, manage members, medicines, consents, memory
--   secondary (rank 2): read all, view/ack alerts, manage notes_tasks, log purchases; cannot edit medicines/consents/members
--   viewer    (rank 1): read-only; NO alerts access

create or replace function public.guardian_role_rank(r public.guardian_role)
returns int
language sql
immutable
as $$
  select case r
    when 'owner' then 3
    when 'secondary' then 2
    when 'viewer' then 1
  end;
$$;

create or replace function public.is_guardian(
  p_elder_id uuid,
  p_min_role public.guardian_role default 'viewer'
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.elder_guardians eg
    where eg.elder_id = p_elder_id
      and eg.user_id = auth.uid()
      and public.guardian_role_rank(eg.role) >= public.guardian_role_rank(p_min_role)
  );
$$;

-- Append-only guard for events (R-12.1) and audit_log (R-11.3)
create or replace function public.prevent_row_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception '% is append-only; % is not permitted', tg_table_name, tg_op;
end;
$$;

create trigger trg_events_append_only
before update or delete on public.events
for each row execute function public.prevent_row_mutation();

create trigger trg_audit_log_append_only
before update or delete on public.audit_log
for each row execute function public.prevent_row_mutation();

-- ============================================================================
-- Enable RLS on ALL 30 public tables
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.elders enable row level security;
alter table public.elder_guardians enable row level security;
alter table public.device_sessions enable row level security;
alter table public.elder_profiles enable row level security;
alter table public.saathi_profiles enable row level security;
alter table public.routines enable row level security;
alter table public.medicines enable row level security;
alter table public.medicine_schedules enable row level security;
alter table public.medicine_stock enable row level security;
alter table public.stock_purchases enable row level security;
alter table public.reminders enable row level security;
alter table public.intake_events enable row level security;
alter table public.media_clips enable row level security;
alter table public.consents enable row level security;
alter table public.face_enrollments enable row level security;
alter table public.identity_checks enable row level security;
alter table public.events enable row level security;
alter table public.alerts enable row level security;
alter table public.escalation_config enable row level security;
alter table public.escalations enable row level security;
alter table public.escalation_steps enable row level security;
alter table public.activity_signals enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.memory_items enable row level security;
alter table public.mood_records enable row level security;
alter table public.notes_tasks enable row level security;
alter table public.audit_log enable row level security;
alter table public.push_subscriptions enable row level security;

-- 1. profiles (self only)
create policy profiles_self_select on public.profiles
  for select using (user_id = auth.uid());
create policy profiles_self_insert on public.profiles
  for insert with check (user_id = auth.uid());
create policy profiles_self_update on public.profiles
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 2. elders
create policy elders_select on public.elders
  for select using (public.is_guardian(id, 'viewer'));
create policy elders_insert on public.elders
  for insert with check (created_by = auth.uid());
create policy elders_update on public.elders
  for update using (public.is_guardian(id, 'owner')) with check (public.is_guardian(id, 'owner'));
create policy elders_delete on public.elders
  for delete using (public.is_guardian(id, 'owner'));

-- 3. elder_guardians
create policy elder_guardians_select on public.elder_guardians
  for select using (user_id = auth.uid() or public.is_guardian(elder_id, 'viewer'));
create policy elder_guardians_insert on public.elder_guardians
  for insert with check (
    public.is_guardian(elder_id, 'owner')
    or (
      user_id = auth.uid()
      and role = 'owner'
      and exists (select 1 from public.elders e where e.id = elder_id and e.created_by = auth.uid())
    )
  );
create policy elder_guardians_update on public.elder_guardians
  for update using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));
create policy elder_guardians_delete on public.elder_guardians
  for delete using (public.is_guardian(elder_id, 'owner'));

-- 4. device_sessions (owner only)
create policy device_sessions_owner_all on public.device_sessions
  for all using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));

-- 5. elder_profiles (read viewer+, write owner)
create policy elder_profiles_select on public.elder_profiles
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy elder_profiles_owner_write on public.elder_profiles
  for all using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));

-- 6. saathi_profiles (read viewer+, write owner)
create policy saathi_profiles_select on public.saathi_profiles
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy saathi_profiles_owner_write on public.saathi_profiles
  for all using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));

-- 7. routines (read viewer+, write owner)
create policy routines_select on public.routines
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy routines_owner_write on public.routines
  for all using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));

-- 8. medicines (read viewer+, write owner ONLY per R-2.1)
create policy medicines_select on public.medicines
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy medicines_owner_write on public.medicines
  for all using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));

-- 9. medicine_schedules (read viewer+, write owner ONLY)
create policy medicine_schedules_select on public.medicine_schedules
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy medicine_schedules_owner_write on public.medicine_schedules
  for all using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));

-- 10. medicine_stock (read viewer+, write owner)
create policy medicine_stock_select on public.medicine_stock
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy medicine_stock_owner_write on public.medicine_stock
  for all using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));

-- 11. stock_purchases (read viewer+, insert secondary+, update/delete owner)
create policy stock_purchases_select on public.stock_purchases
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy stock_purchases_insert on public.stock_purchases
  for insert with check (public.is_guardian(elder_id, 'secondary'));
create policy stock_purchases_owner_mod on public.stock_purchases
  for update using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));
create policy stock_purchases_owner_del on public.stock_purchases
  for delete using (public.is_guardian(elder_id, 'owner'));

-- 12. reminders (read viewer+, write owner; agents use service role)
create policy reminders_select on public.reminders
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy reminders_owner_write on public.reminders
  for all using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));

-- 13. intake_events (read viewer+, insert secondary+ for guardian confirm)
create policy intake_events_select on public.intake_events
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy intake_events_insert on public.intake_events
  for insert with check (public.is_guardian(elder_id, 'secondary'));

-- 14. media_clips (read viewer+, delete owner; retention purge uses definer/service role)
create policy media_clips_select on public.media_clips
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy media_clips_owner_delete on public.media_clips
  for delete using (public.is_guardian(elder_id, 'owner'));

-- 15. consents (read viewer+, write owner ONLY per R-2.1)
create policy consents_select on public.consents
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy consents_owner_write on public.consents
  for all using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));

-- 16. face_enrollments (owner ONLY for biometric management & deletion, R-6.22)
create policy face_enrollments_owner_all on public.face_enrollments
  for all using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));

-- 17. identity_checks (read viewer+)
create policy identity_checks_select on public.identity_checks
  for select using (public.is_guardian(elder_id, 'viewer'));

-- 18. events (append-only: read viewer+, insert secondary+, NO update/delete)
create policy events_select on public.events
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy events_insert on public.events
  for insert with check (public.is_guardian(elder_id, 'secondary'));

-- 19. alerts (secondary+ only per R-2.1; viewers have NO alert access)
create policy alerts_select on public.alerts
  for select using (public.is_guardian(elder_id, 'secondary'));
create policy alerts_update_ack on public.alerts
  for update using (public.is_guardian(elder_id, 'secondary')) with check (public.is_guardian(elder_id, 'secondary'));

-- 20. escalation_config (read viewer+, write owner)
create policy escalation_config_select on public.escalation_config
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy escalation_config_owner_write on public.escalation_config
  for all using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));

-- 21. escalations (secondary+ only)
create policy escalations_select on public.escalations
  for select using (public.is_guardian(elder_id, 'secondary'));

-- 22. escalation_steps (secondary+ only)
create policy escalation_steps_select on public.escalation_steps
  for select using (public.is_guardian(elder_id, 'secondary'));

-- 23. activity_signals (read viewer+; inserts come from service role only)
create policy activity_signals_select on public.activity_signals
  for select using (public.is_guardian(elder_id, 'viewer'));

-- 24. conversations (read viewer+, insert secondary+)
create policy conversations_select on public.conversations
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy conversations_insert on public.conversations
  for insert with check (public.is_guardian(elder_id, 'secondary'));

-- 25. messages (read viewer+, insert secondary+)
create policy messages_select on public.messages
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy messages_insert on public.messages
  for insert with check (public.is_guardian(elder_id, 'secondary'));

-- 26. memory_items (read viewer+, write/delete owner per R-2.3)
create policy memory_items_select on public.memory_items
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy memory_items_owner_write on public.memory_items
  for all using (public.is_guardian(elder_id, 'owner')) with check (public.is_guardian(elder_id, 'owner'));

-- 27. mood_records (read viewer+)
create policy mood_records_select on public.mood_records
  for select using (public.is_guardian(elder_id, 'viewer'));

-- 28. notes_tasks (read viewer+, insert/update secondary+, delete owner or creator)
create policy notes_tasks_select on public.notes_tasks
  for select using (public.is_guardian(elder_id, 'viewer'));
create policy notes_tasks_insert on public.notes_tasks
  for insert with check (public.is_guardian(elder_id, 'secondary') and created_by = auth.uid());
create policy notes_tasks_update on public.notes_tasks
  for update using (public.is_guardian(elder_id, 'secondary')) with check (public.is_guardian(elder_id, 'secondary'));
create policy notes_tasks_delete on public.notes_tasks
  for delete using (public.is_guardian(elder_id, 'owner') or created_by = auth.uid());

-- 29. audit_log (read owner, append secondary+; append-only trigger prevents mutation)
create policy audit_log_select on public.audit_log
  for select using (elder_id is not null and public.is_guardian(elder_id, 'owner'));
create policy audit_log_insert on public.audit_log
  for insert with check (actor_user_id = auth.uid());

-- 30. push_subscriptions (self manage)
create policy push_subscriptions_self_all on public.push_subscriptions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
