create table if not exists public.camp_decor_catalog (
  code text primary key,
  title text not null,
  price_coins integer not null check (price_coins>=0),
  xp_required integer not null check (xp_required>=0),
  sort_order smallint not null,
  check (price_coins=0 or xp_required=0)
);

insert into public.camp_decor_catalog(code,title,price_coins,xp_required,sort_order) values
  ('pennant','Флажок следопыта',0,0,1),
  ('lantern','Лагерный фонарь',12,0,2),
  ('chest','Дорожный сундук',24,0,3),
  ('tent','Зелёная палатка',40,0,4),
  ('fire','Костёр у тропы',0,100,5),
  ('beacon','Маяк экспедиции',0,260,6)
on conflict (code) do nothing;

create table if not exists public.camp_decor_owned (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  code text not null references public.camp_decor_catalog(code),
  unique (member_id,code)
);

create table if not exists public.camp_decor_placements (
  item_id uuid not null references public.camp_decor_owned(id) on delete cascade,
  family_id uuid not null references public.families(id) on delete cascade,
  theme text not null check (theme in ('winter','forest','space')),
  slot smallint not null check (slot between 1 and 15),
  primary key (item_id,theme),
  unique (family_id,theme,slot)
);

alter table public.camp_decor_catalog enable row level security;
alter table public.camp_decor_owned enable row level security;
alter table public.camp_decor_placements enable row level security;
revoke all on public.camp_decor_catalog,public.camp_decor_owned,public.camp_decor_placements
  from public,anon,authenticated;

create or replace function public.my_camp_decor(p_theme text)
returns jsonb language sql stable security definer set search_path=public
as $$
  select jsonb_build_object(
    'catalog',coalesce((
      select jsonb_agg(jsonb_build_object('code',c.code,'title',c.title,'price_coins',c.price_coins,
        'xp_required',c.xp_required,'item_id',o.id) order by c.sort_order)
      from public.camp_decor_catalog c
      left join public.camp_decor_owned o on o.code=c.code and o.member_id=me.id
    ),'[]'::jsonb),
    'placements',coalesce((
      select jsonb_agg(jsonb_build_object('item_id',o.id,'code',c.code,'title',c.title,'slot',p.slot,
        'owner_id',m.id,'owner_name',m.display_name,'avatar_url',m.avatar_url,'emoji',m.emoji,'color',m.color)
        order by p.slot)
      from public.camp_decor_placements p
      join public.camp_decor_owned o on o.id=p.item_id
      join public.camp_decor_catalog c on c.code=o.code
      join public.members m on m.id=o.member_id and m.family_id=me.family_id and m.deleted_at is null
      where p.family_id=me.family_id and p.theme=p_theme
    ),'[]'::jsonb)
  )
  from public.members me where me.id=public.current_member_id();
$$;

create or replace function public.claim_camp_decor(p_code text)
returns uuid language plpgsql security definer set search_path=public
as $$
declare
  m public.members;
  c public.camp_decor_catalog;
  v_item uuid;
begin
  select * into m from public.members where id=public.current_member_id() and deleted_at is null for update;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.camp_decor_catalog where code=p_code;
  if not found then raise exception 'camp_decor_not_found'; end if;
  select id into v_item from public.camp_decor_owned where member_id=m.id and code=c.code;
  if found then return v_item; end if;
  if m.xp_total<c.xp_required then raise exception 'camp_decor_not_enough_xp'; end if;
  if c.price_coins>0 and public.settle_member_economy_bonus(m.id)>0 then
    select coins into m.coins from public.members where id=m.id;
  end if;
  if m.coins<c.price_coins then raise exception 'not_enough_coins'; end if;

  insert into public.camp_decor_owned(member_id,code)
  values(m.id,c.code) returning id into v_item;
  if c.price_coins>0 then
    update public.members set coins=coins-c.price_coins where id=m.id;
    insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
    values(m.family_id,m.id,-c.price_coins,0,'reward','camp_decor',v_item,
      'Предмет для лагеря: ' || c.title,'camp-decor:' || v_item,m.id);
  end if;
  return v_item;
end;
$$;

create or replace function public.place_camp_decor(p_item uuid,p_theme text,p_slot integer)
returns void language plpgsql security definer set search_path=public
as $$
declare
  v_member uuid:=public.current_member_id();
  v_family uuid:=public.current_family_id();
begin
  if v_member is null or v_family is null then raise exception 'not_member'; end if;
  if p_theme is null or p_theme not in ('winter','forest','space')
    or (p_slot is not null and p_slot not between 1 and 15)
  then raise exception 'camp_decor_bad_spot'; end if;
  perform id from public.camp_decor_owned where id=p_item and member_id=v_member for update;
  if not found then raise exception 'camp_decor_not_owned'; end if;

  if p_slot is null then
    delete from public.camp_decor_placements where item_id=p_item and family_id=v_family and theme=p_theme;
    return;
  end if;

  -- Места удалённых или переведённых участников снова доступны семье.
  delete from public.camp_decor_placements p using public.camp_decor_owned o,public.members m
  where p.family_id=v_family and p.theme=p_theme and p.slot=p_slot
    and o.id=p.item_id and m.id=o.member_id and (m.deleted_at is not null or m.family_id<>v_family);
  begin
    insert into public.camp_decor_placements(item_id,family_id,theme,slot)
    values(p_item,v_family,p_theme,p_slot)
    on conflict(item_id,theme) do update set family_id=excluded.family_id,slot=excluded.slot
    where camp_decor_placements.family_id=excluded.family_id;
    if not found then raise exception 'camp_decor_not_owned'; end if;
  exception when unique_violation then
    raise exception 'camp_decor_spot_taken';
  end;
end;
$$;

revoke all on function public.my_camp_decor(text),public.claim_camp_decor(text),
  public.place_camp_decor(uuid,text,integer) from public,anon;
grant execute on function public.my_camp_decor(text),public.claim_camp_decor(text),
  public.place_camp_decor(uuid,text,integer) to authenticated;
