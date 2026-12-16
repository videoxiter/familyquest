-- В журнале только параметры сцены, без имён, токенов, заданий и координат кадров.
create table if not exists public.home_events(
 family_id uuid references public.families(id) on delete cascade,
 started bigint not null,
 place int not null,
 origin int not null,
 kind text not null,
 lead_slot int not null,
 action int not null,
 primary key(family_id,started)
);
alter table public.home_events enable row level security;
revoke all on public.home_events from public,anon,authenticated;

create or replace function public.home_tick(fam uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
 ms bigint:=floor(extract(epoch from now())*1000);
 stamp bigint:=ms/60000*60000;
 turn int:=(stamp/60000)::int;
 h int;
 prev public.home_events;
 dest int;
 mode text:='routine';
 job int:=0;
 areas int[];
 friends int;
begin
 select extract(hour from now() at time zone timezone) into h from public.families where id=fam;
 if h is null then return; end if;
 select * into prev from public.home_events where family_id=fam order by started desc limit 1;
 if prev.started>stamp-45000 then return; end if;
 select least(3,count(*)) into friends from public.members m join public.room_visits v on v.member_id=m.id
 join public.member_familiars p on p.member_id=m.id
 where m.family_id=fam and m.deleted_at is null and v.visible and p.species<>'none';
 select array_agg(zone order by zone) into areas from public.home_layouts
 where family_id=fam and jsonb_array_length(cells)>0 and exists(
   select from jsonb_array_elements_text(cells) with ordinality t(v,i)
   where (case when zone=5 then i=4 else i<=4 end) and v::int%20 in (0,12));
 if h<6 or h>=22 then
   dest:=3;
 elsif turn%3=0 and cardinality(areas)>0 then
   dest:=areas[1+(turn/6)%cardinality(areas)];
   mode:=case when friends>0 and turn%2=0 and exists(
     select from public.home_layouts l cross join lateral jsonb_array_elements_text(l.cells) with ordinality t(v,i)
     where l.family_id=fam and l.zone=dest and v::int%20 in (0,12)
       and (case when dest=5 then i=4 and ((l.cells->>2)::int%20 in (0,12) or (l.cells->>4)::int%20 in (0,12) or (l.cells->>9)::int%20 in (0,12))
       else i<=4 and ((i<4 and (l.cells->>(i::int))::int%20 in (0,12)) or (l.cells->>(i::int+3))::int%20 in (0,12)) end))
     then 'pair' else 'walk' end;
 elsif turn%3=1 and friends>0 then
   mode:='meet'; job:=(turn/3)%9;
   dest:=(array[4,12,1,11,1,2,2,9,14])[job+1];
 else
   dest:=case when turn%5=0 and h in (7,8,12,13,18,19) then 2
     else (array[1,2,4,5,6,8,9,10,11,12,13,14])[(turn+turn/12)%12+1] end;
 end if;
 insert into public.home_events values(fam,stamp,dest,coalesce(prev.place,1),mode,turn%(friends+1),job)
 on conflict do nothing;
 delete from public.home_events where family_id=fam and started<stamp-86400000;
end $$;

create or replace function public.home_heartbeat() returns void
language plpgsql security definer set search_path='' as $$
declare fam uuid;
begin
 for fam in select f.id from public.families f where exists(
   select from public.members m where m.family_id=f.id and m.deleted_at is null)
 loop perform public.home_tick(fam); end loop;
end $$;

create or replace function public.shared_home(p_since bigint default null,p_kind text default null,
 p_place int default null,p_actor int default 0,p_action int default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 fam uuid:=public.current_family_id();
 prev public.home_events;
 ms bigint;
 events jsonb;
begin
 if not exists(select from public.members where id=public.current_member_id() and family_id=fam and deleted_at is null)
 then raise exception 'forbidden'; end if;
 perform pg_advisory_xact_lock(hashtextextended(fam::text,62));
 perform public.home_tick(fam);
 select * into prev from public.home_events where family_id=fam order by started desc limit 1;
 ms:=floor(extract(epoch from clock_timestamp())*1000);
 if p_kind is not null then
   if p_since is distinct from prev.started then raise exception 'Сцена уже изменилась'; end if;
   if p_actor is null or p_actor not between 0 and 3 or p_place is null or p_place not between 1 and 14
     or p_kind not in ('call','all','walk','pair','meet') or p_action is null or p_action not between 0 and 17
     or (p_kind='meet' and (p_action>8 or p_place<>(array[4,12,1,11,1,2,2,9,14])[p_action+1]))
     or (p_kind in ('call','all') and p_action>0 and not (p_action=3 and p_place=7)
       and p_place<>(array[2,2,6,3,3,4,4,4,4,4,5,5,5,5,5,5,5])[p_action])
     or (p_kind in ('walk','pair') and p_action<>0)
     or (p_kind in ('walk','pair') and not exists(select from public.home_layouts
       where family_id=fam and zone=p_place and jsonb_array_length(cells)>0))
     or (p_place=7 and (select count(*) from public.assignments where family_id=fam and status='approved')<15)
     then raise exception 'Неверная сцена'; end if;
   if prev.kind in ('all','call','walk','pair','meet') and prev.started%60000<>0 and ms-prev.started<2000
     then raise exception 'Подожди пару секунд'; end if;
   insert into public.home_events values(fam,greatest(ms,prev.started+1),p_place,prev.place,p_kind,p_actor,p_action);
 end if;
 select jsonb_agg(to_jsonb(e) order by e.at desc) into events from (
  select started as at, place,origin,kind,lead_slot as actor,action from public.home_events
  where family_id=fam order by started desc limit 24
 ) e;
 return jsonb_build_object('now',floor(extract(epoch from clock_timestamp())*1000),'events',events,
   'layouts',(select jsonb_object_agg(zone,revision) from public.home_layouts where family_id=fam));
end $$;
revoke all on function public.home_tick(uuid),public.home_heartbeat(),public.shared_home(bigint,text,int,int,int) from public,anon,authenticated;
grant execute on function public.shared_home(bigint,text,int,int,int) to authenticated;

create or replace function public.home_recap() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(summary) order by summary.at desc),'[]') from (
   select min(started) as at, count(*) as total,
     count(*) filter(where kind in ('pair','meet')) as together,
     count(*) filter(where kind in ('walk','pair')) as walks,
     count(*) filter(where place=3 and kind='routine') as sleep
   from public.home_events where family_id=public.current_family_id()
     and started>=extract(epoch from now())*1000-86400000
     and exists(select from public.members where id=public.current_member_id()
       and family_id=public.current_family_id() and deleted_at is null)
   group by started/3600000
 ) summary
$$;
revoke all on function public.home_recap() from public,anon;
grant execute on function public.home_recap() to authenticated;
do $$
begin
 if exists(select from pg_extension where extname='pg_cron') then
   perform cron.schedule('fq-home-clock','* * * * *','select public.home_heartbeat();');
 end if;
end $$;
