-- Предметы открываются навсегда по числу съеденных угощений.
create table if not exists public.fox_room (
  family_id uuid primary key references public.families(id) on delete cascade,
  revision int not null default 0,
  furniture jsonb not null default '{"1":[22,73]}'::jsonb
);
create table if not exists public.fox_memories (
  family_id uuid references public.families(id) on delete cascade,
  taken date,
  picture jsonb not null,
  primary key(family_id,taken)
);
alter table public.fox_room enable row level security;
alter table public.fox_memories enable row level security;
revoke all on public.fox_room,public.fox_memories from public,anon,authenticated;

create or replace function public.fox_house(
  p_action text default 'read', p_revision int default null, p_item int default null,
  p_x int default null, p_y int default null, p_fed int default null,
  p_treat text default null, p_before date default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  fam uuid := public.current_family_id();
  local_time timestamp;
  current_room public.fox_room%rowtype;
  pet jsonb;
  eaten int;
  goals int[] := array[0,1,3,6,10,15,25,40];
  phase text;
  snapshot jsonb;
begin
  select now() at time zone f.timezone into local_time
    from public.families f join public.members m on m.family_id=f.id
    where f.id=fam and m.id=public.current_member_id() and m.deleted_at is null;
  if local_time is null then raise exception 'forbidden'; end if;
  phase := case when extract(hour from local_time) between 6 and 10 then 'morning'
    when extract(hour from local_time) between 11 and 17 then 'day'
    when extract(hour from local_time) between 18 and 21 then 'evening' else 'night' end;
  if p_action='read' then
    select * into current_room from public.fox_room where family_id=fam;
    current_room.revision := coalesce(current_room.revision,0);
    current_room.furniture := coalesce(current_room.furniture,'{"1":[22,73]}'::jsonb);
  else
    insert into public.fox_room(family_id) values(fam) on conflict do nothing;
    select * into current_room from public.fox_room where family_id=fam for update;
    if p_revision is distinct from current_room.revision then raise exception 'Домик изменился. Повтори действие'; end if;
    if p_action='feed' then
      if p_fed is null or coalesce(p_treat,'') not in ('apple','berry','bun') then raise exception 'Выбери угощение'; end if;
      perform 1 from public.camp_pet where family_id=fam for update;
      if coalesce((public.camp_companion()->>'fed')::int,0)<>p_fed then raise exception 'Искру уже покормили'; end if;
      perform public.feed_companion(p_fed);
    end if;
  end if;
  pet := public.camp_companion();
  eaten := (pet->>'fed')::int;
  if p_action in ('move','store') then
    if goals[p_item] is null or goals[p_item]>eaten then raise exception 'Предмет пока закрыт'; end if;
    if p_action='move' then
      if coalesce(p_x,0) not between 10 and 90 or coalesce(p_y,0) not between 18 and 85
        then raise exception 'Выбери место в комнате'; end if;
      current_room.furniture := jsonb_set(current_room.furniture,array[p_item::text],jsonb_build_array(p_x,p_y));
    else
      current_room.furniture := current_room.furniture - p_item::text;
    end if;
  elsif p_action is null or p_action not in ('read','photo','feed') then raise exception 'Неизвестное действие'; end if;
  snapshot := jsonb_build_object('date',local_time::date,'phase',phase,'fed',eaten,'items',current_room.furniture);
  if p_action='photo' then
    insert into public.fox_memories values(fam,local_time::date,snapshot) on conflict do nothing;
    if not found then raise exception 'Сегодня уже есть снимок'; end if;
  end if;
  if p_action<>'read' then
    update public.fox_room set furniture=current_room.furniture,revision=revision+1 where family_id=fam
      returning revision into current_room.revision;
  end if;
  return snapshot || jsonb_build_object('food',(pet->>'food')::int,'goals',goals,'revision',current_room.revision,
    'taken',exists(select 1 from public.fox_memories where family_id=fam and taken=local_time::date),
    'photos',coalesce((select jsonb_agg(picture order by taken desc) from
      (select taken,picture from public.fox_memories where family_id=fam and (p_before is null or taken<p_before)
        order by taken desc limit 6) recent),'[]'::jsonb));
end;
$$;
revoke all on function public.fox_house(text,int,int,int,int,int,text,date) from public,anon;
grant execute on function public.fox_house(text,int,int,int,int,int,text,date) to authenticated;
