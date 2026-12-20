-- M2: Private storage buckets, storage RLS, clip purge function, and pg_cron job stubs

-- Private buckets (never public; served via 60s signed URLs per R-11.2)
insert into storage.buckets (id, name, public)
values
  ('clips', 'clips', false),
  ('elder-photos', 'elder-photos', false),
  ('medicine-photos', 'medicine-photos', false)
on conflict (id) do nothing;

-- Object path convention: <elder_id>/<filename>
create policy storage_clips_guardian_read on storage.objects
  for select using (
    bucket_id = 'clips'
    and public.is_guardian(nullif(split_part(name, '/', 1), '')::uuid, 'secondary')
  );

create policy storage_clips_owner_delete on storage.objects
  for delete using (
    bucket_id = 'clips'
    and public.is_guardian(nullif(split_part(name, '/', 1), '')::uuid, 'owner')
  );

create policy storage_photos_guardian_read on storage.objects
  for select using (
    bucket_id in ('elder-photos', 'medicine-photos')
    and public.is_guardian(nullif(split_part(name, '/', 1), '')::uuid, 'viewer')
  );

create policy storage_photos_owner_write on storage.objects
  for all using (
    bucket_id in ('elder-photos', 'medicine-photos')
    and public.is_guardian(nullif(split_part(name, '/', 1), '')::uuid, 'owner')
  ) with check (
    bucket_id in ('elder-photos', 'medicine-photos')
    and public.is_guardian(nullif(split_part(name, '/', 1), '')::uuid, 'owner')
  );

-- Retention purge function (R-6.11): removes expired clip metadata rows.
-- Storage objects must be deleted via the Storage API (supabase.storage.from('clips').remove(...))
-- because Supabase Storage forbids direct SQL DELETE on storage.objects (protect_delete trigger).
create or replace function public.purge_expired_clips(p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted int := 0;
begin
  -- Delete expired media_clips metadata rows (intake_events.clip_id is ON DELETE SET NULL)
  with deleted as (
    delete from public.media_clips
    where expires_at <= p_now
    returning id
  )
  select count(*) into v_deleted from deleted;

  return v_deleted;
end;
$$;

-- Guarded pg_cron job stubs (wired to Edge Functions in M5/M9)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'smriti-care-tick',
      '* * * * *',
      $job$select 1; /* M5 replaces with net.http_post to Edge Function care-tick */$job$
    );
    perform cron.schedule(
      'smriti-purge-clips',
      '15 3 * * *',
      $job$select public.purge_expired_clips();$job$
    );
  end if;
exception
  when undefined_table or undefined_function or insufficient_privilege then
    raise notice 'pg_cron not available in this environment; skipping cron stub registration';
end;
$$;
