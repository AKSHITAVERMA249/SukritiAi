-- Private, opt-in recall. No bearer credentials, transcripts, or memories in demo rooms.
begin;
create extension if not exists pg_cron;
create schema sukriti;
revoke all on schema sukriti from public,anon,authenticated;
create table sukriti.people(
 id uuid primary key references public.elders on delete cascade,
 owner_id uuid not null references auth.users on delete cascade,
 profile jsonb not null, revision int not null default 1,
 enabled boolean not null default false, sharing boolean not null default false,
 transcript boolean not null default false, consent int not null default 0,
 code_hash bytea unique, expires timestamptz, token_hash bytea unique,
 updated timestamptz default now(), synced timestamptz, last_error text
);
create table sukriti.notes(
 elder uuid references sukriti.people on delete cascade,
 id uuid default gen_random_uuid(), at timestamptz not null default now(),
 kind text not null check(kind in ('turn','emergency','urgent','sos','medicine','review','preference','correction')),
 fact text not null, vec public.vector(384), raw jsonb, source_id uuid,
 actor uuid, outcome text, approved boolean default false, revoked boolean default false,
 primary key(elder,id)
);
create index notes_time on sukriti.notes(elder,at desc);
create table sukriti.digests(
 elder uuid references sukriti.people on delete cascade,
 period text check(period in ('day','week')), start_date date, details jsonb,
 updated timestamptz default now(), version int default 1, primary key(elder,period,start_date)
);
alter table sukriti.people enable row level security;
alter table sukriti.notes enable row level security;
alter table sukriti.digests enable row level security;
revoke all on all tables in schema sukriti from public,anon,authenticated;

create function sukriti.digest_period(e uuid,d date) returns void language plpgsql
set search_path=pg_catalog,sukriti as $$
declare tz text; w date:=date_trunc('week',d)::date; payload jsonb;
begin
 select timezone into tz from public.elders where id=e;
 select jsonb_build_object(
  'conversations',count(*) filter(where kind='turn'),
  'incidents',count(*) filter(where kind in ('emergency','urgent','sos')),
  'falseAlarms',count(*) filter(where outcome='false_alarm' and kind in ('emergency','urgent','sos')),
  'sources',jsonb_agg(id order by at),
  'highlights',coalesce((array_agg(distinct fact order by fact) filter(where kind in ('turn','medicine','correction')))[1:8],'{}'),
  'reviews',coalesce(array_agg(fact order by at) filter(where kind='review'),'{}')
 ) into payload from notes where elder=e and not revoked and at>=d::timestamp at time zone tz
 and at<(d+1)::timestamp at time zone tz;
 if payload->>'sources' is null then
   delete from digests where elder=e and period='day' and start_date=d;
 else
   insert into digests(elder,period,start_date,details) values(e,'day',d,payload)
   on conflict(elder,period,start_date) do update set details=excluded.details,updated=now(),version=digests.version+1
   where digests.details is distinct from excluded.details;
 end if;
 select jsonb_build_object('days',count(*),'conversations',sum((details->>'conversations')::int),
   'incidents',sum((details->>'incidents')::int),'falseAlarms',sum((details->>'falseAlarms')::int),
   'sources',jsonb_agg(start_date order by start_date),
   'highlights',(select coalesce(jsonb_agg(item),'[]') from (
      select item from digests di cross join lateral jsonb_array_elements_text(di.details->'highlights') item
      where di.elder=e and period='day' and start_date between w and w+6 group by item
      order by count(*) desc,max(start_date) desc,item limit 8) highlights),
   'reviews',(select coalesce(jsonb_agg(item),'[]') from digests di cross join lateral jsonb_array_elements_text(di.details->'reviews') item
      where di.elder=e and period='day' and start_date between w and w+6)
 ) into payload from digests where elder=e and period='day' and start_date between w and w+6;
 if payload->>'sources' is null then
   delete from digests where elder=e and period='week' and start_date=w;
 else
   insert into digests(elder,period,start_date,details) values(e,'week',w,payload)
   on conflict(elder,period,start_date) do update set details=excluded.details,updated=now(),version=digests.version+1
   where digests.details is distinct from excluded.details;
 end if;
end $$;

create function sukriti.maintain() returns void language plpgsql security definer
set search_path=pg_catalog,sukriti as $$
declare r record; d date;
begin
 for r in select p.id,el.timezone from people p join public.elders el on el.id=p.id
    where p.enabled and (p.synced is null or p.synced < now()-interval '23 hours'
      or (p.synced at time zone el.timezone)::date < (now() at time zone el.timezone)::date)
    for update of p skip locked loop
  begin
   update notes set raw=null where elder=r.id and raw is not null and at<now()-interval '7 days';
   delete from notes where elder=r.id and at<now()-interval '90 days';
   for d in select distinct (at at time zone r.timezone)::date from notes where elder=r.id and at>=now()-interval '29 days'
   loop perform digest_period(r.id,d); end loop;
   delete from digests where elder=r.id and start_date < (now() at time zone r.timezone)::date-
     case when period='day' then 29 else 89 end;
   update people set synced=now(),last_error=null where id=r.id;
  exception when others then
   update people set last_error=sqlstate where id=r.id;
  end;
 end loop;
end $$;
revoke all on function sukriti.maintain() from public;
select cron.schedule('sukriti-private-digests','15 * * * *','select sukriti.maintain()');

create function public.sukriti_owner(op text, elder_id_arg uuid default null, body jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=pg_catalog,sukriti,extensions as $$
declare u uuid:=auth.uid(); e uuid:=elder_id_arg; p people; n notes; code text; item uuid; reason text;
 profile_data jsonb:=body->'profile'; tz text; decision text:=body->>'outcome';
begin
 if u is null then raise exception 'Sign in required'; end if;
 if op='list' then return coalesce((select jsonb_agg(jsonb_build_object('id',el.id,'name',el.display_name) order by el.created_at)
   from people s join public.elders el on el.id=s.id where s.owner_id=u and public.is_guardian(s.id,'owner')),'[]'); end if;
 if op in ('create','update') then
  if coalesce(length(trim(profile_data#>>'{elder,displayName}')),0) not between 1 and 120 or
    length(profile_data::text)>64000 then raise exception 'Invalid profile'; end if;
  if op='create' then
   insert into public.elders(display_name,created_by,onboarding_completed) values(profile_data#>>'{elder,displayName}',u,true) returning id into e;
   insert into public.elder_guardians(elder_id,user_id,role) values(e,u,'owner');
   insert into people(id,owner_id,profile) values(e,u,profile_data);
   return jsonb_build_object('id',e);
  end if;
 end if;
 select * into p from people where id=e and owner_id=u and public.is_guardian(e,'owner') for update;
 if not found then raise exception 'Owner access required'; end if;
 select timezone into tz from public.elders where id=e;
 if op='update' then
  update people set profile=profile_data,revision=revision+1,updated=now() where id=e;
  update public.elders set display_name=profile_data#>>'{elder,displayName}' where id=e;
 elsif op='pair' then
  code:=encode(gen_random_bytes(12),'hex');
  update people set code_hash=sha256(convert_to(code,'utf8')),expires=now()+interval '10 min' where id=e;
  return jsonb_build_object('code',code);
 elsif op='revoke' then
  update people set token_hash=null,code_hash=null,expires=null,consent=consent+1 where id=e;
 elsif op='erase' then
  delete from notes where elder=e; delete from digests where elder=e;
  update people set token_hash=null,code_hash=null,enabled=false,sharing=false,transcript=false,consent=consent+1 where id=e;
 elsif op='view' then
  return jsonb_build_object('id',e,'revision',p.revision,'profile',p.profile,'enabled',p.enabled,'sharing',p.sharing,
    'paired',p.token_hash is not null,'synced',p.synced,'error',p.last_error,
    'digests',case when p.sharing and p.enabled then coalesce((select jsonb_agg(to_jsonb(s) order by start_date desc) from digests s where elder=e),'[]') else '[]' end,
    'items',case when p.sharing and p.enabled then coalesce((select jsonb_agg(to_jsonb(s) order by at desc) from (
       select id,at,kind,fact,source_id,outcome,approved from notes where elder=e and not revoked order by at desc limit 150) s),'[]') else '[]' end);
 elsif op in ('review','approve','undo','correct','remove') and p.sharing and p.enabled then
  item:=(body->>'id')::uuid;
  select * into n from notes where elder=e and id=item and not revoked for update;
  if not found then raise exception 'Unknown source'; end if;
  reason:=left(trim(body->>'reason'),400);
  if op in ('review','correct') and coalesce(length(reason),0)<3 then raise exception 'Reason required'; end if;
  if op='review' and n.kind in ('emergency','urgent','sos') and decision in ('confirmed','false_alarm','test','unresolved') then
    update notes set outcome=decision where elder=e and id=item;
    update notes set revoked=true where elder=e and source_id=item and kind='preference';
    insert into notes(elder,kind,source_id,actor,outcome,fact) values(e,'review',item,u,decision,decision||' — '||reason);
    if decision in ('confirmed','false_alarm') then
      insert into notes(elder,kind,source_id,actor,fact) values(e,'preference',item,u,
        case when decision='false_alarm' then 'For ordinary, nonurgent questions, repeat unclear words and ask for clarification.'
        else 'Use short, calm sentences and check understanding after urgent conversations.' end);
    end if;
  elsif op in ('approve','undo') and n.kind='preference' then
    update notes set approved=(op='approve'),actor=u where elder=e and id=item;
  elsif op in ('correct','remove') and n.kind in ('turn','correction','preference') then
    update notes set revoked=true,raw=null,vec=null,fact='Removed' where elder=e and (id=item or source_id=item);
    if op='correct' then insert into notes(elder,kind,source_id,actor,fact) values(e,'correction',item,u,reason); end if;
  else raise exception 'Unsupported review'; end if;
  perform digest_period(e,(n.at at time zone tz)::date);
  perform digest_period(e,(now() at time zone tz)::date);
 else raise exception 'Operation unavailable'; end if;
 return '{"ok":true}';
end $$;
revoke all on function public.sukriti_owner(text,uuid,jsonb) from public,anon;
grant execute on function public.sukriti_owner(text,uuid,jsonb) to authenticated;

create function public.sukriti_device(op text, credential text, body jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=pg_catalog,sukriti,extensions,public as $$
declare p people; e uuid; token text; h bytea:=sha256(convert_to(credential,'utf8')); tz text;
 v public.vector(384):=(body->>'vector')::public.vector; q text:=left(body->>'query',500);
 entry uuid; category text:=body->>'kind'; memo text:=left(trim(body->>'fact'),440);
 mode boolean; sharing_ok boolean; store_raw boolean; at_time timestamptz; terms text[];
begin
 if coalesce(length(credential),0)<24 then raise exception 'Pairing required'; end if;
 if op='pair' then
  select * into p from people where code_hash=h and expires>now() for update;
  if not found or not exists (select 1 from public.elder_guardians g where g.elder_id=p.id and g.user_id=p.owner_id and g.role='owner') then raise exception 'Invalid code'; end if;
  token:=encode(gen_random_bytes(32),'hex');
  update people set code_hash=null,expires=null,token_hash=sha256(convert_to(token,'utf8')),consent=consent+1,
    enabled=false,sharing=false,transcript=false where id=p.id;
  update notes set raw=null where elder=p.id and raw is not null;
  return jsonb_build_object('token',token,'name',p.profile#>>'{elder,displayName}','id',p.id,'consent',p.consent+1,'profile',p.profile);
 end if;
 select * into p from people where token_hash=h for update;
 if not found or not exists (select 1 from public.elder_guardians g where g.elder_id=p.id and g.user_id=p.owner_id and g.role='owner') then raise exception 'Device not paired'; end if;
 e:=p.id;
 select timezone into tz from public.elders where id=e;
 if op='consent' then
  mode:=coalesce((body->>'recall')::boolean,false);
  sharing_ok:=mode and coalesce((body->>'share')::boolean,false);
  store_raw:=mode and coalesce((body->>'raw')::boolean,false);
  if not mode then
    delete from notes where elder=e;
    delete from digests where elder=e;
  elsif not store_raw then update notes set raw=null where elder=e and raw is not null;
  end if;
  update people set enabled=mode,sharing=sharing_ok,transcript=store_raw,consent=consent+1,updated=now() where id=e;
  return jsonb_build_object('enabled',mode,'sharing',sharing_ok,'raw',store_raw,'consent',p.consent+1);
 elsif op='status' then
  return jsonb_build_object('enabled',p.enabled,'sharing',p.sharing,'raw',p.transcript,'consent',p.consent,
    'id',p.id,'name',p.profile#>>'{elder,displayName}');
 elsif op='unpair' then
  update people set token_hash=null,consent=consent+1 where id=e; return '{"ok":true}';
 end if;
 if not p.enabled or (body->>'consent')::int is distinct from p.consent then return '{"enabled":false}'; end if;
 if op='lookup' then
  terms:=array(select distinct t from regexp_split_to_table(lower(q),'[[:space:]?,।.!]+') t where length(t)>2 and t not in ('the','and','what','मेरे','मुझे','कैसे','हैं','क्या','मेरा','कौन','था','आपको'));
  return jsonb_build_object('enabled',true,'consent',p.consent,'elder',e,'date',(now() at time zone tz)::date,
    'profile',jsonb_build_object('name',p.profile#>>'{elder,displayName}','language',p.profile#>>'{elder,language}',
       'dialect',p.profile#>>'{elder,dialect}','routine',p.profile->'routine','preferences',p.profile->'saathi',
       'relation',p.profile#>>'{guardian,relation}'),
    'preferences',(select jsonb_agg(fact) from (select distinct fact from notes where elder=e and kind='preference' and approved and not revoked and at>now()-interval '90 days' limit 5) a),
    'matches',(select jsonb_agg(jsonb_build_object('date',local_day,'fact',fact,'source',id,'kind',kind) order by score desc) from (
       select id,kind,fact,(at at time zone tz)::date as local_day,
          coalesce(1-(vec <=> v),0)*.6 + .35*(select count(*) from unnest(terms) term where strpos(lower(fact),term)>0)
          + .15*exp(-extract(epoch from now()-at)/1209600) + case when kind='correction' then .25 else 0 end score
       from notes where elder=e and not revoked and kind in ('turn','correction','medicine')
         and at>=now()-interval '90 days' order by score desc limit 5) ranked),
    'summaries',(select jsonb_agg(item) from (select jsonb_build_object('period',period,'start',start_date,'topics',details->'highlights') item
      from (select distinct on (period) * from digests where elder=e order by period,start_date desc) latest) t));
 elsif op='append' then
  if category is null or category not in ('turn','sos','emergency','urgent','medicine') or coalesce(length(memo),0)=0 then raise exception 'Invalid note'; end if;
  entry:=(body->>'id')::uuid;
  at_time:=coalesce((body->>'at')::timestamptz,now());
  if at_time<now()-interval '7 days' or at_time>now()+interval '5 minutes' then raise exception 'Stale event'; end if;
  insert into notes(elder,id,kind,fact,vec,raw,at) values(e,entry,category,memo,v,
    case when p.transcript and category='turn' then body->'raw' end,at_time)
    on conflict do nothing;
  if not found then return '{"duplicate":true}'; end if;
  if category='turn' and body->>'preference' in ('slow','short','hindi','repeat') then
   insert into notes(elder,kind,source_id,fact) values(e,'preference',entry,
    case body->>'preference' when 'slow' then 'Speak slowly with short phrases and pauses.'
      when 'short' then 'Use a single short sentence at a time.' when 'hindi' then 'Prefer simple Hindi.'
      else 'Repeat the main point once, using plain language.' end);
  end if;
  perform digest_period(e,(at_time at time zone tz)::date);
  return '{"saved":true}';
 end if;
 raise exception 'Unknown operation';
end $$;
revoke all on function public.sukriti_device(text,text,jsonb) from public,authenticated,anon;
grant execute on function public.sukriti_device(text,text,jsonb) to service_role;
commit;
