-- Окошко общее, участие в задании отмечает каждый за себя.
create table if not exists public.winter_marks (
  family_id uuid not null references public.families(id) on delete cascade,
  season int not null,
  item int not null check (item between 1 and 36),
  participant uuid not null,
  primary key (family_id,season,item,participant)
);
create unique index if not exists winter_door on public.winter_marks(family_id,season,item) where item<=31;
alter table public.winter_marks enable row level security;
revoke all on public.winter_marks from public,anon,authenticated;

create or replace function public.winter_adventure(p_season int default null,p_item int default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := public.current_member_id();
  fam uuid := public.current_family_id();
  d date;
  y int;
  available int;
begin
  select (now() at time zone f.timezone)::date into d
    from public.families f join public.members m on m.family_id=f.id
    where f.id=fam and m.id=me and m.deleted_at is null;
  if d is null then raise exception 'forbidden'; end if;
  y := extract(year from d);
  available := case when extract(month from d)=12 then extract(day from d) else 0 end;
  if p_item is not null then
    if p_season is distinct from y or available=0 or
       not (p_item between 1 and available or p_item between 32 and 36)
      then raise exception 'Проверь дату праздника и обнови страницу'; end if;
    insert into public.winter_marks values(fam,y,p_item,me) on conflict do nothing;
  end if;
  return (
    with marks as (
      select season,item,count(*) as n,bool_or(participant=me) as mine
      from public.winter_marks where family_id=fam group by season,item
    ), totals as (
      select season,count(*) filter(where item<=31) as doors,
        count(*) filter(where item>31 and n>=2) as tasks
      from marks group by season
    )
    select jsonb_build_object('season',y,'day',available,
      'opened',coalesce((select jsonb_agg(item order by item) from marks where season=y and item<=31),'[]'),
      'team',coalesce((select jsonb_object_agg(item,jsonb_build_object('count',n,'mine',mine))
        from marks where season=y and item>31),'{}'),
      'cards',coalesce((select jsonb_agg(season+1 order by season desc) from totals where doors>=12 and tasks>=3),'[]'))
  );
end;
$$;
revoke all on function public.winter_adventure(int,int) from public,anon;
grant execute on function public.winter_adventure(int,int) to authenticated;
