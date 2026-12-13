create table if not exists public.room_visits(
  member_id uuid primary key references public.members(id) on delete cascade,
  visible boolean not null default false,
  revision int not null default 0
);
alter table public.room_visits enable row level security;
revoke all on public.room_visits from public,anon,authenticated;

create or replace function public.living_room(p_visible boolean default null,p_revision int default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid:=public.current_member_id();
  fam uuid:=public.current_family_id();
  d date;
  y int;
  pref public.room_visits%rowtype;
  guests jsonb;
  toys jsonb;
begin
  select (now() at time zone f.timezone)::date into d
    from public.members m join public.families f on m.family_id=f.id
    where m.id=me and m.family_id=fam and m.deleted_at is null;
  if d is null then raise exception 'forbidden'; end if;
  if p_visible is not null then
    insert into public.room_visits(member_id) values(me) on conflict do nothing;
    update public.room_visits set visible=p_visible,revision=revision+1
      where member_id=me and revision=p_revision returning * into pref;
    if not found then raise exception 'Настройка изменилась. Обнови гостиную'; end if;
  else
    select * into pref from public.room_visits where member_id=me;
  end if;
  select jsonb_agg(jsonb_build_object('kind',p.species,'look',
      (jsonb_build_object('scarf',case when a.n>=5 then 'mint' else 'none' end,
        'badge',case when a.n>=15 then 'star' else 'none' end,
        'coat',case when a.n>=30 then 'cape' else 'none' end,
        'hat',case when a.n>=30 then 'crown' else 'none' end)
       || coalesce(w.outfits->p.species->(w.worn->>p.species),'{}')) - 'sky' - 'spark')
      order by m.id) into guests
    from public.members m join public.room_visits v on v.member_id=m.id and v.visible
    join public.member_familiars p on p.member_id=m.id and p.species<>'none'
    left join public.member_wardrobes w on w.member_id=m.id
    cross join lateral (select count(*) n from public.assignments
      where family_id=fam and assignee_id=m.id and status='approved') a
    where m.family_id=fam and m.deleted_at is null and m.id<>me;
  y:=extract(year from d)::int-case when extract(month from d)=1 then 1 else 0 end;
  if extract(month from d)=12 or to_char(d,'MM-DD') between '01-01' and '01-07' then
    select jsonb_agg(jsonb_build_array(t.item,coalesce(l.slots[t.item],t.item)) order by t.item)
      into toys from public.winter_marks t left join public.winter_layout l
        on l.family_id=t.family_id and l.season=t.season
      where t.family_id=fam and t.season=y and t.item<=31;
    toys:=coalesce(toys,'[]');
  end if;
  return jsonb_build_object('visible',coalesce(pref.visible,false),'revision',coalesce(pref.revision,0),
    'guests',coalesce(guests,'[]'),'cards',public.winter_adventure()->'cards','toys',toys,'birthday',exists(
      select from public.members where family_id=fam and deleted_at is null
      and to_char(birth_date,'MM-DD')=to_char(d,'MM-DD')));
end;
$$;
revoke all on function public.living_room(boolean,int) from public,anon;
grant execute on function public.living_room(boolean,int) to authenticated;
