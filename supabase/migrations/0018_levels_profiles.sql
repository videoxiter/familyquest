alter table public.levels add column if not exists reward_label text;

update public.levels set reward_label = case idx
  when 5 then 'Знак и медная рамка'
  when 10 then 'Знак и нефритовая рамка'
  else 'Знак уровня' end;

insert into public.levels(idx,name,xp_threshold,reward_label) values
(13,'Искатель троп',6200,'Знак уровня'),
(14,'Картограф',7500,'Знак уровня'),
(15,'Проводник',9000,'Знак и сапфировая рамка'),
(16,'Хранитель лагеря',10700,'Знак уровня'),
(17,'Следопыт',12600,'Знак уровня'),
(18,'Мастер маршрутов',14700,'Знак уровня'),
(19,'Северный проводник',17000,'Знак уровня'),
(20,'Смотритель маяка',19500,'Знак и серебряная рамка'),
(21,'Звездочёт',22200,'Знак уровня'),
(22,'Капитан экспедиции',25100,'Знак уровня'),
(23,'Хранитель горизонта',28200,'Знак уровня'),
(24,'Покоритель вершин',31600,'Знак уровня'),
(25,'Легенда экспедиции',35200,'Знак и золотая рамка')
on conflict (idx) do update set name=excluded.name,xp_threshold=excluded.xp_threshold,reward_label=excluded.reward_label;

create table if not exists public.profile_likes (
  author_id uuid not null references public.members(id) on delete cascade,
  target_id uuid not null references public.members(id) on delete cascade,
  primary key (author_id,target_id),
  check (author_id <> target_id)
);
create table if not exists public.profile_wishes (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.members(id) on delete cascade,
  target_id uuid not null references public.members(id) on delete cascade,
  message text not null check (char_length(message) between 1 and 300),
  created_at timestamptz not null default now(),
  check (author_id <> target_id)
);
alter table public.profile_likes enable row level security;
alter table public.profile_wishes enable row level security;
revoke all on public.profile_likes,public.profile_wishes from public,anon,authenticated;
create index if not exists profile_likes_target on public.profile_likes(target_id);
create index if not exists profile_wishes_target on public.profile_wishes(target_id,created_at desc);

create or replace function public.family_profiles()
returns jsonb language sql stable security definer set search_path=public
as $$
  select coalesce(jsonb_agg(to_jsonb(p) order by p.display_name,p.login),'[]'::jsonb)
  from (
    select m.id,m.login,m.display_name,m.emoji,m.color,m.avatar_url,m.xp_total,
      (select idx from public.levels where xp_threshold <= m.xp_total order by xp_threshold desc limit 1) as level
    from public.members m where m.family_id=public.current_family_id() and m.deleted_at is null
  ) p;
$$;

create or replace function public.family_profile(p_login text)
returns jsonb language sql stable security definer set search_path=public
as $$
  select profile || jsonb_build_object(
    'likes',(select count(*) from public.profile_likes where target_id=m.id),
    'liked',exists(select from public.profile_likes where target_id=m.id and author_id=public.current_member_id()),
    'wishes',coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at desc) from (
      select w.id,w.message,w.created_at,a.display_name as author from public.profile_wishes w
      join public.members a on a.id=w.author_id and a.family_id=m.family_id and a.deleted_at is null
      where w.target_id=m.id order by w.created_at desc limit 50
    ) w),'[]'::jsonb),
    'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.finished_at desc) from (
      select a.id,a.title,coalesce(p.finished_at,a.decided_at,a.submitted_at,a.created_at) as finished_at,
        coalesce(l.coins,0) as coins,coalesce(l.xp,0) as xp
      from public.assignments a
      left join public.task_participants p on p.assignment_id=a.id and p.member_id=m.id
      left join lateral (
        select sum(coins) as coins,sum(xp) as xp from public.ledger
        where member_id=m.id and ref_id=a.id and ref_type in ('assignment','team_task') and kind='award'
      ) l on true
      where a.family_id=m.family_id and a.status='approved'
        and case when a.personal_work_mode='together' then p.finished_at is not null else a.assignee_id=m.id end
      order by finished_at desc limit 60
    ) h),'[]'::jsonb)
  )
  from jsonb_array_elements(public.family_profiles()) profile
  join public.members m on m.id=(profile->>'id')::uuid
  where m.login=p_login;
$$;

create or replace function public.profile_recipient(p_login text)
returns uuid language plpgsql stable security definer set search_path=public
as $$
declare v_recipient uuid;
begin
  select id into v_recipient from public.members where login=p_login and deleted_at is null
    and family_id=public.current_family_id() and id<>public.current_member_id();
  if v_recipient is null then raise exception 'invalid_recipient'; end if;
  return v_recipient;
end;
$$;

create or replace function public.set_profile_like(p_login text,p_on boolean)
returns void language plpgsql security definer set search_path=public
as $$
declare v_recipient uuid:=public.profile_recipient(p_login);
begin
  if p_on then
    insert into public.profile_likes values(public.current_member_id(),v_recipient) on conflict do nothing;
  else
    delete from public.profile_likes where author_id=public.current_member_id() and target_id=v_recipient;
  end if;
end;
$$;

create or replace function public.send_profile_wish(p_login text,p_message text)
returns void language plpgsql security definer set search_path=public
as $$
begin
  if coalesce(char_length(btrim(p_message)),0) not between 1 and 300 then raise exception 'invalid_wish'; end if;
  insert into public.profile_wishes(author_id,target_id,message)
  values(public.current_member_id(),public.profile_recipient(p_login),btrim(p_message));
end;
$$;

create or replace function public.gift_profile_coins(p_login text,p_coins integer,p_request uuid)
returns void language plpgsql security definer set search_path=public
as $$
declare
  v_me uuid:=public.current_member_id();
  v_family uuid:=public.current_family_id();
  v_target uuid:=public.profile_recipient(p_login);
  v_key text:='profile-gift:' || v_me::text || ':' || p_request::text;
  entry public.ledger;
begin
  if p_coins is null or p_coins <= 0 or p_request is null then raise exception 'invalid_coin_amount'; end if;
  perform id from public.members where id in (v_me,v_target) and deleted_at is null order by id for update;
  if (select count(*) from public.members where id in (v_me,v_target) and deleted_at is null) <> 2
  then raise exception 'invalid_recipient'; end if;
  select * into entry from public.ledger where idempotency_key=v_key || ':out';
  if found then
    if entry.coins <> -p_coins or entry.ref_id <> v_target then raise exception 'gift_request_conflict'; end if;
    return;
  end if;
  if (select coins from public.members where id=v_me) < p_coins then raise exception 'not_enough_coins'; end if;
  insert into public.ledger(family_id,member_id,coins,kind,ref_type,ref_id,note,idempotency_key,created_by)
  values
    (v_family,v_me,-p_coins,'adjust','profile_gift',v_target,'Подарок: монеты для ' || (select display_name from public.members where id=v_target),v_key || ':out',v_me),
    (v_family,v_target,p_coins,'adjust','profile_gift',v_me,'Подарок: монеты от ' || (select display_name from public.members where id=v_me),v_key || ':in',v_me);
  update public.members set coins=coins+case when id=v_me then -p_coins else p_coins end where id in (v_me,v_target);
end;
$$;

revoke all on function public.profile_recipient(text) from public,anon,authenticated;
revoke all on function public.family_profiles(),public.family_profile(text),public.set_profile_like(text,boolean),
public.send_profile_wish(text,text),public.gift_profile_coins(text,integer,uuid) from public,anon;
grant execute on function public.family_profiles(),public.family_profile(text),public.set_profile_like(text,boolean),
public.send_profile_wish(text,text),public.gift_profile_coins(text,integer,uuid) to authenticated;

create or replace function public.family_feed(p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_result jsonb;
begin
  if v_family is null then return '[]'::jsonb; end if;

  select coalesce(
           jsonb_agg(to_jsonb(x) order by x.created_at desc),
           '[]'::jsonb)
    into v_result
  from (
    select fe.id, fe.kind, fe.payload, fe.created_at,
           actor.display_name as actor_name,
           case when actor.deleted_at is null then actor.login end as actor_login,
           actor.emoji as actor_emoji,
           actor.color as actor_color,
           actor.avatar_url as actor_avatar_url,
           subject.display_name as subject_name,
           coalesce((
             select jsonb_agg(jsonb_build_object('emoji', r.emoji, 'member', r.member_id))
             from public.reactions r where r.feed_id = fe.id
           ), '[]'::jsonb) as reactions
    from public.feed fe
    left join public.members actor on actor.id = fe.actor_id
    left join public.members subject on subject.id = fe.subject_id
    where fe.family_id = v_family
    order by fe.created_at desc
    limit greatest(1, least(coalesce(p_limit, 30), 100))
  ) x;

  return v_result;
end;
$$;
