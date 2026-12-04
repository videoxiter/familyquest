-- Одна формула расчёта для предпросмотра и фактического начисления.
create or replace function public.assignment_reward_quote(a public.assignments, p_late boolean, v_helper uuid)
returns table(assignee_coins integer, helper_coins integer)
language plpgsql stable set search_path = public
as $$
declare
  f public.families;
  v_today date;
  v_start date;
  v_mult numeric := 1.0;
  v_coins integer := 0;
  v_helper_coins integer := 0;
  v_extra_used integer := 0;
  v_helper_extra_used integer := 0;
begin
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  select starts_on into v_start from public.family_economy where family_id = a.family_id;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    v_mult := coalesce((f.settings ->> 'event_multiplier')::numeric, 1.0);
    if v_mult <= 0 then v_mult := 1.0; end if;
    if a.economy_daily then
      v_coins := a.weight;
    elsif v_today >= v_start then
      select coalesce(sum(l.coins), 0)::int into v_extra_used
      from public.ledger l join public.assignments x on x.id = l.ref_id
      where l.member_id = a.assignee_id and l.kind = 'award' and l.ref_type in ('assignment','task_help')
        and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start, v_today - 6);
      v_coins := greatest(0, least(greatest(2, a.weight), 8, 12 - v_extra_used));
    else
      v_coins := round(a.weight * v_mult);
    end if;
    if v_helper is not null then
      v_helper_coins := floor(v_coins * 0.4)::int;
      if not a.economy_daily and v_today >= v_start then
        select coalesce(sum(l.coins),0)::int into v_helper_extra_used
        from public.ledger l join public.assignments x on x.id = l.ref_id
        where l.member_id = v_helper and l.kind = 'award' and l.ref_type in ('assignment','task_help')
          and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start,v_today-6);
        v_helper_coins := greatest(0,least(v_helper_coins,12-v_helper_extra_used));
      end if;
      v_coins := v_coins - v_helper_coins;
    end if;
  end if;
  return query select v_coins, v_helper_coins;
end;
$$;

create or replace function public.award_internal(
  p_assignment uuid,
  p_by uuid,
  p_late boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.assignments;
  m record;
  f record;
  s record;
  v_coins int := 0;
  v_xp int := 0;
  v_age numeric := 1.0;
  v_streak int := 0;
  v_today date;
  v_inserted int := 0;
  v_helper uuid;
  v_helper_coins int := 0;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.personal_work_mode = 'together' then raise exception 'team_join_first'; end if;
  if a.status = 'approved' then return; end if;

  select helper_id into v_helper from public.economy_help
    where assignment_id = a.id and status = 'accepted';
  perform id from public.members where id = a.assignee_id or id = v_helper order by id for update;
  select * into m from public.members where id = a.assignee_id;
  if not found then raise exception 'member_not_found'; end if;
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;

  -- Долг (duty) и опоздание оплачиваются нулём баллов — по правилам игры.
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    select * into s from public.streaks where member_id = a.assignee_id;
    if found and s.last_day = v_today then
      v_streak := greatest(s.current, 1);
    elsif found and s.last_day = v_today - 1 then
      v_streak := s.current + 1;
    else
      v_streak := 1;
    end if;

    v_age := public.age_coeff(m.birth_date);
    select q.assignee_coins, q.helper_coins into v_coins, v_helper_coins
    from public.assignment_reward_quote(a, p_late, v_helper) q;
    v_xp := round(v_coins * v_age * public.combo_mult(v_streak));

    insert into public.streaks (member_id, current, best, last_day, updated_at)
    values (a.assignee_id, v_streak, v_streak, v_today, now())
    on conflict (member_id) do update
      set current = v_streak,
          best = greatest(public.streaks.best, v_streak),
          last_day = v_today,
          updated_at = now();
  end if;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (a.family_id, a.assignee_id, v_coins, v_xp, 'award', 'assignment', a.id,
          a.title, 'assign:' || a.id::text, p_by)
  on conflict (idempotency_key) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 and (v_coins <> 0 or v_xp <> 0) then
    update public.members
      set coins = coins + v_coins, xp_total = xp_total + v_xp
    where id = a.assignee_id;
  end if;

  if v_inserted > 0 and v_helper_coins > 0 then
    insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
    values (a.family_id, v_helper, v_helper_coins, 0, 'award', 'task_help', a.id,
      'Помощь: ' || a.title, 'help-award:' || a.id::text, p_by);
    update public.members set coins = coins + v_helper_coins where id = v_helper;
  end if;

  update public.assignments
    set status = 'approved',
        decided_at = now(),
        decided_by = p_by,
        coins_awarded = v_coins,
        xp_awarded = v_xp
  where id = a.id;

  perform public.push_feed(
    a.family_id,
    case when p_late then 'task_late' else 'task_done' end,
    a.assignee_id, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category,
                       'coins', v_coins, 'xp', v_xp, 'late', p_late));

  perform public.check_achievements(a.assignee_id);
end;
$$;

create or replace function public.camp_review_people(a public.assignments)
returns jsonb language sql stable set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'member_id', p.member_id, 'name', m.display_name, 'role', p.role, 'coins', p.coins
  ) order by p.sort), '[]'::jsonb)
  from (select helper_id from public.economy_help where assignment_id = a.id and status = 'accepted'
    union all select null::uuid where not exists (
      select 1 from public.economy_help where assignment_id = a.id and status = 'accepted'
    )) h
  cross join lateral public.assignment_reward_quote(a, a.due_at is not null
    and coalesce(a.submitted_at, now()) > a.due_at, h.helper_id) q
  cross join lateral (values
    (a.assignee_id, 'assignee', q.assignee_coins, 1),
    (h.helper_id, 'helper', q.helper_coins, 2)
  ) p(member_id, role, coins, sort)
  join public.members m on m.id = p.member_id and m.family_id = a.family_id;
$$;

create or replace function public.camp_review_queue()
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'title', a.title, 'description', a.description, 'task_image', a.task_image, 'submitted_at', a.submitted_at,
    'people', public.camp_review_people(a)
  ) order by a.submitted_at, a.id), '[]'::jsonb)
  from public.assignments a
  where a.family_id = public.current_family_id() and a.status = 'submitted'
    and a.personal_work_mode is distinct from 'together' and a.assignee_id is not null);
end;
$$;

create or replace function public.camp_review_assignment(
  p_id uuid, p_submitted timestamptz, p_people jsonb, p_reason text default null
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_people jsonb;
  v_result jsonb;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  select * into a from public.assignments where id = p_id and family_id = public.current_family_id() for update;
  if not found or a.status <> 'submitted' or a.submitted_at is distinct from p_submitted
    or a.personal_work_mode = 'together' or a.assignee_id is null then
    raise exception 'Дело уже изменилось. Проверь обновлённый список.';
  end if;

  if p_reason is not null then
    if btrim(p_reason) = '' then raise exception 'Напиши, что нужно поправить'; end if;
    return public.reject_assignment(p_id, btrim(p_reason));
  end if;

  perform id from public.members where id = a.assignee_id or id = (
    select helper_id from public.economy_help where assignment_id = a.id and status = 'accepted'
  ) order by id for update;
  v_people := public.camp_review_people(a);
  if p_people is distinct from v_people then
    raise exception 'Расчёт награды изменился. Проверь суммы и подтверди ещё раз.';
  end if;
  v_result := public.approve_assignment(p_id);
  return v_result || jsonb_build_object('people', v_people);
end;
$$;

revoke all on function public.assignment_reward_quote(public.assignments,boolean,uuid),
  public.camp_review_people(public.assignments), public.award_internal(uuid,uuid,boolean)
  from public, anon, authenticated;
revoke all on function public.camp_review_queue(), public.camp_review_assignment(uuid,timestamptz,jsonb,text)
  from public, anon;
grant execute on function public.camp_review_queue(), public.camp_review_assignment(uuid,timestamptz,jsonb,text)
  to authenticated;
