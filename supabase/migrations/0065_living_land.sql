-- Общие грядки, праздничный двор и очередь строек за беседкой.
create table if not exists public.family_land(
 family_id uuid primary key references public.families on delete cascade,
 revision integer not null default 0,
 plots jsonb not null default '[null,null,null]',
 festive_year int not null default 0,
 festive int not null default 0,
 completed int[] not null default '{}',
 project int,
 points int not null default 0,
 voting bigint,
 pending bigint
);
create table if not exists public.land_votes(
 family_id uuid references public.families on delete cascade,
 member_id uuid references public.members on delete cascade,
 choice int not null check(choice between 0 and 7),
 primary key(family_id,member_id)
);
alter table public.family_land enable row level security;
alter table public.land_votes enable row level security;
revoke all on public.family_land,public.land_votes from public,anon,authenticated;

-- Игровая погода на полчаса. Время года и часы определяет календарь семьи.
create or replace function public.land_sky(ms bigint,tz text) returns jsonb
language sql stable set search_path='' as $$
 with stamp as (select to_timestamp(ms/1000.0) at time zone tz as dt),
 periods as (select extract(month from dt)::int%12/3 season,extract(hour from dt)::int hr,
   floor(ms/1800000)::bigint slot,dt from stamp),
 sky as (select *,case when season=0 then array[1,2,2,4,0,3,5,0,2,1,4,0,3]
   else array[0,1,6,6,4,0,3,5,1,0,6,4,0] end cycle from periods)
 select jsonb_build_object('weather',cycle[1+(slot%13)::int],'previous',cycle[1+((slot+12)%13)::int],
   'season',season,'hour',hr,'minute',extract(minute from dt)::int,'year',extract(year from dt+interval '1 month')::int,
   'newyear',to_char(dt,'MMDDHH24')='010100','phase',(ms%1800000)/1800000.0)
 from sky
$$;
revoke all on function public.land_sky(bigint,text) from public,anon,authenticated;

-- Автоуход завершает три шага за полчаса. Ручной уход ускоряет созревание.
create or replace function public.plot_state(p jsonb,ms bigint) returns jsonb
language plpgsql immutable set search_path='' as $$
declare
 age bigint:=greatest(0,ms-(p->>'at')::bigint);
 manual int:=coalesce((p->>'care')::int,0);
 care int:=manual | case when age>=1800000 then 7 when age>=1200000 then 3 when age>=600000 then 1 else 0 end;
 span int:=3600000-600000*((manual&1)+((manual>>1)&1)+((manual>>2)&1));
begin
 if p->>'seed' is null then return 'null'::jsonb; end if;
 return p||jsonb_build_object('done',care,'stage',least(4,age*4/span),'seconds',greatest(0,(span-age+999)/1000));
end $$;
revoke all on function public.plot_state(jsonb,bigint) from public,anon,authenticated;

-- Даже без зрителей питомцы поливают, пропалывают и подкармливают по очереди.
create or replace function public.land_tick() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 f uuid:=new.family_id;
 s public.family_land;
 sky jsonb;
 hr int;
 mn int;
 weather int;
 cue text;
 dest int;
 active int;
 winner int;
begin
 if tg_when='AFTER' then
   if new.plan ? 'nature' then
     update public.home_events set plan=jsonb_set(plan||new.plan,'{workshop,working}','null')
       where family_id=f and started=new.started;
   end if;
   return null;
 end if;
 if new.started%60000<>0 then
   -- Короткая ручная перебивка отменяет начатую смену, как в мастерской.
   update public.family_land set pending=null where family_id=f and pending is not null and new.started-pending<40000;
   return new;
 end if;
 select public.land_sky(new.started,timezone) into sky from public.families where id=f;
 hr:=(sky->>'hour')::int; mn:=(sky->>'minute')::int; weather:=(sky->>'weather')::int;
 insert into public.family_land(family_id) values(f) on conflict do nothing;
 select * into s from public.family_land where family_id=f for update;
 if s.pending is not null then
   if new.started-s.pending between 40000 and 150000 then s.points:=s.points+1; end if;
   s.pending:=null;
   if s.points>=16 then
     s.completed:=array_append(s.completed,s.project); s.points:=0; s.project:=null;
   end if;
   update public.family_land set pending=null,completed=s.completed,project=s.project,points=s.points,revision=revision+1 where family_id=f;
 end if;
 if s.project is null and cardinality(s.completed)<8 and exists(
   select from public.pet_workshops where family_id=f and shifts+bonus>=256) then
   if s.voting is null then
     s.voting:=new.started;
     update public.family_land set voting=s.voting,revision=revision+1 where family_id=f;
   end if;
   select count(*) into active from public.members where family_id=f and deleted_at is null;
   if new.started-s.voting>=86400000 or active<=(select count(*) from public.land_votes v
       join public.members m on m.id=v.member_id and m.family_id=f and m.deleted_at is null where v.family_id=f) then
     select k into winner from generate_series(0,7) k where not k=any(s.completed)
       order by (select count(*) from public.land_votes v join public.members m on m.id=v.member_id
          where m.deleted_at is null and m.family_id=f and v.family_id=f and choice=k) desc,k limit 1;
     delete from public.land_votes where family_id=f;
     s.project:=winner;
     update public.family_land set project=winner,voting=null,revision=revision+1 where family_id=f;
   end if;
 end if;
 if mn in (0,30) and exists(select from public.pet_workshops where family_id=f and shifts+bonus<256) then return new; end if;
 if (sky->>'newyear')::boolean and mn<10 then
   cue:='salute';dest:=5;
 elsif hr between 6 and 21 then
   if mn in (15,45) and s.project is not null then
     cue:='park';dest:=13;
     update public.family_land set pending=new.started where family_id=f;
   elsif mn%10=5 and exists(select from jsonb_array_elements(s.plots) p where p->>'seed' is not null and
       (public.plot_state(p,new.started)->>'stage')::int<4) then cue:='tend';dest:=6;
   elsif mn%10=3 then
     cue:=case when hr>=19 then 'lights' when hr>=17 then 'hedgehog'
       when mn=3 then 'bird' when mn=13 then 'squirrel' else 'butterfly' end;
     dest:=case when cue in ('bird','squirrel') then 14 else 6 end;
   elsif mn%10=7 then
     cue:=case when weather=6 then (array['umbrella','shelter','splash'])[1+(mn/10)%3]
       when weather=2 then (array['snowman','shovel','fire'])[1+(mn/10)%3]
       when (sky->>'previous')::int=6 then 'splash'
       when weather=0 and (sky->>'season')::int=2 then case when mn<30 then 'sunbathe' else 'shade' end
       when weather in (3,5) then 'fire' else 'shade' end;
     dest:=case cue when 'fire' then 1 when 'shelter' then 13 when 'shade' then 6 else 5 end;
   end if;
 end if;
 if cue is not null then
   new.kind:='all';new.place:=dest;new.action:=0;
   new.plan:=jsonb_build_object('nature',cue,'site',s.project);
 end if;
 return new;
end $$;
revoke all on function public.land_tick() from public,anon,authenticated;
drop trigger if exists nature_route on public.home_events;
drop trigger if exists zz_land_scene on public.home_events;
create trigger nature_route before insert on public.home_events for each row execute function public.land_tick();
create trigger zz_land_scene after insert on public.home_events for each row execute function public.land_tick();

create or replace function public.living_land(p_action text default 'read',p_index int default 0,
 p_value int default 0,p_revision int default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 f uuid:=public.current_family_id();
 viewer uuid:=public.current_member_id();
 s public.family_land;
 tz text;
 sky jsonb;
 ms bigint;
 year_no int;
 p jsonb;
 bit_no int;
 cue text;
 dest int;
 last_event bigint;
 votes int[];
begin
 select a.timezone into tz from public.families a join public.members m on a.id=m.family_id
   where m.id=viewer and m.deleted_at is null and a.id=f;
 if tz is null then raise exception 'forbidden'; end if;
 if p_action is distinct from 'read' then
   perform pg_advisory_xact_lock(hashtextextended(f::text,62));
 end if;
 select * into s from public.family_land where family_id=f;
 if not found then
   insert into public.family_land(family_id) values(f) on conflict do nothing;
 end if;
 if p_action='read' then select * into s from public.family_land where family_id=f;
 else select * into s from public.family_land where family_id=f for update; end if;
 ms:=floor(extract(epoch from clock_timestamp())*1000);
 sky:=public.land_sky(ms,tz);
 year_no:=(sky->>'year')::int;
 if s.festive_year<>year_no then s.festive:=0; end if;
 if p_action is distinct from 'read' then
   if p_revision is distinct from s.revision then raise exception 'Участок уже изменился'; end if;
   if p_index is null or p_value is null then raise exception 'Неверные параметры'; end if;
   if p_action in ('plant','care','collect') and p_index between 0 and 2 then
     p:=public.plot_state(s.plots->p_index,ms);
     if p_action='plant' and p='null'::jsonb and p_value between 0 and 2 then
       p:=jsonb_build_object('seed',p_value,'at',ms,'care',0);
     elsif p_action='care' and p_value between 0 and 2 and (p->>'stage')::int<4 then
       bit_no:=1<<p_value;
       if ((p->>'done')::int&bit_no)<>0 then raise exception 'Уже сделано'; end if;
       p:=jsonb_set(s.plots->p_index,'{care}',to_jsonb((p->>'care')::int|bit_no));
     elsif p_action='collect' and (p->>'stage')::int=4 then
       insert into public.family_homes(family_id,harvest,revision) values(f,1,1)
       on conflict(family_id) do update set harvest=family_homes.harvest+1,revision=family_homes.revision+1;
       p:='null'::jsonb;
     else raise exception 'Проверь грядку'; end if;
     s.plots:=jsonb_set(s.plots,array[p_index::text],p);
   elsif p_action='vote' and s.voting is not null and p_index between 0 and 7 and not p_index=any(s.completed) then
     insert into public.land_votes values(f,viewer,p_index)
     on conflict(family_id,member_id) do update set choice=excluded.choice;
   elsif p_action='party' and p_index between 0 and 6 and p_index<=s.festive then
     cue:=(array['facade','tree','garland','table','gifts','toast','salute'])[p_index+1];
     dest:=case when p_index=3 then 2 else 5 end;
     s.festive:=greatest(s.festive,p_index+1);
   elsif p_action='watch' and p_index between 0 and 13 then
     cue:=(array['bird','butterfly','squirrel','hedgehog','lights','umbrella','shelter','fire','snowman','shovel','splash','sunbathe','shade','tend'])[p_index+1];
     dest:=(array[14,6,14,6,6,5,13,1,5,5,5,5,6,6])[p_index+1];
   else raise exception 'Недоступное действие'; end if;
   if cue is not null then
     select max(started) into last_event from public.home_events where family_id=f;
     if last_event%60000<>0 and ms-last_event<2000 then raise exception 'Подожди пару секунд'; end if;
     if ms%60000=0 then ms:=ms+1; end if;
     insert into public.home_events(family_id,started,place,origin,kind,lead_slot,action,plan)
       values(f,ms,dest,1,'all',0,0,jsonb_build_object('nature',cue));
   end if;
   update public.family_land set revision=revision+1,plots=s.plots,festive_year=year_no,festive=s.festive
     where family_id=f returning * into s;
 end if;
 select array(select (select count(*)::int from public.land_votes v join public.members m on m.id=v.member_id
   where v.family_id=f and m.family_id=f and m.deleted_at is null and v.choice=k) from generate_series(0,7) k) into votes;
 return jsonb_build_object('revision',s.revision,'sky',sky,'festive',s.festive,'year',year_no,
   'plots',(select jsonb_agg(public.plot_state(v,ms) order by n) from jsonb_array_elements(s.plots) with ordinality t(v,n)),
   'completed',s.completed,'project',s.project,'points',s.points,'votes',votes,
   'mine',(select choice from public.land_votes where family_id=f and member_id=viewer),
   'deadline',s.voting+86400000);
end $$;
revoke all on function public.living_land(text,int,int,int) from public,anon,authenticated;
grant execute on function public.living_land(text,int,int,int) to authenticated;
