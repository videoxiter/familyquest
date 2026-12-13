alter table public.member_familiars add column if not exists room_token uuid not null default gen_random_uuid();
create table if not exists public.pet_bonds(
  family_id uuid references public.families(id) on delete cascade,
  a text not null, b text not null, hearts int not null check(hearts between 1 and 6),
  touched timestamptz not null default now(),
  primary key(family_id,a,b), check(a<b)
);
alter table public.pet_bonds enable row level security;
revoke all on public.pet_bonds from public,anon,authenticated;

-- Only the current species of an opted-in guest or the viewer's own pet.
create or replace function public.room_bonds(p_a text default null,p_b text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  fam uuid:=public.current_family_id();
  me uuid:=public.current_member_id();
  allowed text[];
begin
  if not exists(select from public.members where id=me and family_id=fam and deleted_at is null)
    then raise exception 'forbidden'; end if;
  select array['fox']||array(select p.room_token::text||':'||p.species from public.member_familiars p
    join public.members m on m.id=p.member_id left join public.room_visits v on v.member_id=m.id
    where m.family_id=fam and m.deleted_at is null and p.species<>'none' and (v.visible or m.id=me)) into allowed;
  if p_a is not null or p_b is not null then
    if p_a is null or p_b is null or p_a=p_b or not(p_a=any(allowed) and p_b=any(allowed))
      then raise exception 'Пара недоступна'; end if;
    insert into public.pet_bonds as old(family_id,a,b,hearts) values(fam,least(p_a,p_b),greatest(p_a,p_b),1)
      on conflict(family_id,a,b) do update set hearts=old.hearts+1,touched=now()
      where old.hearts<6 and old.touched<=now()-interval '5 seconds';
  end if;
  return coalesce((select jsonb_object_agg(a||'|'||b,hearts) from public.pet_bonds
    where family_id=fam and a=any(allowed) and b=any(allowed)),'{}');
end;
$$;
revoke all on function public.room_bonds(text,text) from public,anon;
grant execute on function public.room_bonds(text,text) to authenticated;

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
  select jsonb_agg(jsonb_build_object('token',p.room_token::text||':'||p.species,'kind',p.species,'look',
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
  return jsonb_build_object(
    'mine',(select room_token::text||':'||species from public.member_familiars where member_id=me and species<>'none'),
    'win',(select max(decided_at) from public.assignments where family_id=fam and status='approved'
       and decided_at>=(d::timestamp at time zone (select timezone from public.families where id=fam))),
    'bonds',public.room_bonds(),
    'visible',coalesce(pref.visible,false),'revision',coalesce(pref.revision,0),
    'guests',coalesce(guests,'[]'),'cards',public.winter_adventure()->'cards','toys',toys,'birthday',exists(
      select from public.members where family_id=fam and deleted_at is null
      and to_char(birth_date,'MM-DD')=to_char(d,'MM-DD')));
end;
$$;
revoke all on function public.living_room(boolean,int) from public,anon;
grant execute on function public.living_room(boolean,int) to authenticated;
