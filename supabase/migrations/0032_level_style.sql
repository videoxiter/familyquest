create table if not exists public.level_style_catalog (
  code text primary key,
  kind text not null check (kind in ('camp','flag','frame')),
  level_idx integer not null references public.levels(idx),
  title text not null,
  unique (code,kind)
);

insert into public.level_style_catalog(code,kind,level_idx,title) values
  ('flag_first','flag',2,'Первая тропа'),
  ('camp_lantern','camp',3,'Тёплые фонари'),
  ('frame_copper','frame',5,'Медная рамка'),
  ('flag_pine','flag',7,'Сосновый дозор'),
  ('frame_jade','frame',10,'Нефритовая рамка'),
  ('camp_aurora','camp',12,'Северное сияние'),
  ('flag_compass','flag',14,'Компас картографа'),
  ('frame_sapphire','frame',15,'Сапфировая рамка'),
  ('frame_silver','frame',20,'Серебряная рамка'),
  ('camp_stars','camp',21,'Звёздный дозор'),
  ('flag_captain','flag',22,'Флаг капитана'),
  ('frame_gold','frame',25,'Золотая рамка')
on conflict (code) do nothing;

create table if not exists public.member_level_style (
  member_id uuid not null references public.members(id) on delete cascade,
  kind text not null,
  code text not null,
  primary key (member_id,kind),
  foreign key (code,kind) references public.level_style_catalog(code,kind)
);

alter table public.level_style_catalog enable row level security;
alter table public.member_level_style enable row level security;
revoke all on table public.level_style_catalog, public.member_level_style from public, anon, authenticated;

create or replace function public.effective_level_style(p_member uuid)
returns jsonb language sql stable set search_path = public
as $$
  select coalesce(jsonb_object_agg(s.kind,s.code), '{}'::jsonb)
  from public.member_level_style s
  join public.level_style_catalog c on c.code=s.code and c.kind=s.kind
  join public.levels l on l.idx=c.level_idx
  join public.members m on m.id=s.member_id
  where s.member_id=p_member and m.deleted_at is null and m.xp_total>=l.xp_threshold;
$$;

create or replace function public.my_level_style()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'selected', public.effective_level_style(m.id),
    'catalog', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'code',c.code,'kind',c.kind,'title',c.title,'level',c.level_idx,
        'xp_required',l.xp_threshold
      ) order by c.level_idx,c.code),'[]'::jsonb)
      from public.level_style_catalog c join public.levels l on l.idx=c.level_idx
    )
  )
  from public.members m where m.id=public.current_member_id();
$$;

create or replace function public.family_level_styles()
returns jsonb language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_object_agg(m.id, public.effective_level_style(m.id) - 'camp'), '{}'::jsonb)
  from public.members m where m.family_id=public.current_family_id() and m.deleted_at is null;
$$;

create or replace function public.set_my_level_style(p_kind text, p_code text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare m public.members;
begin
  select * into m from public.members where id=public.current_member_id() for update;
  if not found or m.deleted_at is not null then raise exception 'Сначала войди в игру'; end if;
  if p_kind is null or p_kind not in ('camp','frame','flag') then
    raise exception 'Выбери категорию оформления';
  end if;
  if p_code is null then
    delete from public.member_level_style where member_id=m.id and kind=p_kind;
  else
    if not exists (
      select 1 from public.level_style_catalog c join public.levels l on l.idx=c.level_idx
      where c.code=p_code and c.kind=p_kind and l.xp_threshold<=m.xp_total
    ) then raise exception 'Это оформление ещё не открыто или находится в другой категории'; end if;
    insert into public.member_level_style(member_id,kind,code) values(m.id,p_kind,p_code)
    on conflict(member_id,kind) do update set code=excluded.code;
  end if;
  return public.effective_level_style(m.id);
end;
$$;

revoke all on function public.effective_level_style(uuid) from public, anon, authenticated;
revoke all on function public.my_level_style(), public.family_level_styles(),
  public.set_my_level_style(text,text) from public, anon;
grant execute on function public.my_level_style(), public.family_level_styles(),
  public.set_my_level_style(text,text) to authenticated;
