create table if not exists public.member_familiars(
  member_id uuid primary key references public.members(id) on delete cascade,
  species text not null,
  names jsonb not null default '{}',
  revision int not null default 0
);
create table if not exists public.santa_pairs(
  family_id uuid references public.families(id) on delete cascade,
  season int, giver uuid, recipient uuid,
  wrap text, note text check(length(note) between 1 and 400),
  primary key(family_id,season,giver),
  unique(family_id,season,recipient), check(giver<>recipient)
);
create table if not exists public.family_anniversaries(
  family_id uuid references public.families(id) on delete cascade,
  id uuid default gen_random_uuid(), title text not null check(length(title) between 1 and 60),
  day date not null, primary key(family_id,id), unique(family_id,day,title)
);
alter table public.member_familiars enable row level security;
alter table public.santa_pairs enable row level security;
alter table public.family_anniversaries enable row level security;
revoke all on public.member_familiars,public.santa_pairs,public.family_anniversaries from public,anon,authenticated;

create or replace function public.my_familiar(p_species text default null,p_name text default null,p_revision int default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := public.current_member_id();
  pet public.member_familiars%rowtype;
begin
  if me is null then raise exception 'forbidden'; end if;
  if p_species is not null then
    if p_species not in ('rabbit','owl','squirrel','cat','penguin','none') or
       length(coalesce(btrim(p_name),''))>20 or p_revision is null then raise exception 'Проверь выбор спутника'; end if;
    insert into public.member_familiars(member_id,species) values(me,'none') on conflict do nothing;
    update public.member_familiars set species=p_species,
      names=case when p_species='none' then names else jsonb_set(names,array[p_species],to_jsonb(coalesce(btrim(p_name),''))) end,
      revision=revision+1 where member_id=me and revision=p_revision;
    if not found then raise exception 'Выбор уже изменился. Обнови страницу'; end if;
  end if;
  select * into pet from public.member_familiars where member_id=me;
  return jsonb_build_object('species',coalesce(pet.species,'none'),'names',coalesce(pet.names,'{}'),
    'revision',coalesce(pet.revision,0),'done',(select count(*) from public.assignments
      where family_id=public.current_family_id() and assignee_id=me and status='approved'));
end;
$$;

create or replace function public.holiday_book(
  p_action text default 'read',p_year int default null,p_text text default null,
  p_wrap text default null,p_day date default null,p_id uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := public.current_member_id();
  fam uuid := public.current_family_id();
  admin_user boolean;
  tz text;
  d date;
  y int;
  in_december boolean;
  players uuid[];
  drawn boolean;
  summary jsonb;
  msg text:=btrim(p_text);
begin
  select f.timezone,m.role='admin' into tz,admin_user
    from public.members m join public.families f on f.id=m.family_id
    where m.id=me and m.family_id=fam and m.deleted_at is null;
  if tz is null then raise exception 'forbidden'; end if;
  d:=(now() at time zone tz)::date;
  in_december:=extract(month from d)=12;
  y:=extract(year from d)::int-case when extract(month from d)=1 then 1 else 0 end;
  if p_action in ('join','leave','draw','send') then
    if not in_december or p_year is distinct from y then raise exception 'Жеребьёвка доступна в декабре'; end if;
    perform pg_advisory_xact_lock(hashtextextended('santa-'||fam::text,0));
    if p_action<>'send' and exists(select 1 from public.santa_pairs where family_id=fam and season=y and recipient is not null)
      then raise exception 'Жеребьёвка уже состоялась'; end if;
    if p_action='join' then
      insert into public.santa_pairs(family_id,season,giver) values(fam,y,me) on conflict do nothing;
    elsif p_action='leave' then
      delete from public.santa_pairs where family_id=fam and season=y and giver=me;
    elsif p_action='draw' then
      if not admin_user then raise exception 'Только администратор'; end if;
      select array_agg(giver order by random()) into players from public.santa_pairs s
        join public.members m on m.id=s.giver and m.family_id=s.family_id
        where s.family_id=fam and s.season=y and m.deleted_at is null and m.user_id is not null;
      if coalesce(cardinality(players),0)<2 then raise exception 'Нужны хотя бы два участника'; end if;
      for i in 1..cardinality(players) loop
        update public.santa_pairs set recipient=players[1+(i%cardinality(players))]
          where family_id=fam and season=y and giver=players[i];
      end loop;
    else
      if coalesce(p_wrap,'') not in ('mint','ruby','gold') or coalesce(length(msg),0) not between 1 and 400
        then raise exception 'Проверь упаковку и текст'; end if;
      update public.santa_pairs set note=msg,wrap=p_wrap where family_id=fam and season=y and giver=me
        and recipient is not null and note is null;
      if not found then raise exception 'Нет пары или подарок уже готов'; end if;
    end if;
  elsif p_action in ('add','remove') then
    if not admin_user then raise exception 'Только администратор'; end if;
    if p_action='add' then
      if coalesce(length(msg),0) not between 1 and 60 or p_day is null or not isfinite(p_day)
        then raise exception 'Заполни дату и название'; end if;
      insert into public.family_anniversaries(family_id,title,day)
        values(fam,msg,make_date(2000,extract(month from p_day)::int,extract(day from p_day)::int)) on conflict do nothing;
    else
      delete from public.family_anniversaries where family_id=fam and id=p_id;
    end if;
  elsif p_action is distinct from 'read' then raise exception 'Неизвестное действие'; end if;

  select exists(select 1 from public.santa_pairs where family_id=fam and season=y and recipient is not null) into drawn;
  select jsonb_build_object('total',count(*),'mine',count(*) filter(where assignee_id=me),
    'days',count(distinct (decided_at at time zone tz)::date),
    'thanks',(select count(*) from public.feed where family_id=fam and kind='task_thanks'
      and created_at>=make_date(y,1,1)::timestamp at time zone tz and created_at<make_date(y+1,1,1)::timestamp at time zone tz),
    'photos',(select count(*) from public.fox_memories where family_id=fam and taken between make_date(y,1,1) and make_date(y,12,31)))
    into summary from public.assignments where family_id=fam and status='approved'
      and decided_at>=make_date(y,1,1)::timestamp at time zone tz and decided_at<make_date(y+1,1,1)::timestamp at time zone tz;
  return jsonb_build_object('today',d,'year',y,'admin',admin_user,'drawn',drawn,'summary',summary,
    'count',(select count(*) from public.santa_pairs s join public.members m on m.id=s.giver and m.family_id=s.family_id
      where s.family_id=fam and season=y and m.deleted_at is null and m.user_id is not null),
    'joined',exists(select 1 from public.santa_pairs where family_id=fam and season=y and giver=me),
    'target',(select m.display_name from public.santa_pairs s join public.members m on m.id=s.recipient and m.family_id=fam
      where s.family_id=fam and s.season=y and s.giver=me and m.deleted_at is null),
    'sent',exists(select 1 from public.santa_pairs where family_id=fam and season=y and giver=me and note is not null),
    'gifts',coalesce((select jsonb_agg(jsonb_build_object('year',season+1,'wrap',wrap,'text',note) order by season desc)
      from public.santa_pairs where family_id=fam and recipient=me and note is not null and season<extract(year from d)),'[]'),
    'dates',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'day',to_char(day,'MM-DD')))
      from public.family_anniversaries where family_id=fam),'[]'),
    'birthdays',coalesce((select jsonb_agg(jsonb_build_object('name',display_name,'day',to_char(birth_date,'MM-DD')))
      from public.members where family_id=fam and deleted_at is null and birth_date is not null),'[]'));
end;
$$;
revoke all on function public.my_familiar(text,text,int),public.holiday_book(text,int,text,text,date,uuid) from public,anon;
grant execute on function public.my_familiar(text,text,int),public.holiday_book(text,int,text,text,date,uuid) to authenticated;
