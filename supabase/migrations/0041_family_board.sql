create table if not exists public.family_board_items (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  author uuid not null references public.members(id),
  kind text not null check (kind in ('shopping','note','poll')),
  title text not null check (length(title) between 1 and 300),
  choices text[] not null default '{}',
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  done boolean not null default false,
  pinned boolean not null default false,
  archived boolean not null default false
);
create index if not exists family_board_current on public.family_board_items(family_id,created_at desc) where not archived;
create table if not exists public.family_board_votes (
  item_id uuid references public.family_board_items(id) on delete cascade,
  member_id uuid references public.members(id) on delete cascade,
  choice integer not null,
  primary key(item_id,member_id)
);
alter table public.family_board_items enable row level security;
alter table public.family_board_votes enable row level security;
revoke all on public.family_board_items,public.family_board_votes from public,anon,authenticated;

create or replace function public.family_board()
returns jsonb language sql stable security definer set search_path=public as $$
  select coalesce(jsonb_agg(to_jsonb(items) order by pinned desc,done,created_at desc),'[]'::jsonb)
  from (
    select b.id,b.kind,b.title,b.created_at,b.expires_at,b.pinned,b.done,m.display_name as author,
      (b.author=public.current_member_id() or public.is_admin()) as editable,
      coalesce(b.expires_at<=now(),false) as expired,
      (select choice from public.family_board_votes where item_id=b.id and member_id=public.current_member_id()) as mine,
      coalesce((select jsonb_agg(jsonb_build_object('label',label,'votes',
        (select count(*) from public.family_board_votes where item_id=b.id and choice=ord))
        order by ord) from unnest(b.choices) with ordinality as options(label,ord)),'[]'::jsonb) as options
    from public.family_board_items b join public.members m on m.id=b.author
    where b.family_id=public.current_family_id() and not b.archived
      and (b.kind<>'note' or b.expires_at is null or b.expires_at>now())
  ) items;
$$;

create or replace function public.add_board_item(p_id uuid,p_kind text,p_title text,p_options text[],p_hours integer)
returns void language plpgsql security definer set search_path=public as $$
declare
  me uuid := public.current_member_id();
  options text[];
begin
  if me is null then raise exception 'forbidden'; end if;
  select coalesce(array_agg(btrim(label) order by ord),'{}') into options
    from unnest(p_options) with ordinality as o(label,ord) where btrim(label)<>'';
  if p_kind not in ('shopping','note','poll') or coalesce(length(btrim(p_title)),0) not between 1 and 300
    or (p_hours is not null and p_hours not in (1,24,72,168))
    or (p_kind='poll' and (cardinality(options) not between 2 and 6
      or (select count(distinct lower(v)) from unnest(options) v)<>cardinality(options)
      or exists(select from unnest(options) v where length(v)>80))) then
    raise exception 'Проверь текст и варианты ответа';
  end if;
  insert into public.family_board_items(id,family_id,author,kind,title,choices,expires_at)
  values(p_id,public.current_family_id(),me,p_kind,btrim(p_title),
    case when p_kind='poll' then options else '{}' end,
    case when p_kind<>'shopping' then now()+make_interval(hours=>p_hours) end)
  on conflict do nothing;
  if not found and not exists(select from public.family_board_items
    where id=p_id and author=me and family_id=public.current_family_id() and title=btrim(p_title) and kind=p_kind)
    then raise exception 'forbidden'; end if;
end;
$$;

create or replace function public.change_board_item(p_id uuid,p_action text,p_choice integer default null)
returns void language plpgsql security definer set search_path=public as $$
declare
  me uuid := public.current_member_id();
  item public.family_board_items%rowtype;
begin
  select * into item from public.family_board_items
    where id=p_id and family_id=public.current_family_id() and not archived for update;
  if not found or me is null then raise exception 'Запись недоступна'; end if;
  if item.kind='shopping' and p_action in ('buy','restore') then
    update public.family_board_items set done=(p_action='buy') where id=p_id;
  elsif item.kind='poll' and p_action='vote' and p_choice between 1 and cardinality(item.choices)
    and (item.expires_at is null or item.expires_at>clock_timestamp()) then
    insert into public.family_board_votes(item_id,member_id,choice) values(p_id,me,p_choice)
      on conflict(item_id,member_id) do update set choice=excluded.choice;
  elsif item.author=me or public.is_admin() then
    if p_action='archive' then
      update public.family_board_items set archived=true where id=p_id;
    elsif item.kind='note' and p_action in ('pin','unpin') then
      update public.family_board_items set pinned=(p_action='pin') where id=p_id;
    elsif item.kind='poll' and p_action='close' then
      update public.family_board_items set expires_at=least(expires_at,now()) where id=p_id;
    else raise exception 'Действие недоступно'; end if;
  else raise exception 'forbidden'; end if;
end;
$$;
revoke execute on function public.family_board(),public.add_board_item(uuid,text,text,text[],integer),public.change_board_item(uuid,text,integer) from public,anon;
grant execute on function public.family_board(),public.add_board_item(uuid,text,text,text[],integer),public.change_board_item(uuid,text,integer) to authenticated;
