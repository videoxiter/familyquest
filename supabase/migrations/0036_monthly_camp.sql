create table if not exists public.family_camp_votes (
  family_id uuid not null references public.families(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  month_start date not null check (extract(day from month_start) = 1),
  theme text not null check (theme in ('winter','forest','space')),
  primary key (family_id,month_start,member_id)
);
alter table public.family_camp_votes enable row level security;
revoke all on public.family_camp_votes from public,anon,authenticated;

create or replace function public.camp_ballot_month(p_today date)
returns date language sql immutable set search_path=public
as $$
  select (date_trunc('month',p_today::timestamp) + interval '1 month')::date;
$$;

create or replace function public.camp_month_options(p_month date)
returns text[] language sql immutable set search_path=public
as $$
  select case extract(month from p_month)::int % 3
    when 1 then array['winter','forest','space']
    when 2 then array['forest','space','winter']
    else array['space','winter','forest']
  end;
$$;

create or replace function public.family_camp_theme(p_family uuid,p_month date)
returns text language sql stable set search_path=public
as $$
  select case when p_month=date '2026-12-01'
    then public.family_route_theme(p_family,date '2026-12-07')
    else (
      select option.theme
      from unnest(public.camp_month_options(p_month)) with ordinality as option(theme,position)
      left join public.family_camp_votes v on v.family_id=p_family and v.month_start=p_month and v.theme=option.theme
      group by option.theme,option.position
      order by count(v.member_id) desc,option.position limit 1
    )
  end;
$$;

create or replace function public.my_camp_ballot()
returns jsonb language sql stable security definer set search_path=public
as $$
  with me as (
    select m.id,m.family_id,date_trunc('month',now() at time zone f.timezone)::date as current_month,
      public.camp_ballot_month((now() at time zone f.timezone)::date) as next_month
    from public.members m join public.families f on f.id=m.family_id
    where m.id=public.current_member_id()
  )
  select jsonb_build_object(
    'current_theme',public.family_camp_theme(me.family_id,me.current_month),
    'month_start',me.next_month,
    'my_vote',(select v.theme from public.family_camp_votes v where v.family_id=me.family_id
      and v.month_start=me.next_month and v.member_id=me.id),
    'options',(
      select jsonb_agg(jsonb_build_object('theme',o.theme,'votes',o.votes) order by o.position)
      from (
        select option.theme,option.position,count(v.member_id) as votes
        from unnest(public.camp_month_options(me.next_month)) with ordinality as option(theme,position)
        left join public.family_camp_votes v on v.family_id=me.family_id and v.month_start=me.next_month and v.theme=option.theme
        group by option.theme,option.position
      ) o
    )
  ) from me;
$$;

create or replace function public.vote_family_camp(p_month date,p_theme text)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  v_member uuid:=public.current_member_id();
  v_family uuid;
  v_next date;
begin
  select m.family_id,public.camp_ballot_month((clock_timestamp() at time zone f.timezone)::date)
    into v_family,v_next
  from public.members m join public.families f on f.id=m.family_id where m.id=v_member;
  if not found then raise exception 'not_member'; end if;
  if p_month is distinct from v_next then raise exception 'Голосование за этот месяц закрыто'; end if;
  if p_theme is null or not (p_theme=any(public.camp_month_options(v_next))) then
    raise exception 'Этой темы нет в голосовании';
  end if;

  insert into public.family_camp_votes(family_id,member_id,month_start,theme)
  values(v_family,v_member,v_next,p_theme)
  on conflict(family_id,month_start,member_id) do update set theme=excluded.theme;
  return public.my_camp_ballot();
end;
$$;

-- Учитываем закрытые вовремя ежедневные дела и помощников один раз.
create or replace function public.camp_month_tasks(p_family uuid,p_month date)
returns table(id uuid,due_date date,assignee_id uuid,team boolean,done boolean,waiting boolean)
language sql stable set search_path=public
as $$
  select a.id,a.due_date,a.assignee_id,a.personal_work_mode is not distinct from 'together',
    coalesce(a.status='approved' and coalesce(a.submitted_at,a.decided_at)<=d.deadline,false),
    coalesce(a.status='submitted' and a.submitted_at<=d.deadline,false)
  from public.assignments a join public.families f on f.id=a.family_id
  cross join lateral (select public.economy_task_due(a.due_date,a.due_at,f.timezone) as deadline) d
  where a.family_id=p_family and a.economy_daily and a.status<>'cancelled'
    and a.due_date>=p_month and a.due_date<(p_month+interval '1 month')::date;
$$;

create or replace function public.camp_month_credit(p_family uuid,p_month date)
returns table(member_id uuid,tasks integer,days integer)
language sql stable set search_path=public
as $$
  with completed as (
    select * from public.camp_month_tasks(p_family,p_month) where done
  ),
  participants as (
    select c.id,c.due_date,c.assignee_id as member_id from completed c where not c.team and c.assignee_id is not null
    union
    select c.id,c.due_date,t.member_id from completed c
    join public.task_participants t on t.assignment_id=c.id and t.finished_at is not null where c.team
    union
    select c.id,c.due_date,h.helper_id from completed c
    join public.economy_help h on h.assignment_id=c.id and h.status='accepted' and h.helper_id is not null
  )
  select p.member_id,count(*)::integer,count(distinct p.due_date)::integer
  from participants p group by p.member_id;
$$;

create or replace function public.camp_postcard_target()
returns integer language sql immutable set search_path=public
as $$ select 45; $$;

create or replace function public.my_monthly_camp()
returns jsonb language sql stable security definer set search_path=public
as $$
  with me as (
    select m.id,m.family_id,date_trunc('month',now() at time zone f.timezone)::date as month_start
    from public.members m join public.families f on f.id=m.family_id where m.id=public.current_member_id()
  )
  select jsonb_build_object('goal_id',g.reward_id,'month',jsonb_build_object(
    'start',m.month_start,'end',(m.month_start+interval '1 month')::date-1,
    'done',s.done,'waiting',s.waiting,'target',public.camp_postcard_target(),
    'personal_days',coalesce(c.days,0),'personal_target',8
  ))
  from me m left join public.member_reward_goals g on g.member_id=m.id
  left join lateral (select count(*) filter(where t.done) as done,count(*) filter(where t.waiting) as waiting
    from public.camp_month_tasks(m.family_id,m.month_start) t) s on true
  left join lateral (select days from public.camp_month_credit(m.family_id,m.month_start) where member_id=m.id) c on true;
$$;

create or replace function public.my_camp_album()
returns jsonb language sql stable security definer set search_path=public
as $$
  with family as (
    select f.id,f.timezone,date_trunc('month',now() at time zone f.timezone)::date as month_start
    from public.families f where f.id=public.current_family_id()
  ),
  completed as (
    select f.id,f.timezone,months.month_start::date as first_day,
      (months.month_start+interval '1 month')::date-1 as last_day,
      s.done,s.planned
    from family f cross join lateral generate_series(timestamp '2026-12-01',
      f.month_start-interval '1 month',interval '1 month') months(month_start)
    cross join lateral (
      select count(*) filter(where t.done) as done,count(*) as planned
      from public.camp_month_tasks(f.id,months.month_start::date) t
    ) s where s.done>=public.camp_postcard_target()
  ),
  cards as (
    select p.first_day,jsonb_build_object('period','month','start',p.first_day,'end',p.last_day,
      'theme',public.family_camp_theme(p.id,p.first_day),'done',p.done,'planned',p.planned,
      'members',coalesce((
        select jsonb_agg(jsonb_build_object('name',m.display_name,'tasks',coalesce(c.tasks,0),
          'days',coalesce(c.days,0)) order by m.display_name,m.id)
        from public.members m
        left join public.camp_month_credit(p.id,p.first_day) c on c.member_id=m.id
        where m.family_id=p.id and ((m.deleted_at is null and (m.created_at at time zone p.timezone)::date<=p.last_day)
          or c.member_id is not null)
      ),'[]'::jsonb)) as card
    from completed p
    union all
    select (w->>'week_start')::date,
      w-'week_start'-'week_end'||jsonb_build_object('period','week','start',w->>'week_start','end',w->>'week_end')
    from jsonb_array_elements(public.my_route_album()) w where (w->>'week_end')::date<date '2026-12-11'
  )
  select coalesce(jsonb_agg(card order by first_day desc),'[]'::jsonb) from cards;
$$;

revoke all on function public.camp_ballot_month(date),public.camp_month_options(date),
  public.family_camp_theme(uuid,date),public.camp_month_tasks(uuid,date),
  public.camp_month_credit(uuid,date),public.camp_postcard_target() from public,anon,authenticated;
revoke all on function public.my_camp_ballot(),public.vote_family_camp(date,text),
  public.my_monthly_camp(),public.my_camp_album() from public,anon;
grant execute on function public.my_camp_ballot(),public.vote_family_camp(date,text),
  public.my_monthly_camp(),public.my_camp_album() to authenticated;
