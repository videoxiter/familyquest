create or replace function public.reward_period_progress(p_member uuid, p_period text, p_current boolean)
returns jsonb
language plpgsql stable set search_path = public
as $$
declare
  m record;
  v_today date;
  v_from date;
  v_to date;
  v_ratio int;
  v_min int;
  v_slot boolean;
  v_stats record;
  v_consumed boolean;
begin
  select member.family_id, f.timezone, e.starts_on into m
  from public.members member join public.families f on f.id = member.family_id
  left join public.family_economy e on e.family_id = member.family_id
  where member.id = p_member and member.deleted_at is null;
  if not found or m.starts_on is null then return null; end if;

  v_today := (now() at time zone m.timezone)::date;
  case p_period
    when 'week' then
      v_to := date_trunc('week', v_today::timestamp)::date;
      v_from := v_to - 7; v_ratio := 80; v_min := 4;
    when 'month' then
      v_to := date_trunc('month', v_today::timestamp)::date;
      v_from := (v_to - interval '1 month')::date; v_ratio := 85; v_min := 12;
    when 'quarter' then
      v_to := date_trunc('quarter', v_today::timestamp)::date;
      v_from := (v_to - interval '3 months')::date; v_ratio := 90; v_min := 36;
    when 'year' then
      v_to := date_trunc('year', v_today::timestamp)::date;
      v_from := (v_to - interval '1 year')::date; v_ratio := 95; v_min := 120;
    else return null;
  end case;

  if p_current then
    v_from := v_to;
    v_to := case p_period
      when 'week' then v_from + 7
      when 'month' then (v_from + interval '1 month')::date
      when 'quarter' then (v_from + interval '3 months')::date
      when 'year' then (v_from + interval '1 year')::date
    end;
  end if;
  v_slot := v_from >= m.starts_on;
  select coalesce(sum(s.planned),0)::int as planned, coalesce(sum(s.done),0)::int as done,
    count(*) filter (where s.took_part)::int as personal_days,
    count(*) filter (where s.done * 2 >= s.planned)::int as half_days,
    coalesce(sum(s.waiting),0)::int as waiting
  into v_stats
  from (
    select a.due_date, count(*) as planned,
      count(*) filter (where result.done) as done,
      bool_or(result.done and (a.assignee_id = p_member or h.helper_id = p_member)) as took_part,
      count(*) filter (where a.status = 'submitted' and a.submitted_at <= result.deadline) as waiting
    from public.assignments a
    left join public.economy_help h on h.assignment_id = a.id and h.status = 'accepted'
    cross join lateral (
      select public.economy_task_due(a.due_date,a.due_at,m.timezone) as deadline,
        a.status = 'approved' and coalesce(a.submitted_at,a.decided_at) <=
          public.economy_task_due(a.due_date,a.due_at,m.timezone) as done
    ) result
    where v_slot and a.family_id = m.family_id and a.economy_daily and a.status <> 'cancelled'
      and a.due_date >= v_from and a.due_date < v_to
    group by a.due_date
  ) s;

  select exists (select 1 from public.redemptions
    where member_id = p_member and period_type = p_period and period_start = v_from)
  into v_consumed;

  return jsonb_build_object(
    'period',p_period,'start',v_from,'end',v_to-1,'planned',v_stats.planned,'done',v_stats.done,
    'personal_days',v_stats.personal_days,'required_days',v_min,'ratio',v_ratio,'half_days',v_stats.half_days,
    'waiting',v_stats.waiting,'previous_period',v_slot and not p_current,'used',v_consumed,
    'eligible',not p_current and v_slot and not v_consumed and v_stats.planned > 0
      and v_stats.done * 100 >= v_stats.planned * v_ratio and v_stats.personal_days >= v_min
      and (p_period <> 'week' or v_stats.half_days >= 5) and v_stats.waiting = 0
  );
end;
$$;

-- Keep redemption and catalog on the same rules as the live camp.
create or replace function public.reward_period_progress(p_member uuid, p_period text)
returns jsonb language sql stable set search_path = public
as $$ select public.reward_period_progress(p_member, p_period, false); $$;

revoke all on function public.reward_period_progress(uuid,text,boolean) from public, anon, authenticated;

create table if not exists public.member_reward_goals (
  member_id uuid primary key references public.members(id) on delete cascade,
  reward_id uuid not null references public.rewards(id) on delete cascade
);
alter table public.member_reward_goals enable row level security;
revoke all on table public.member_reward_goals from public, anon, authenticated;

create or replace function public.my_camp()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'goal_id', g.reward_id,
    'week', case when m.today >= m.starts_on
      and date_trunc('week', m.today::timestamp)::date >= m.starts_on
      then public.reward_period_progress(m.id, 'week', true) end
  )
  from (
    select member.id, (now() at time zone f.timezone)::date as today, e.starts_on
    from public.members member
    join public.families f on f.id = member.family_id
    left join public.family_economy e on e.family_id = f.id
    where member.id = public.current_member_id()
  ) m
  left join public.member_reward_goals g on g.member_id = m.id;
$$;

create or replace function public.set_my_reward_goal(p_reward uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_member uuid := public.current_member_id();
begin
  if v_member is null then raise exception 'Сначала войди в игру'; end if;
  if p_reward is null then
    delete from public.member_reward_goals where member_id = v_member;
  else
    if not exists (
      select 1 from jsonb_array_elements(public.my_rewards()->'rewards') as catalog(reward)
      where reward->>'id' = p_reward::text
    ) then raise exception 'Этот приз недоступен'; end if;
    insert into public.member_reward_goals(member_id,reward_id) values (v_member,p_reward)
    on conflict (member_id) do update set reward_id = excluded.reward_id;
  end if;
end;
$$;

revoke all on function public.my_camp(), public.set_my_reward_goal(uuid) from public, anon;
grant execute on function public.my_camp(), public.set_my_reward_goal(uuid) to authenticated;
