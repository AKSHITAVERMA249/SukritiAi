-- Audit fixes #2 & #3: live elder phone heartbeat RPC + append-only dose_reviews history

-- 1. Paired elder phone heartbeat updates device_sessions.last_synced_at
create or replace function public.touch_device_heartbeat(p_device_token text)
returns timestamptz
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_now timestamptz := now();
  v_updated timestamptz;
begin
  if length(coalesce(p_device_token, '')) not between 40 and 100 then
    return null;
  end if;

  update public.device_sessions
  set last_synced_at = v_now
  where device_token_hash = encode(digest(p_device_token, 'sha256'), 'hex')
    and revoked_at is null
  returning last_synced_at into v_updated;

  return v_updated;
end;
$$;

revoke all on function public.touch_device_heartbeat(text) from public;
grant execute on function public.touch_device_heartbeat(text) to anon, authenticated;

-- 2. Append-only per-dose observation & guardian review history (shared across guardians)
create table public.dose_reviews (
  id uuid primary key default gen_random_uuid(),
  elder_id uuid not null references public.elders (id) on delete cascade,
  slot_key text not null,
  medicine_label text not null,
  scheduled_time text not null default '',
  camera_note text not null default '',
  review_status text not null check (review_status in ('pending', 'confirmed', 'uncertain', 'incorrect')),
  reviewed_by uuid references auth.users (id),
  reviewed_by_name text not null,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists idx_dose_reviews_elder_slot on public.dose_reviews (elder_id, slot_key, created_at desc);

alter table public.dose_reviews enable row level security;

create policy dose_reviews_guardian_read on public.dose_reviews
  for select using (public.is_guardian(elder_id, 'viewer'));

create policy dose_reviews_guardian_insert on public.dose_reviews
  for insert with check (public.is_guardian(elder_id, 'secondary'));

create trigger trg_dose_reviews_append_only
  before update or delete on public.dose_reviews
  for each row execute function public.prevent_row_mutation();
