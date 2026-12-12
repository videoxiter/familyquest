-- Места хранятся для всех 31 дат, в том числе для ещё закрытых окошек.
create table if not exists public.winter_layout (
  family_id uuid references public.families(id) on delete cascade,
  season int,
  slots int[] not null check (cardinality(slots)=31),
  revision int not null default 0,
  primary key(family_id,season)
);
create table if not exists public.winter_wishes (
  family_id uuid references public.families(id) on delete cascade,
  season int,
  author uuid references public.members(id) on delete cascade,
  paper text not null check (paper in ('snow','berry','pine')),
  wish text not null check (length(wish) between 1 and 600),
  reply text check (length(reply) between 1 and 600),
  primary key(family_id,season,author)
);
alter table public.winter_layout enable row level security;
alter table public.winter_wishes enable row level security;
revoke all on public.winter_layout,public.winter_wishes from public,anon,authenticated;

create or replace function public.winter_festival(
  p_action text default 'read', p_year int default null,
  p_day int default null, p_slot int default null, p_revision int default null,
  p_author uuid default null, p_text text default null, p_paper text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := public.current_member_id();
  fam uuid := public.current_family_id();
  admin_user boolean;
  tz text;
  d date;
  y int;
  december boolean;
  holiday boolean;
  initial int[] := array(select 1+(i*13)%31 from generate_series(0,30) i);
  places int[];
  rev int;
  other int;
  msg text := btrim(p_text);
begin
  select f.timezone,m.role='admin' into tz,admin_user
    from public.members m join public.families f on f.id=m.family_id
    where m.id=me and m.family_id=fam and m.deleted_at is null;
  if tz is null then raise exception 'forbidden'; end if;
  d := (now() at time zone tz)::date;
  december := extract(month from d)=12;
  y := extract(year from d)::int - case when december then 0 else 1 end;
  holiday := d between make_date(y+1,1,1) and make_date(y+1,1,7);
  if p_action is distinct from 'read' and p_year is distinct from y then
    raise exception 'Обнови страницу праздника';
  end if;
  if p_action='move' then
    if not december or coalesce(p_slot,0) not between 1 and 31
      or coalesce(p_day,0) not between 1 and 31 or not exists(
        select 1 from public.winter_marks where family_id=fam and season=y and item=p_day)
      then raise exception 'Выбери открытую игрушку в декабре'; end if;
    insert into public.winter_layout(family_id,season,slots) values(fam,y,initial) on conflict do nothing;
    select slots,revision into places,rev from public.winter_layout
      where family_id=fam and season=y for update;
    if rev is distinct from p_revision then raise exception 'Ёлка изменилась. Выбери место ещё раз'; end if;
    other := array_position(places,p_slot);
    places[other] := places[p_day];
    places[p_day] := p_slot;
    update public.winter_layout set slots=places,revision=rev+1 where family_id=fam and season=y;
  elsif p_action='wish' then
    if admin_user or not december or coalesce(length(msg),0) not between 1 and 600
      or coalesce(p_paper,'') not in ('snow','berry','pine') then raise exception 'Проверь письмо и дату'; end if;
    insert into public.winter_wishes(family_id,season,author,paper,wish)
      values(fam,y,me,p_paper,msg) on conflict do nothing;
    if not found then raise exception 'Письмо уже отправлено'; end if;
  elsif p_action='reply' then
    if not admin_user or not (december or holiday) or coalesce(length(msg),0) not between 1 and 600
      then raise exception 'Ответ недоступен'; end if;
    update public.winter_wishes set reply=msg
      where family_id=fam and season=y and author=p_author and reply is null;
    if not found then raise exception 'Письмо недоступно или уже есть ответ'; end if;
  elsif p_action is distinct from 'read' then raise exception 'Неизвестное действие'; end if;

  select slots,revision into places,rev from public.winter_layout where family_id=fam and season=y;
  return jsonb_build_object(
    'year',y,'december',december,'holiday',holiday,'admin',admin_user,
    'remaining',greatest(0,extract(epoch from ((make_date(y+1,1,1)::timestamp at time zone tz)-now()))*1000),
    'slots',coalesce(places,initial),'revision',coalesce(rev,0),
    'owners',coalesce((select jsonb_object_agg(w.item,coalesce(m.display_name,'Участник семьи'))
      from public.winter_marks w left join public.members m on m.id=w.participant
      and m.family_id=fam and m.deleted_at is null
      where w.family_id=fam and w.season=y and w.item<=31),'{}'),
    'medals',coalesce((select jsonb_agg(distinct season+1 order by season+1 desc)
      from public.winter_marks where family_id=fam and season<extract(year from d)),'[]'),
    'letters',coalesce((select jsonb_agg(jsonb_build_object('id',w.author,'name',m.display_name,
      'paper',w.paper,'wish',w.wish,'reply',w.reply,'year',w.season) order by w.season desc,m.display_name)
      from public.winter_wishes w join public.members m on m.id=w.author and m.family_id=fam
      where w.family_id=fam and m.deleted_at is null and (admin_user or w.author=me)),'[]')
  );
end;
$$;
revoke all on function public.winter_festival(text,int,int,int,int,uuid,text,text) from public,anon;
grant execute on function public.winter_festival(text,int,int,int,int,uuid,text,text) to authenticated;
