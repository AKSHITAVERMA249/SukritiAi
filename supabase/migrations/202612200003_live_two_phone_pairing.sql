-- Live guardian onboarding and elder phone pairing.
-- Pair secrets are random 256-bit values and are only stored as SHA-256 hashes.
alter table public.elder_profiles
  add column if not exists device_setup jsonb;

alter table public.device_sessions
  add column if not exists pairing_expires_at timestamptz,
  add column if not exists device_token_hash text;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'alerts'
  ) then
    execute 'alter publication supabase_realtime add table public.alerts';
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'events'
  ) then
    execute 'alter publication supabase_realtime add table public.events';
  end if;
end;
$$;

create or replace function public.complete_elder_onboarding(
  p_draft jsonb,
  p_pair_token text,
  p_device_label text default 'Elder phone'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_elder_id uuid;
  v_device_id uuid;
  v_medicine jsonb;
  v_medicine_id uuid;
  v_time text;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'guardian_auth_required' using errcode = '42501';
  end if;
  if length(p_pair_token) < 40 or length(p_pair_token) > 100 then
    raise exception 'invalid_pairing_token';
  end if;

  insert into public.profiles (user_id, full_name, phone, email)
  values (
    v_uid,
    coalesce(nullif(p_draft #>> '{guardian,fullName}', ''), 'Guardian'),
    nullif(p_draft #>> '{guardian,phone}', ''),
    coalesce(nullif(auth.jwt()->>'email', ''), nullif(p_draft #>> '{guardian,email}', ''))
  )
  on conflict (user_id) do update set
    full_name = excluded.full_name,
    phone = excluded.phone,
    email = excluded.email,
    updated_at = v_now;

  insert into public.elders (display_name, age, language, dialect, city, onboarding_completed, created_by)
  values (
    p_draft #>> '{elder,displayName}',
    nullif(p_draft #>> '{elder,age}', '')::int,
    coalesce(nullif(p_draft #>> '{elder,language}', ''), 'hi'),
    nullif(p_draft #>> '{elder,dialect}', ''),
    nullif(p_draft #>> '{elder,city}', ''),
    true,
    v_uid
  ) returning id into v_elder_id;

  insert into public.elder_guardians (elder_id, user_id, role, relation, escalation_order)
  values (v_elder_id, v_uid, 'owner', nullif(p_draft #>> '{guardian,relation}', ''), 1);

  insert into public.elder_profiles (
    elder_id, conditions, allergies, doctor_name, doctor_phone, emergency_contacts,
    profile_version, device_setup
  ) values (
    v_elder_id,
    coalesce(p_draft #> '{elder,conditions}', '[]'::jsonb),
    coalesce(p_draft #> '{elder,allergies}', '[]'::jsonb),
    nullif(p_draft #>> '{elder,doctorName}', ''),
    nullif(p_draft #>> '{elder,doctorPhone}', ''),
    jsonb_build_array(jsonb_build_object(
      'name', p_draft #>> '{elder,emergencyContactName}',
      'phone', p_draft #>> '{elder,emergencyContactPhone}',
      'consented', coalesce((p_draft #>> '{consents,whatsappAlerts}')::boolean, false)
    )),
    greatest(1, coalesce(nullif(p_draft->>'profileVersion', '')::int, 0) + 1),
    p_draft
  );

  insert into public.saathi_profiles (
    elder_id, address_style, humour_level, likes, dislikes, hobbies,
    media_favorites, family_members, topics_to_avoid
  ) values (
    v_elder_id,
    coalesce(nullif(p_draft #>> '{saathi,addressStyle}', ''), 'aap'),
    coalesce(nullif(p_draft #>> '{saathi,humourLevel}', ''), 'gentle'),
    coalesce(p_draft #> '{saathi,likes}', '[]'::jsonb),
    '[]'::jsonb,
    coalesce(p_draft #> '{saathi,hobbies}', '[]'::jsonb),
    coalesce(p_draft #> '{saathi,favorites}', '[]'::jsonb),
    coalesce(p_draft #> '{saathi,familyMembers}', '[]'::jsonb),
    coalesce(p_draft #> '{saathi,topicsToAvoid}', '[]'::jsonb)
  );

  insert into public.routines (
    elder_id, wake_time, sleep_time, quiet_hours_start, quiet_hours_end,
    meals, hydration_times, walk_times
  ) values (
    v_elder_id,
    coalesce(nullif(p_draft #>> '{routine,wakeTime}', '')::time, '06:30'),
    coalesce(nullif(p_draft #>> '{routine,sleepTime}', '')::time, '22:00'),
    coalesce(nullif(p_draft #>> '{routine,sleepTime}', '')::time, '22:00'),
    coalesce(nullif(p_draft #>> '{routine,wakeTime}', '')::time, '06:30'),
    coalesce(p_draft #> '{routine,meals}', '[]'::jsonb),
    coalesce(p_draft #> '{routine,hydrationTimes}', '[]'::jsonb),
    coalesce(p_draft #> '{routine,walkTimes}', '[]'::jsonb)
  );

  for v_medicine in select value from jsonb_array_elements(coalesce(p_draft->'medicines', '[]'::jsonb))
  loop
    insert into public.medicines (
      elder_id, name, strength, form, dose_units, with_food, criticality, instructions,
      reference_photos
    ) values (
      v_elder_id,
      v_medicine->>'name',
      nullif(v_medicine->>'strength', ''),
      coalesce(nullif(v_medicine->>'form', ''), 'tablet'),
      coalesce(nullif(v_medicine->>'doseUnits', '')::numeric, 1),
      coalesce(nullif(v_medicine->>'withFood', ''), 'any')::public.with_food_timing,
      coalesce(nullif(v_medicine->>'criticality', ''), 'routine')::public.medicine_criticality,
      nullif(v_medicine->>'instructions', ''),
      jsonb_strip_nulls(jsonb_build_array(
        jsonb_build_object('pill', nullif(v_medicine->>'pillPhotoPath', ''), 'strip', nullif(v_medicine->>'stripPhotoPath', ''))
      ))
    ) returning id into v_medicine_id;

    for v_time in select jsonb_array_elements_text(coalesce(v_medicine->'times', '[]'::jsonb))
    loop
      insert into public.medicine_schedules (elder_id, medicine_id, time_of_day)
      values (v_elder_id, v_medicine_id, v_time::time);
    end loop;

    insert into public.medicine_stock (
      medicine_id, elder_id, units_per_pack, units_remaining, lead_days, expiry_date
    ) values (
      v_medicine_id, v_elder_id,
      greatest(1, coalesce(nullif(v_medicine->>'unitsPerPack', '')::int, 10)),
      greatest(0, coalesce(nullif(v_medicine->>'unitsRemaining', '')::numeric, 0)),
      case when v_medicine->>'criticality' = 'critical' then 10 else 7 end,
      nullif(v_medicine->>'expiryDate', '')::date
    );
  end loop;

  insert into public.consents (elder_id, consent_type, granted, granted_by)
  select v_elder_id, c.consent_type::public.consent_type, c.granted, v_uid
  from (values
    ('camera_verification', coalesce((p_draft #>> '{consents,cameraVerification}')::boolean, false)),
    ('face_recognition', coalesce((p_draft #>> '{consents,faceRecognition}')::boolean, false)),
    ('activity_monitoring', coalesce((p_draft #>> '{consents,activityMonitoring}')::boolean, false)),
    ('location_sharing', coalesce((p_draft #>> '{consents,locationSharing}')::boolean, false)),
    ('whatsapp_alerts', coalesce((p_draft #>> '{consents,whatsappAlerts}')::boolean, false))
  ) as c(consent_type, granted);

  insert into public.escalation_config (elder_id) values (v_elder_id);
  insert into public.device_sessions (elder_id, device_label, token_hash, created_by, pairing_expires_at)
  values (
    v_elder_id, coalesce(nullif(p_device_label, ''), 'Elder phone'),
    encode(digest(p_pair_token, 'sha256'), 'hex'), v_uid, v_now + interval '24 hours'
  ) returning id into v_device_id;

  insert into public.events (elder_id, type, payload, ts)
  values (v_elder_id, 'onboarding_completed', jsonb_build_object(
    'medicine_count', jsonb_array_length(coalesce(p_draft->'medicines', '[]'::jsonb)),
    'device_pairing_created', true
  ), v_now);

  return jsonb_build_object('elder_id', v_elder_id, 'device_session_id', v_device_id);
end;
$$;

revoke all on function public.complete_elder_onboarding(jsonb, text, text) from public, anon;
grant execute on function public.complete_elder_onboarding(jsonb, text, text) to authenticated;

create or replace function public.redeem_elder_pairing(p_pair_token text, p_device_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_result jsonb;
begin
  if length(p_pair_token) < 40 or length(p_pair_token) > 100
    or length(p_device_token) < 40 or length(p_device_token) > 100 then
    raise exception 'invalid_pairing_token';
  end if;
  update public.device_sessions ds
  set last_synced_at = now(), pairing_expires_at = null,
      device_token_hash = encode(digest(p_device_token, 'sha256'), 'hex')
  from public.elder_profiles ep
  where ep.elder_id = ds.elder_id
    and ds.token_hash = encode(digest(p_pair_token, 'sha256'), 'hex')
    and ds.revoked_at is null
    and ds.pairing_expires_at > now()
  returning jsonb_build_object(
    'elder_id', ds.elder_id,
    'device_session_id', ds.id,
    'setup', ep.device_setup
  ) into v_result;
  if v_result is null then
    raise exception 'pairing_link_invalid_expired_or_revoked';
  end if;
  return v_result;
end;
$$;

revoke all on function public.redeem_elder_pairing(text, text) from public;
grant execute on function public.redeem_elder_pairing(text, text) to anon, authenticated;

create or replace function public.get_elder_device_setup(p_device_token text)
returns jsonb
language sql
security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'elder_id', ds.elder_id,
    'device_session_id', ds.id,
    'setup', ep.device_setup
  )
  from public.device_sessions ds
  join public.elder_profiles ep on ep.elder_id = ds.elder_id
  where ds.device_token_hash = encode(digest(p_device_token, 'sha256'), 'hex')
    and ds.revoked_at is null
    and length(p_device_token) between 40 and 100
  limit 1;
$$;

revoke all on function public.get_elder_device_setup(text) from public;
grant execute on function public.get_elder_device_setup(text) to anon, authenticated;
