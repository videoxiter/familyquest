-- FamilyQuest · расписание и один кошелёк периодической экономики.
create table if not exists public.family_economy (
  family_id uuid primary key references public.families(id) on delete cascade,
  starts_on date not null
);
alter table public.family_economy enable row level security;
revoke all on public.family_economy from public, anon, authenticated;

insert into public.family_economy (family_id, starts_on)
select id, greatest(date '2026-11-29', (now() at time zone timezone)::date)
from public.families where id = '11111111-1111-1111-1111-111111111111'
on conflict do nothing;

alter table public.task_templates add column if not exists economy_daily boolean not null default false;
alter table public.assignments add column if not exists economy_daily boolean not null default false;
create index if not exists assignments_economy_day
  on public.assignments (family_id, due_date) where economy_daily;

insert into public.task_templates (
  id, family_id, title, category, kind, base_weight, recurrence, due_time, approval, economy_daily
)
select ('91000000-0000-4000-8000-' || lpad(d.slot::text, 12, '0'))::uuid,
  f.family_id, d.title, d.category, 'quest', d.coins, 'daily', d.until::time, d.approval, true
from public.family_economy f
cross join (values
  (1, 'Помыть посуду после завтрака', 'кухня', 4, '10:30', 'auto'),
  (2, 'Помыть посуду после обеда', 'кухня', 4, '16:00', 'auto'),
  (3, 'Помыть посуду после ужина', 'кухня', 4, '21:30', 'auto'),
  (4, 'Приготовить завтрак', 'кухня', 8, '09:30', 'review'),
  (5, 'Приготовить обед', 'кухня', 8, '14:30', 'review'),
  (6, 'Приготовить ужин', 'кухня', 8, '20:00', 'review'),
  (7, 'Прибрать первый этаж', 'уборка', 8, '20:00', 'review'),
  (8, 'Прибрать второй этаж', 'уборка', 8, '20:00', 'review'),
  (9, 'Постирать', 'дом', 6, '19:00', 'review'),
  (10, 'Вынести мусор', 'мусор', 4, '21:00', 'auto')
) d(slot, title, category, coins, until, approval)
on conflict (id) do nothing;

-- Закрываем лишь ещё не взятые экземпляры старого общего набора, созданные до переключения.
update public.assignments a set status = 'skipped', decided_at = now()
from public.family_economy e
where a.family_id = e.family_id and a.due_date >= e.starts_on
  and a.status = 'pending' and a.assignee_id is null
  and a.template_id between '33333333-3333-3333-3333-333333333301'::uuid
                        and '33333333-3333-3333-3333-333333333320'::uuid;

-- Одно подтверждение помощи на задачу. Финансовые события отдельно отражаются в ledger.
create table if not exists public.economy_help (
  assignment_id uuid primary key references public.assignments(id),
  family_id uuid not null references public.families(id),
  requester_id uuid not null references public.members(id),
  helper_id uuid references public.members(id),
  reason text not null,
  status text not null default 'open' check (status in ('open','accepted','closed','refunded')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  refunded_at timestamptz,
  refunded_by uuid references public.members(id),
  charged integer not null default 0 check (charged >= 0),
  balance_before integer,
  balance_after integer,
  voucher_id uuid references public.redemptions(id)
);
create index if not exists economy_help_family_idx on public.economy_help (family_id, created_at desc);
alter table public.economy_help enable row level security;
revoke all on public.economy_help from public, anon, authenticated;

create or replace function public.economy_task_due(p_day date, p_due timestamptz, p_zone text)
returns timestamptz
language sql stable set search_path = public
as $$
  select coalesce(p_due, (p_day + time '23:59:59.999999') at time zone p_zone);
$$;

-- Денежный бонус за прошедший день. Отправленное вовремя дело сначала ждёт проверки.
create or replace function public.settle_member_economy_bonus(p_member uuid)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  m record;
  v_day record;
  v_bonus integer;
  v_inserted integer;
  v_total integer := 0;
begin
  select member.family_id, e.starts_on, f.timezone into m
  from public.members member
  join public.family_economy e on e.family_id = member.family_id
  join public.families f on f.id = member.family_id
  where member.id = p_member and member.deleted_at is null
  for update of member;
  if not found then return 0; end if;

  for v_day in
    select a.due_date,
      count(*) as planned,
      count(*) filter (where a.status = 'approved' and
        coalesce(a.submitted_at, a.decided_at) <= public.economy_task_due(a.due_date, a.due_at, m.timezone)) as done
    from public.assignments a
    left join public.economy_help h on h.assignment_id = a.id and h.status = 'accepted'
    where a.family_id = m.family_id and a.economy_daily and a.due_date >= m.starts_on
      and a.due_date < (now() at time zone m.timezone)::date and a.status <> 'cancelled'
      and not exists (select 1 from public.ledger l
        where l.idempotency_key = 'day-bonus:' || p_member::text || ':' || a.due_date::text)
    group by a.due_date
    having bool_or(a.status = 'approved'
      and coalesce(a.submitted_at, a.decided_at) <= public.economy_task_due(a.due_date, a.due_at, m.timezone)
      and (a.assignee_id = p_member or h.helper_id = p_member))
      and count(*) filter (where a.status = 'submitted'
        and a.submitted_at <= public.economy_task_due(a.due_date, a.due_at, m.timezone)) = 0
    order by a.due_date
  loop
    v_bonus := case when v_day.done = v_day.planned then 6
                    when v_day.done * 100 >= v_day.planned * 80 then 4
                    when v_day.done * 100 >= v_day.planned * 50 then 2 else 0 end;
    if v_bonus = 0 then continue; end if;
    insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, note, idempotency_key)
    values (m.family_id, p_member, v_bonus, 0, 'bonus', 'day',
      'Бонус за ежедневные дела · ' || v_day.due_date::text,
      'day-bonus:' || p_member::text || ':' || v_day.due_date::text)
    on conflict (idempotency_key) do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted = 1 then v_total := v_total + v_bonus; end if;
  end loop;

  if v_total > 0 then update public.members set coins = coins + v_total where id = p_member; end if;
  return v_total;
end;
$$;

create or replace function public.settle_my_economy_bonus()
returns integer language sql security definer set search_path = public
as $$ select public.settle_member_economy_bonus(public.current_member_id()); $$;

create or replace function public.settle_all_economy_bonuses()
returns integer language plpgsql security definer set search_path = public
as $$
declare v_member uuid; v_count integer := 0;
begin
  for v_member in select m.id from public.members m
    join public.family_economy e on e.family_id = m.family_id
    where m.deleted_at is null order by m.id
  loop
    v_count := v_count + public.settle_member_economy_bonus(v_member);
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.settle_member_economy_bonus(uuid), public.settle_all_economy_bonuses()
  from public, anon, authenticated;
revoke execute on function public.settle_my_economy_bonus() from public, anon;
grant execute on function public.settle_my_economy_bonus() to authenticated;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('fq-economy-bonuses', '15,45 * * * *', 'select public.settle_all_economy_bonuses()');
  end if;
end;
$$;

create or replace function public.admin_daily_economy()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object('starts_on',
    (select starts_on from public.family_economy where family_id = v_family),
    'rules', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.due_time, x.title, x.id)
      from (
        select id, title, due_time, base_weight, approval, assignee_id, active
        from public.task_templates where family_id = v_family and economy_daily
      ) x
    ), '[]'::jsonb));
end;
$$;

create or replace function public.save_economy_daily_rule(
  p_id uuid, p_title text, p_due time, p_weight integer, p_approval text,
  p_assignee uuid, p_active boolean
)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if coalesce(char_length(btrim(p_title)), 0) not between 1 and 100
    or p_due is null or p_weight is null or p_weight not between 1 and 50
    or p_approval is null or p_approval not in ('auto','review') or p_active is null
    or (p_assignee is not null and not exists (
      select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
    )) then raise exception 'bad_daily_rule'; end if;
  update public.task_templates set title = btrim(p_title), due_time = p_due, base_weight = p_weight,
    approval = p_approval, assignee_id = p_assignee, active = p_active
  where id = p_id and family_id = v_family and economy_daily;
  if not found then raise exception 'assignment_not_found'; end if;
end;
$$;

revoke execute on function public.admin_daily_economy(),
  public.save_economy_daily_rule(uuid,text,time,integer,text,uuid,boolean) from public, anon;
grant execute on function public.admin_daily_economy(),
  public.save_economy_daily_rule(uuid,text,time,integer,text,uuid,boolean) to authenticated;


create or replace function public.materialize_daily(
  p_family uuid default null,
  p_date date default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int := 0;
  v_family uuid := p_family;
begin
  if auth.uid() is not null then
    if not public.is_admin() or (p_family is not null and p_family <> public.current_family_id())
    then raise exception 'forbidden'; end if;
    v_family := public.current_family_id();
  end if;
  insert into public.assignments (family_id, template_id, title, category, assignee_id,
                                  created_by, kind, weight, approval, due_date, due_at, source, economy_daily)
  select t.family_id, t.id, t.title, t.category, t.assignee_id,
         t.created_by, t.kind, t.base_weight, t.approval, d.day,
         -- Если день сегодняшний, а время дедлайна уже прошло (например, задачи
         -- создаются в 21:00, а «завтрак» был в 08:30) — создаём задачу БЕЗ дедлайна,
         -- иначе она родится сразу просроченной.
         case
           when t.economy_daily then ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone)
           when d.day = (now() at time zone f.timezone)::date
                and ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone) < now()
             then null
           else ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone)
         end,
         'template', t.economy_daily
  from public.task_templates t
  join public.families f on f.id = t.family_id
  left join public.family_economy e on e.family_id = t.family_id
  cross join lateral (
    select coalesce(p_date, (now() at time zone f.timezone)::date) as day
  ) d
  where t.active
    and (v_family is null or t.family_id = v_family)
    and (not t.economy_daily or d.day >= e.starts_on)
    and (e.starts_on is null or d.day < e.starts_on or t.id not between
      '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid)
    and (
      t.recurrence = 'daily'
      or (t.recurrence = 'weekly'
          and extract(isodow from d.day)::int = any (coalesce(t.weekdays,
                array[extract(isodow from d.day)::int])))
      or (t.recurrence = 'monthly' and extract(day from d.day)::int = 1)
    )
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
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
  a record;
  m record;
  f record;
  s record;
  v_coins int := 0;
  v_xp int := 0;
  v_mult numeric := 1.0;
  v_age numeric := 1.0;
  v_streak int := 0;
  v_today date;
  v_inserted int := 0;
  v_start date;
  v_extra_used int := 0;
  v_helper_extra_used int := 0;
  v_helper uuid;
  v_helper_coins int := 0;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status = 'approved' then return; end if;

  select helper_id into v_helper from public.economy_help
    where assignment_id = a.id and status = 'accepted';
  perform id from public.members where id = a.assignee_id or id = v_helper order by id for update;
  select * into m from public.members where id = a.assignee_id;
  if not found then raise exception 'member_not_found'; end if;
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  select starts_on into v_start from public.family_economy where family_id = a.family_id;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;

  -- Долг (duty) и опоздание оплачиваются нулём баллов — по правилам игры.
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    v_mult := coalesce((f.settings ->> 'event_multiplier')::numeric, 1.0);
    if v_mult <= 0 then v_mult := 1.0; end if;

    select * into s from public.streaks where member_id = a.assignee_id;
    if found and s.last_day = v_today then
      v_streak := greatest(s.current, 1);
    elsif found and s.last_day = v_today - 1 then
      v_streak := s.current + 1;
    else
      v_streak := 1;
    end if;

    v_age := public.age_coeff(m.birth_date);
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

create or replace function public.complete_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_admin boolean := public.is_admin();
  v_late boolean;
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.status not in ('pending', 'rejected') then raise exception 'not_pending'; end if;
  if a.economy_daily and a.due_date > (select (now() at time zone timezone)::date
    from public.families where id = a.family_id) then raise exception 'task_future'; end if;

  -- задача из общей очереди: кто первый выполнил, тот её и забрал
  if a.assignee_id is null then
    update public.assignments set assignee_id = v_me where id = p_id;
    perform public.push_feed(a.family_id, 'task_claimed', v_me, v_me,
      jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category));
    a.assignee_id := v_me;
  end if;

  if a.assignee_id <> v_me and not v_admin then raise exception 'forbidden'; end if;

  v_late := a.due_at is not null and now() > a.due_at;

  if a.approval = 'auto' or v_admin then
    perform public.award_internal(p_id, v_me, v_late);
  else
    update public.assignments
      set status = 'submitted', submitted_at = now()
    where id = p_id;
    perform public.push_feed(a.family_id, 'task_submitted', v_me, a.assignee_id,
      jsonb_build_object('assignment', p_id, 'title', a.title, 'category', a.category));
  end if;

  return (
    select jsonb_build_object('id', x.id, 'status', x.status,
                              'coins', x.coins_awarded, 'xp', x.xp_awarded)
    from public.assignments x where x.id = p_id
  );
end;
$$;

create or replace function public.release_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_admin boolean := public.is_admin();
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if exists (select 1 from public.economy_help where assignment_id = p_id and status in ('open','accepted'))
  then raise exception 'help_already_open'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.assignee_id is null then
    return jsonb_build_object('id', p_id, 'status', a.status, 'pool', true);
  end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if a.assignee_id <> v_me and not v_admin then raise exception 'forbidden'; end if;

  update public.assignments set assignee_id = null where id = p_id;

  perform public.push_feed(a.family_id, 'task_released', v_me, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title));

  return jsonb_build_object('id', p_id, 'status', a.status, 'pool', true);
end;
$$;

select public.materialize_daily();
