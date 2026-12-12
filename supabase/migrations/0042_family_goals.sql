-- Одна общая цель. Все движения монет остаются в неизменяемом журнале.
create table if not exists public.family_goals (
  id uuid primary key,
  family_id uuid not null references public.families(id),
  title text not null check(length(title) between 1 and 90),
  target integer not null check(target between 1 and 1000000),
  saved integer not null default 0 check(saved between 0 and target),
  revision integer not null default 0,
  state text not null default 'open' check(state in ('open','spent','cancelled')),
  closed_at timestamptz
);
create unique index if not exists family_one_goal on public.family_goals(family_id) where state='open';
create index if not exists family_goal_entries on public.ledger(ref_id,member_id) where ref_type='family_goal';
alter table public.family_goals enable row level security;
revoke all on public.family_goals from public,anon,authenticated;

create or replace function public.start_family_goal(p_id uuid,p_title text,p_target integer)
returns void language plpgsql security definer set search_path=public as $$
begin
  if public.is_admin() is not true or public.current_family_id() is null then raise exception 'forbidden'; end if;
  if coalesce(length(trim(p_title)),0) not between 1 and 90 or coalesce(p_target,0) not between 1 and 1000000
    then raise exception 'Проверь название и сумму'; end if;
  insert into public.family_goals(id,family_id,title,target)
    values(p_id,public.current_family_id(),trim(p_title),p_target);
exception when unique_violation then raise exception 'Цель уже создана. Обнови страницу';
end;
$$;

create or replace function public.change_family_goal(p_id uuid,p_revision integer,p_action text,p_amount integer)
returns void language plpgsql security definer set search_path=public as $$
declare
  me uuid := public.current_member_id();
  g public.family_goals%rowtype;
  entry record;
  delta integer;
begin
  select * into g from public.family_goals where id=p_id and family_id=public.current_family_id() for update;
  if not found or me is null then raise exception 'forbidden'; end if;
  if g.state<>'open' or g.revision is distinct from p_revision then
    raise exception 'Копилка изменилась. Проверь сумму ещё раз';
  end if;
  if p_action in ('give','take') then
    if coalesce(p_amount,0) not between 1 and 1000000 then raise exception 'Проверь сумму'; end if;
    if p_action='give' and p_amount>g.target-g.saved then raise exception 'Сумма больше остатка цели'; end if;
    if p_action='take' and p_amount > (select coalesce(-sum(coins),0) from public.ledger
      where ref_type='family_goal' and ref_id=g.id and member_id=me and family_id=g.family_id)
      then raise exception 'Можно вернуть только свой взнос'; end if;
    delta := case when p_action='give' then -p_amount else p_amount end;
    update public.members set coins=coins+delta where id=me and family_id=g.family_id and coins>=-delta and deleted_at is null;
    if not found then raise exception 'not_enough_coins'; end if;
    insert into public.ledger(family_id,member_id,coins,kind,ref_type,ref_id,note,created_by,idempotency_key)
    values(g.family_id,me,delta,'bank','family_goal',g.id,
      (case when delta<0 then 'Взнос · ' else 'Возврат · ' end)||g.title,me,'goal:'||g.id||':'||g.revision);
    update public.family_goals set saved=saved-delta,revision=revision+1 where id=g.id;
  elsif p_action in ('cancel','spend') and public.is_admin() is true then
    if p_action='spend' and g.saved<>g.target then raise exception 'Цель ещё не собрана'; end if;
    if p_action='cancel' then
      for entry in select member_id,-sum(coins)::integer as amount from public.ledger
        where ref_type='family_goal' and ref_id=g.id and family_id=g.family_id
        group by member_id having sum(coins)<0 order by member_id loop
        update public.members set coins=coins+entry.amount where id=entry.member_id and family_id=g.family_id;
        if not found then raise exception 'Не удалось вернуть взнос'; end if;
        insert into public.ledger(family_id,member_id,coins,kind,ref_type,ref_id,note,created_by,idempotency_key)
        values(g.family_id,entry.member_id,entry.amount,'bank','family_goal',g.id,'Отмена цели · '||g.title,me,
          'goal-refund:'||g.id||':'||entry.member_id);
      end loop;
    end if;
    update public.family_goals set state=case when p_action='cancel' then 'cancelled' else 'spent' end,
      closed_at=now(),revision=revision+1 where id=g.id;
  else raise exception 'forbidden'; end if;
end;
$$;

create or replace function public.family_savings()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('balance',m.coins,
    'goal',(select jsonb_build_object('id',g.id,'title',g.title,'target',g.target,'saved',g.saved,'revision',g.revision,
      'mine',(select coalesce(-sum(coins),0) from public.ledger
        where ref_type='family_goal' and ref_id=g.id and member_id=m.id and family_id=m.family_id))
      from public.family_goals g where g.family_id=m.family_id and g.state='open'),
    'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.closed_at desc) from
      (select title,saved,state,closed_at from public.family_goals
       where family_id=m.family_id and state<>'open' order by closed_at desc limit 20) h),'[]'::jsonb))
  from public.members m where m.id=public.current_member_id() and m.family_id=public.current_family_id();
$$;

create or replace function public.family_highlights()
returns jsonb language sql stable security definer set search_path=public as $$
  with family as (
    select id,timezone,date_trunc('week',now() at time zone timezone)::date as monday
    from public.families where id=public.current_family_id()
  ), weeks as (
    select f.id, monday-n*7 as start_day,(monday-n*7)::timestamp at time zone timezone as lo,
      (monday-n*7+7)::timestamp at time zone timezone as hi from family f cross join generate_series(0,1) n
  )
  select jsonb_agg(jsonb_build_object('start',w.start_day,
    'done',a.done,'mine',a.mine,'days',a.days,'coins',l.earned,'thanks',t.total)
    order by w.start_day desc)
  from weeks w
  cross join lateral (select count(*) done,count(*) filter(where case
      when a.personal_work_mode='together' then exists(select 1 from public.task_participants p
        where p.assignment_id=a.id and p.member_id=public.current_member_id() and p.finished_at is not null)
      else a.assignee_id=public.current_member_id() end) mine,
    count(distinct (decided_at at time zone f.timezone)::date) days
    from public.assignments a join family f on f.id=family_id where family_id=w.id and status='approved'
      and decided_at>=w.lo and decided_at<w.hi) a
  cross join lateral (select coalesce(sum(coins),0) earned from public.ledger where family_id=w.id
    and member_id=public.current_member_id() and kind='award' and coins>0 and created_at>=w.lo and created_at<w.hi) l
  cross join lateral (select count(*) total from public.feed where family_id=w.id and kind='task_thanks'
    and created_at>=w.lo and created_at<w.hi) t;
$$;
revoke execute on function public.start_family_goal(uuid,text,integer),public.change_family_goal(uuid,integer,text,integer),
  public.family_savings(),public.family_highlights() from public,anon;
grant execute on function public.start_family_goal(uuid,text,integer),public.change_family_goal(uuid,integer,text,integer),
  public.family_savings(),public.family_highlights() to authenticated;
