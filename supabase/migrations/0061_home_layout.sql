-- Каждое помещение меняется независимо от урожая, кухни и соседних комнат.
create table if not exists public.home_layouts (
  family_id uuid references public.families(id) on delete cascade,
  zone smallint not null,
  revision integer not null,
  cells jsonb not null,
  primary key (family_id, zone)
);
alter table public.home_layouts enable row level security;
revoke all on public.home_layouts from public, anon, authenticated;

create or replace function public.home_layout(p_zone integer default null, p_revision integer default null, p_cells jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  fam uuid := public.current_family_id();
  cols integer := case when p_zone=5 then 6 else 4 end;
  cell jsonb;
  kind integer;
  previous jsonb;
  idx integer:=-1;
  moved integer[] := '{}';
begin
  if not exists(select from public.members where id=public.current_member_id()
      and family_id=fam and deleted_at is null) then raise exception 'forbidden'; end if;
  if p_zone is not null or p_cells is not null or p_revision is not null then
    if p_zone is null or p_zone not in (1,2,3,4,5,8,9,10,11,12) or p_revision is null
       or p_cells is null or jsonb_typeof(p_cells)<>'array' then raise exception 'Неверная планировка'; end if;
    if jsonb_array_length(p_cells)%cols<>0 or jsonb_array_length(p_cells)>cols*(case when p_zone=5 then 5 else 4 end)
       then raise exception 'Неверная площадь'; end if;
    for cell in select value from jsonb_array_elements(p_cells) loop
      idx:=idx+1;
      if cell='-1'::jsonb then continue; end if;
      if idx>=cols and p_cells->(idx-cols)='-1'::jsonb then raise exception 'Неверная форма'; end if;
      if jsonb_typeof(cell)<>'number' or cell::text !~ '^[0-9]{1,3}$' then raise exception 'Неверный предмет'; end if;
      if cell='0'::jsonb then continue; end if;
      kind := cell::integer%20;
      if cell::integer>=320 or kind not between 1 and 15 or
         (kind between 7 and 12 and p_zone<>5) or (kind>=13 and (p_zone<>1 or kind=any(moved)))
         then raise exception 'Неверный предмет'; end if;
      if kind>=13 then moved:=array_append(moved,kind); end if;
    end loop;
    if idx>=0 and not exists(select from jsonb_array_elements(p_cells) with ordinality t(v,i)
       where i>idx+1-cols and v<>'-1'::jsonb) then raise exception 'Неверная форма'; end if;
    insert into public.home_layouts values(fam,p_zone,0,'[]') on conflict do nothing;
    select cells into previous from public.home_layouts
      where family_id=fam and zone=p_zone and revision=p_revision for update;
    if not found then raise exception 'Планировка уже изменилась'; end if;
    if previous<>p_cells then
      update public.home_layouts set cells=p_cells,revision=revision+1 where family_id=fam and zone=p_zone;
      perform public.life_emit(fam,public.current_member_id(),'home_layout:'||p_zone,
        case when p_zone=5 then 'Изменилось обустройство двора' else 'Изменилась планировка комнаты' end,
        './#/den?view=house&zone='||p_zone,'other','{}'::uuid[]);
    end if;
  end if;
  return (select coalesce(jsonb_object_agg(zone,jsonb_build_object('revision',revision,'cells',cells)),'{}')
    from public.home_layouts where family_id=fam);
end $$;
revoke all on function public.home_layout(integer,integer,jsonb) from public,anon;
grant execute on function public.home_layout(integer,integer,jsonb) to authenticated;
