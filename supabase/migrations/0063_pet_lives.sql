-- Состояние доступно только через общий дом. Порядок как в commonGuests.
alter table public.home_events add column if not exists plan jsonb;
create table if not exists public.pet_lives(
 family_id uuid references public.families(id) on delete cascade,
 pet text not null,
 since_ms bigint not null default 0,
 zone int not null default 1,
 needs int[] not null default '{80,74,78,82,70,72,76,80,68}',
 visits int[] not null default array_fill(0,array[14]),
 encounters jsonb not null default '{}',
 memories jsonb not null default '[]',
 companion text,
 reason text not null default 'habit',
 scene int,
 primary key(family_id,pet)
);
alter table public.pet_lives enable row level security;
revoke all on public.pet_lives from public,anon,authenticated;

create or replace function public.pet_roster(fam uuid) returns text[]
language sql stable security definer set search_path='' as $$
 select array['fox']||array(
   select (p.room_token::text||':'||p.species) collate "C" as tag
   from public.members m join public.member_familiars p on p.member_id=m.id
   join public.room_visits v on v.member_id=m.id
   where m.family_id=fam and m.deleted_at is null and v.visible and p.species<>'none'
   order by tag limit 3)
$$;
revoke all on function public.pet_roster(uuid) from public,anon,authenticated;

create or replace function public.live_pets() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 fam uuid:=new.family_id;
 tags text[]:=public.pet_roster(fam);
 n int:=cardinality(tags);
 turn_no int:=floor(new.started/60000)::int;
 autonomous boolean:=new.started%60000=0;
 local_hour int;
 lead_i int:=new.lead_slot%n+1;
 other_i int:=lead_i%n+1;
 dest int:=new.place;
 mode text:=new.kind;
 job int:=new.action;
 m public.pet_lives;
 meters int[];
 preference int;
 species text;
 completed boolean;
 social boolean;
 why text;
 places int[]:='{}';
 origins int[]:='{}';
 partner text;
 lowest int:=101;
 need int;
 focus_need int:=0;
 best int:=-1;
 score int;
begin
 select extract(hour from to_timestamp(new.started/1000.0) at time zone timezone) into local_hour
 from public.families where id=fam;
 -- Сначала учитываем только закончившееся занятие, один раз. После отсутствия нет штрафов.
 for i in 1..n loop
   insert into public.pet_lives(family_id,pet,needs)
    values(fam,tags[i],array[84-i*5,78-i*4,85-i*3,80,72+i,64+i,80,83,67+i])
    on conflict do nothing;
   select * into m from public.pet_lives where family_id=fam and pet=tags[i] for update;
   if m.since_ms>=new.started then return null; end if;
   completed:=m.since_ms>0 and new.started-m.since_ms between 40000 and 150000;
   social:=m.companion is not null and m.companion=any(tags);
   if completed then
     for k in 1..9 loop
       if m.reason='night' and k not in (1,8) then continue; end if;
       m.needs[k]:=greatest(20,least(100,m.needs[k]+case k
         when 1 then case when m.zone=3 or m.scene=2 then 26 when m.zone=1 then 9 else -3 end
         when 2 then case when m.zone in (2,12,13) or m.scene=8 then 28 else -3 end
         when 3 then case when m.zone in (9,10) or m.scene=10 then 27 else -2 end
         when 4 then case when social or m.zone in (1,4,5,14) then 12 else -1 end
         when 5 then case when social then 24 when n=1 then 0 else -2 end
         when 6 then case when m.zone in (4,5,6,14) then 23 else -2 end
         when 7 then case when m.zone in (8,11,12,14) then 20 else -2 end
         when 8 then case when m.zone in (1,3,13) then 19 else -2 end
         when 9 then case when m.reason='habit' or m.zone in (2,6,9,11) then 18 else -2 end end));
     end loop;
     m.visits[m.zone]:=least(1000000,m.visits[m.zone]+1);
     if social then
       m.encounters:=jsonb_set(m.encounters,array[m.companion],to_jsonb(1+coalesce((m.encounters->>m.companion)::int,0)));
     end if;
     if m.memories->0->>'zone' is distinct from m.zone::text or social or m.scene is not null then
       m.memories:=jsonb_build_array(jsonb_build_object('at',m.since_ms,'zone',m.zone,'scene',m.scene,'company',social))||(m.memories-5);
     end if;
     update public.pet_lives set needs=m.needs,visits=m.visits,memories=m.memories,encounters=m.encounters
       where family_id=fam and pet=tags[i];
   end if;
   origins:=array_append(origins,m.zone);
   need:=array_position(m.needs,(select min(x) from unnest(m.needs) x));
   if m.needs[need]<lowest then lowest:=m.needs[need];focus_need:=need;
     if autonomous and mode='routine' then lead_i:=i; end if;
   end if;
 end loop;
 if autonomous and local_hour between 6 and 21 then
   if mode='routine' and lowest<=44 and n>1 and focus_need in (1,2,4,5) then
     mode:='meet';
     job:=case focus_need when 1 then 2 when 2 then 9 else 12 end;
     dest:=case when job=9 then 2 else 1 end;
   elsif mode='meet' and (turn_no/3)%2=0 then
     job:=9+((turn_no/6)%4);
     dest:=(array[2,2,11,1])[job-8];
   end if;
 end if;
 -- Встречи чередуются с выбором привычного напарника.
 other_i:=lead_i%n+1;
 if n>2 and autonomous and mode in ('meet','pair') then
   select * into m from public.pet_lives where family_id=fam and pet=tags[lead_i];
   for j in 1..n loop
     if j=lead_i then continue; end if;
     score:=coalesce((m.encounters->>tags[j])::int,0);
     if turn_no%2=1 then score:=1000000-score; end if;
     if score>best then best:=score; other_i:=j; end if;
   end loop;
 end if;
 for i in 1..n loop
   select * into m from public.pet_lives where family_id=fam and pet=tags[i];
   species:=case when i=1 then 'fox' else split_part(tags[i],':',2) end;
   preference:=case species when 'fox' then 2 when 'owl' then 11 when 'rabbit' then 4
       when 'penguin' then 9 when 'cat' then 1 else 14 end;
   meters:=m.needs;
   need:=array_position(meters,(select min(x) from unnest(meters) x));
   partner:=null;
   why:='choice';
   if mode in ('meet','pair') and n>1 and i in (lead_i,other_i) then
     partner:=tags[case when i=lead_i then other_i else lead_i end];
   end if;
   if mode='meet' and (job=5 or partner is not null) then
     m.zone:=dest; why:=case when job in (2,8,9,12) then 'care' else 'friends' end;
   elsif mode='all' or (mode='call' and i=lead_i) then
     m.zone:=dest;
   elsif mode='call' then
     m.zone:=origins[i];
   elsif mode in ('walk','pair') and (i=lead_i or partner is not null) then
     m.zone:=dest; why:='explore';
   elsif local_hour<6 or local_hour>=22 then
     m.zone:=3; why:='night';
   elsif meters[need]<54 then
     m.zone:=(array[3,2,10,1,13,4,11,1,preference])[need];
     why:=(array['rest','meal','wash','mood','company','play','learn','cozy','habit'])[need];
   elsif local_hour in (7,12,19) and turn_no%5=0 then
     m.zone:=2; why:='meal';
   elsif (turn_no+i)%4=0 then
     m.zone:=preference; why:='habit';
   elsif (turn_no+i)%5=0 and (select max(x) from unnest(m.visits) x)>2 then
     select ord::int into m.zone from unnest(m.visits) with ordinality t(x,ord)
       where ord<>3 order by x desc,ord limit 1;
     why:='favorite';
   else
     m.zone:=(array[1,2,4,5,6,8,9,10,11,12,13,14])[1+(turn_no+i*5)%12];
     why:='explore';
   end if;
   if mode='meet' and job<>5 and partner is null and m.zone=dest then
     m.zone:=case when dest=1 then 11 else 1 end;why:='cozy';
   end if;
   places:=array_append(places,m.zone);
   update public.pet_lives set since_ms=new.started,zone=m.zone,companion=partner,reason=why,
     scene=case when mode='meet' and (partner is not null or job=5) then job end
   where family_id=fam and pet=tags[i];
 end loop;
 update public.home_events set place=places[lead_i],origin=origins[lead_i],kind=mode,lead_slot=lead_i-1,
   action=case when mode='meet' and job>8 then (array[6,6,3,4])[job-8] else job end,
   plan=jsonb_build_object('zones',places,'origins',origins,'other',other_i-1,'job',job)
   where family_id=fam and started=new.started;
 return null;
end $$;
revoke all on function public.live_pets() from public,anon,authenticated;
drop trigger if exists pet_life_event on public.home_events;
create trigger pet_life_event after insert on public.home_events for each row execute function public.live_pets();

create or replace function public.shared_home(p_since bigint default null,p_kind text default null,
 p_place int default null,p_actor int default 0,p_action int default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 fam uuid:=public.current_family_id();
 prev public.home_events;
 tags text[];
 minds jsonb;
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
   tags:=public.pet_roster(fam);
   if p_actor is null or p_actor not between 0 and cardinality(tags)-1 or p_place is null or p_place not between 1 and 14
     or (cardinality(tags)<2 and (p_kind='pair' or (p_kind='meet' and p_action<>5)))
     or p_kind not in ('call','all','walk','pair','meet') or p_action is null or p_action not between 0 and 17
     or (p_kind='meet' and (p_action>12 or p_place<>(array[4,12,1,11,1,2,2,9,14,2,2,11,1])[p_action+1]))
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
  select started as at, place,origin,kind,lead_slot as actor,action,plan from public.home_events
  where family_id=fam order by started desc limit 24
 ) e;
 tags:=public.pet_roster(fam);
 select jsonb_agg(jsonb_build_object('needs',m.needs,'visits',m.visits,'reason',m.reason,
   'zone',m.zone,'memories',m.memories,'together',array(select coalesce((m.encounters->>tag)::int,0)
     from unnest(tags) tag)) order by slot) into minds
 from unnest(tags) with ordinality t(tag,slot) left join public.pet_lives m
 on m.pet=t.tag and m.family_id=fam;
 return jsonb_build_object('minds',minds,'now',floor(extract(epoch from clock_timestamp())*1000),'events',events,
   'layouts',(select jsonb_object_agg(zone,revision) from public.home_layouts where family_id=fam));
end $$;
revoke all on function public.home_tick(uuid),public.home_heartbeat(),public.shared_home(bigint,text,int,int,int) from public,anon,authenticated;
grant execute on function public.shared_home(bigint,text,int,int,int) to authenticated;
