-- M2 pgTAP tests: RLS coverage, role hierarchy (R-2.1), append-only events (R-12.1), clip purge (R-6.11)
begin;
select plan(12);

-- 1. Every public table MUST have RLS enabled
select is(
  (
    select count(*)::int
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and not c.relrowsecurity
  ),
  0,
  'all public tables have RLS enabled'
);

-- Seed test users (owner, secondary, viewer, outsider)
insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@test.local'),
  ('10000000-0000-0000-0000-000000000002', 'secondary@test.local'),
  ('10000000-0000-0000-0000-000000000003', 'viewer@test.local'),
  ('10000000-0000-0000-0000-000000000004', 'outsider@test.local')
on conflict (id) do nothing;

insert into public.elders (id, display_name, created_by)
values ('20000000-0000-0000-0000-000000000001', 'Dadi Test', '10000000-0000-0000-0000-000000000001');

insert into public.elder_guardians (elder_id, user_id, role, escalation_order) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'owner', 1),
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'secondary', 2),
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 'viewer', 3);

insert into public.medicines (id, elder_id, name, criticality)
values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Amlodipine', 'critical');

insert into public.alerts (id, elder_id, type, severity, title, idempotency_key)
values ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'missed_med', 'S2', 'Missed critical dose', 'alert-test-1');

insert into public.events (id, elder_id, type, severity, payload)
values ('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'onboarding_completed', null, '{}'::jsonb);

insert into public.media_clips (id, elder_id, storage_path, face_redacted, expires_at) values
  ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001/expired.jpg', true, now() - interval '1 day'),
  ('60000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001/fresh.jpg', true, now() + interval '20 days');

-- 2. Test events is append-only (UPDATE raises)
select throws_ok(
  $$update public.events set type = 'tampered' where id = '50000000-0000-0000-0000-000000000001'$$,
  'events is append-only; UPDATE is not permitted'
);

-- 3. Test events is append-only (DELETE raises)
select throws_ok(
  $$delete from public.events where id = '50000000-0000-0000-0000-000000000001'$$,
  'events is append-only; DELETE is not permitted'
);

-- 4. Test purge_expired_clips deletes ONLY expired rows
select is(public.purge_expired_clips(now()), 1, 'purge_expired_clips removes 1 expired clip');
select is((select count(*)::int from public.media_clips), 1, 'fresh clip remains after purge');

-- Switch to authenticated role for RLS assertions
set local role authenticated;

-- 5. Owner can read elders & alerts
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);
select is((select count(*)::int from public.elders where id = '20000000-0000-0000-0000-000000000001'), 1, 'owner reads elder');
select is((select count(*)::int from public.alerts where id = '40000000-0000-0000-0000-000000000001'), 1, 'owner reads alerts');

-- 6. Secondary can read alerts, CANNOT insert medicines (R-2.1)
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', true);
select is((select count(*)::int from public.alerts where id = '40000000-0000-0000-0000-000000000001'), 1, 'secondary reads alerts');
select throws_ok(
  $$insert into public.medicines (elder_id, name) values ('20000000-0000-0000-0000-000000000001', 'Forbidden')$$,
  '42501',
  null,
  'secondary cannot create medicines'
);

-- 7. Viewer can read medicines, CANNOT read alerts (R-2.1)
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000003', true);
select is((select count(*)::int from public.medicines where id = '30000000-0000-0000-0000-000000000001'), 1, 'viewer reads medicines');
select is((select count(*)::int from public.alerts where id = '40000000-0000-0000-0000-000000000001'), 0, 'viewer cannot read alerts');

-- 8. Outsider sees zero rows
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000004', true);
select is((select count(*)::int from public.elders where id = '20000000-0000-0000-0000-000000000001'), 0, 'non-member cannot read elders');

select * from finish();
rollback;
