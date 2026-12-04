create table if not exists public.family_route_votes (
  family_id uuid not null references public.families(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  theme text not null check (theme in ('winter', 'forest', 'space')),
  primary key (family_id, week_start, member_id)
);
alter table public.family_route_votes enable row level security;
revoke all on public.family_route_votes from public, anon, authenticated;

-- A fixed rotation keeps the ballot and historical tie breaks reproducible.
create or replace function public.family_route_options(p_week date)
returns text[] language sql immutable set search_path = public
as $$
  select case ((p_week - date '2026-11-30') / 7 % 3 + 3) % 3
    when 0 then array['winter','forest']
    when 1 then array['forest','space']
    else array['space','winter']
  end;
$$;

create or replace function public.family_route_theme(p_family uuid, p_week date)
returns text language sql stable set search_path = public
as $$
  select option.theme
  from unnest(public.family_route_options(p_week)) with ordinality as option(theme, display_order)
  left join public.family_route_votes v
    on v.family_id = p_family and v.week_start = p_week and v.theme = option.theme
  group by option.theme, option.display_order
  order by count(v.member_id) desc, option.display_order
  limit 1;
$$;

create or replace function public.my_route_ballot()
returns jsonb language sql stable security definer set search_path = public
as $$
  with me as (
    select m.id, m.family_id,
      date_trunc('week', now() at time zone f.timezone)::date as week_start
    from public.members m join public.families f on f.id = m.family_id
    where m.id = public.current_member_id()
  )
  select jsonb_build_object(
    'current_theme', public.family_route_theme(me.family_id, me.week_start),
    'week_start', me.week_start + 7,
    'my_vote', (select v.theme from public.family_route_votes v
      where v.family_id = me.family_id and v.week_start = me.week_start + 7 and v.member_id = me.id),
    'options', (
      select jsonb_agg(jsonb_build_object('theme', result.theme, 'votes', result.votes) order by result.display_order)
      from (
        select option.theme, option.display_order, count(v.member_id) as votes
        from unnest(public.family_route_options(me.week_start + 7)) with ordinality as option(theme, display_order)
        left join public.family_route_votes v on v.family_id = me.family_id
          and v.week_start = me.week_start + 7 and v.theme = option.theme
        group by option.theme, option.display_order
      ) result
    )
  )
  from me;
$$;

create or replace function public.vote_family_route(p_week date, p_theme text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_member uuid := public.current_member_id();
  v_family uuid;
  v_next date;
begin
  select m.family_id, date_trunc('week', clock_timestamp() at time zone f.timezone)::date + 7
    into v_family, v_next
  from public.members m join public.families f on f.id = m.family_id
  where m.id = v_member;
  if not found then raise exception 'Сначала войди в игру'; end if;
  if p_week is distinct from v_next then raise exception 'Голосование за эту неделю закрыто'; end if;
  if p_theme is null or not (p_theme = any(public.family_route_options(v_next))) then
    raise exception 'Этой темы нет в голосовании';
  end if;

  insert into public.family_route_votes(family_id, member_id, week_start, theme)
  values (v_family, v_member, v_next, p_theme)
  on conflict (family_id, week_start, member_id)
  do update set theme = excluded.theme;

  return public.my_route_ballot();
end;
$$;

-- The album is derived from approved tasks, including approvals made after Sunday.
create or replace function public.my_route_album()
returns jsonb language sql stable security definer set search_path = public
as $$
  with family as (
    select f.id, f.timezone, e.starts_on,
      date_trunc('week', now() at time zone f.timezone)::date as current_week
    from public.families f join public.family_economy e on e.family_id = f.id
    where f.id = public.current_family_id()
  ),
  scheduled as (
    select a.id, a.assignee_id, a.personal_work_mode, a.due_date,
      date_trunc('week', a.due_date::timestamp)::date as week_start,
      a.status = 'approved' and coalesce(a.submitted_at, a.decided_at) <= d.deadline as done,
      a.status = 'submitted' and a.submitted_at <= d.deadline as waiting
    from family f join public.assignments a on a.family_id = f.id
    cross join lateral (select public.economy_task_due(a.due_date, a.due_at, f.timezone) as deadline) d
    where a.economy_daily and a.status <> 'cancelled'
      and a.due_date >= f.starts_on and a.due_date < f.current_week
  ),
  daily as (
    select week_start, due_date, count(*) as planned, count(*) filter (where done) as done,
      count(*) filter (where waiting) as waiting
    from scheduled
    group by week_start, due_date
  ),
  postcards as (
    select week_start, sum(planned)::int as planned, sum(done)::int as done
    from daily
    where week_start >= (select starts_on from family)
    group by week_start
    having sum(done) * 100 >= sum(planned) * 80
      and count(*) filter (where done * 2 >= planned) >= 5
      and sum(waiting) = 0
  ),
  completed as (
    select s.* from scheduled s join postcards p using (week_start) where s.done
  ),
  credit as (
    select c.id, c.week_start, c.due_date, c.assignee_id as member_id
    from completed c where c.personal_work_mode is distinct from 'together'
    union
    select c.id, c.week_start, c.due_date, t.member_id
    from completed c join public.task_participants t on t.assignment_id = c.id
    where c.personal_work_mode = 'together' and t.finished_at is not null
    union
    select c.id, c.week_start, c.due_date, h.helper_id
    from completed c join public.economy_help h on h.assignment_id = c.id
    where h.status = 'accepted'
  ),
  contributions as (
    select week_start, member_id, count(*)::int as tasks, count(distinct due_date)::int as days
    from credit group by week_start, member_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'week_start', p.week_start, 'week_end', p.week_start + 6,
    'theme', public.family_route_theme(f.id, p.week_start), 'done', p.done, 'planned', p.planned,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', m.display_name, 'tasks', coalesce(c.tasks, 0), 'days', coalesce(c.days, 0)
      ) order by m.display_name, m.id)
      from public.members m
      left join contributions c on c.week_start = p.week_start and c.member_id = m.id
      where m.family_id = f.id
        and ((m.deleted_at is null and (m.created_at at time zone f.timezone)::date <= p.week_start + 6)
          or c.member_id is not null)
    ), '[]'::jsonb)
  ) order by p.week_start desc), '[]'::jsonb)
  from postcards p cross join family f;
$$;

revoke all on function public.family_route_options(date), public.family_route_theme(uuid,date)
  from public, anon, authenticated;
revoke all on function public.my_route_ballot(), public.vote_family_route(date,text), public.my_route_album()
  from public, anon;
grant execute on function public.my_route_ballot(), public.vote_family_route(date,text), public.my_route_album()
  to authenticated;
