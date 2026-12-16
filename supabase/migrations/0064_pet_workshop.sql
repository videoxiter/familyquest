-- Четыре проекта по 64 единицы. В общий план попадают только суммарные числа.
create table if not exists public.pet_workshops(
 family_id uuid primary key references public.families on delete cascade,
 shifts int not null default 0,
 bonus int not null default 0,
 pending_ms bigint
);
create table if not exists public.pet_materials(
 assignment_id uuid primary key,
 family_id uuid not null references public.families on delete cascade
);
alter table public.pet_workshops enable row level security;
alter table public.pet_materials enable row level security;
revoke all on public.pet_workshops,public.pet_materials from public,anon,authenticated;

-- Материалы за первое одобрение. Возврат и повторная проверка не создают новую порцию.
create or replace function public.pet_material_award() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and old.status='approved' then return null; end if;
 if exists(select from public.pet_workshops where family_id=new.family_id and shifts+bonus>=256) then return null; end if;
 insert into public.pet_materials values(new.id,new.family_id) on conflict do nothing;
 if found then
   insert into public.pet_workshops(family_id,bonus) values(new.family_id,4)
   on conflict(family_id) do update set bonus=least(256-pet_workshops.shifts,pet_workshops.bonus+4);
 end if;
 return null;
end $$;
revoke all on function public.pet_material_award() from public,anon,authenticated;
drop trigger if exists pet_material_credit on public.assignments;
create trigger pet_material_credit after insert or update of status on public.assignments
 for each row when (new.status='approved') execute function public.pet_material_award();

-- До расчёта маршрутов выбираем место. После вставки учитываем только состоявшуюся смену.
create or replace function public.pet_workshop_event() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 w public.pet_workshops;
 local_time timestamp;
 total int;
 project int;
 scheduled boolean:=false;
begin
 if tg_when='BEFORE' then
   insert into public.pet_workshops(family_id) values(new.family_id) on conflict do nothing;
   select * into w from public.pet_workshops where family_id=new.family_id for update;
   total:=w.shifts+w.bonus;
   if total<256 and new.started%60000=0 then
     select to_timestamp(new.started/1000.0) at time zone timezone into local_time
     from public.families where id=new.family_id;
     if extract(hour from local_time) between 6 and 21 and extract(minute from local_time) in (0,30) then
       new.kind:='all'; new.action:=0; new.place:=13+(total/64)%2;
       new.plan:='{"shift":true}';
     end if;
   end if;
   return new;
 end if;
 scheduled:=coalesce((new.plan->>'shift')::boolean,false);
 update public.pet_workshops set
   shifts=least(256-bonus,shifts+case when new.started-pending_ms between 40000 and 150000 then 1 else 0 end),
   pending_ms=case when scheduled then new.started end
 where family_id=new.family_id returning * into w;
 total:=w.shifts+w.bonus;
 if total<256 and new.kind='all' and new.action=0 and new.place=13+(total/64)%2 then
   project:=total/64;
 end if;
 update public.home_events set plan=plan||jsonb_build_object('workshop',
   jsonb_build_object('shifts',w.shifts,'bonus',w.bonus,'working',project,'scheduled',scheduled))
 where family_id=new.family_id and started=new.started;
 return null;
end $$;
revoke all on function public.pet_workshop_event() from public,anon,authenticated;
drop trigger if exists workshop_route on public.home_events;
drop trigger if exists workshop_progress on public.home_events;
create trigger workshop_route before insert on public.home_events for each row execute function public.pet_workshop_event();
-- PostgreSQL запускает однотипные триггеры по имени, workshop_progress следует за pet_life_event.
create trigger workshop_progress after insert on public.home_events for each row execute function public.pet_workshop_event();
