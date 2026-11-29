-- Создание и управление делами с назначением в пределах семьи.
create or replace function public.create_family_task(
  p_id uuid, p_title text, p_description text, p_category text, p_image text,
  p_mode text, p_date date, p_time time, p_assignee uuid, p_weight integer
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_zone text;
  v_today date;
  v_due_at timestamptz;
  v_existing public.assignments;
  v_title text := btrim(coalesce(p_title, ''));
  v_description text := nullif(btrim(p_description), '');
  v_id uuid;
begin
  if v_me is null or v_family is null then raise exception 'not_member'; end if;
  if p_id is null or char_length(v_title) not between 1 and 100
    or char_length(v_description) > 500 or p_date is null or not isfinite(p_date) or p_time = '24:00'::time
    or p_mode is null or p_mode not in ('self', 'together')
    or p_category is null or p_category not in
      ('дом', 'кухня', 'мусор', 'уборка', 'питомцы', 'развитие', 'семья', 'бюрократия')
    or p_image is null or p_image not in
      ('home', 'dishes', 'cooking', 'cleaning', 'laundry', 'trash', 'pet', 'book', 'garden', 'family', 'paper')
    or p_weight is null or p_weight not between 0 and 200
  then raise exception 'invalid_personal_task'; end if;
  if p_weight > 0 and (p_mode <> 'together' or not public.can_cancel_tasks())
  then raise exception 'team_reward_owner_only'; end if;
  if p_assignee is not null and not exists (
    select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
  ) then raise exception 'invalid_task_assignee'; end if;

  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  v_due_at := (p_date + p_time) at time zone v_zone;
  if p_date >= v_today then
    insert into public.assignments (
      id, family_id, assignee_id, created_by, title, description, category,
      kind, weight, approval, source, due_date, due_at, task_image, personal_work_mode
    ) values (
      p_id, v_family, p_assignee, v_me, v_title, v_description, p_category,
      case when p_weight > 0 then 'quest' else 'duty' end, p_weight,
      case when p_mode = 'self' then 'review' else 'auto' end, 'manual',
      p_date, v_due_at, p_image, p_mode
    )
    on conflict (id) do nothing returning id into v_id;
    if found then return v_id; end if;
  end if;
  select * into v_existing from public.assignments
    where id = p_id and family_id = v_family and created_by = v_me;
  if found and v_existing.title = v_title and v_existing.description is not distinct from v_description
    and v_existing.category = p_category and v_existing.task_image = p_image
    and v_existing.personal_work_mode = p_mode and v_existing.due_date = p_date
    and v_existing.due_at is not distinct from v_due_at
    and v_existing.assignee_id is not distinct from p_assignee and v_existing.weight = p_weight
  then return v_existing.id; end if;
  if p_date < v_today then raise exception 'personal_task_past_date'; end if;
  raise exception 'personal_task_conflict';
end;
$$;

create or replace function public.edit_family_task(
  p_id uuid, p_description text, p_date date, p_time time, p_assignee uuid, p_weight integer
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_zone text;
  v_today date;
  v_description text := nullif(btrim(p_description), '');
begin
  if v_me is null then raise exception 'not_member'; end if;
  select * into a from public.assignments where id = p_id and family_id = v_family for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if not (coalesce(a.created_by = v_me, false) or (a.created_by is null and public.can_cancel_tasks()))
  then raise exception 'forbidden'; end if;
  if a.status not in ('pending', 'rejected') then raise exception 'not_pending'; end if;
  if char_length(v_description) > 500 or p_date is null or not isfinite(p_date) or p_time = '24:00'::time
    or (p_weight is not null and p_weight not between 0 and 200)
  then raise exception 'invalid_personal_task'; end if;
  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  if a.template_id is not null and p_date is distinct from a.due_date then raise exception 'template_task_date'; end if;
  if p_date < v_today and p_date is distinct from a.due_date then raise exception 'personal_task_past_date'; end if;
  if p_assignee is not null and not exists (
    select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
  ) then raise exception 'invalid_task_assignee'; end if;
  if a.assignee_id is distinct from p_assignee and exists (
    select 1 from public.economy_help h where h.assignment_id = a.id and h.status in ('open', 'accepted')
  ) then raise exception 'help_already_open'; end if;
  if p_weight is not null and p_weight is distinct from a.weight then
    if a.personal_work_mode is distinct from 'together' or not public.can_cancel_tasks()
    then raise exception 'team_reward_owner_only'; end if;
    if exists (select 1 from public.task_participants where assignment_id = a.id and finished_at is not null)
    then raise exception 'team_reward_locked'; end if;
  end if;
  if p_date is distinct from a.due_date and exists (
    select 1 from public.task_participants where assignment_id = a.id and finished_at is not null
  ) then raise exception 'team_date_locked'; end if;

  update public.assignments set description = v_description, due_date = p_date,
    due_at = (p_date + p_time) at time zone v_zone, assignee_id = p_assignee,
    weight = coalesce(p_weight, a.weight),
    kind = case when p_weight is null then a.kind when p_weight > 0 then 'quest' else 'duty' end,
    status = case when a.status = 'rejected' and a.assignee_id is distinct from p_assignee then 'pending' else a.status end
  where id = a.id;
end;
$$;

create or replace function public.family_task_assignees()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.display_name)
    order by m.created_at, m.id), '[]'::jsonb)
  from public.members m
  where m.family_id = public.current_family_id() and m.deleted_at is null;
$$;

create or replace function public.reverse_team_task_awards(p_id uuid, p_family uuid, p_actor uuid)
returns table (awarded integer, reversed integer, details jsonb)
language plpgsql security definer set search_path = public
as $$
declare
  entry record;
  v_charge integer;
begin
  awarded := 0;
  reversed := 0;
  details := '[]'::jsonb;
  for entry in
    select l.member_id, l.coins, m.coins as wallet, m.display_name
    from public.ledger l join public.members m on m.id = l.member_id and m.family_id = p_family
    where l.family_id = p_family and l.ref_id = p_id and l.ref_type = 'team_task' and l.kind = 'award'
    order by l.member_id for update of m
  loop
    v_charge := least(entry.coins, entry.wallet);
    if v_charge > 0 then
      insert into public.ledger(family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
      values (p_family, entry.member_id, -v_charge, 0, 'adjust', 'team_task', p_id, 'Отмена совместного дела',
        'team-cancel:' || p_id::text || ':' || entry.member_id::text, p_actor);
      update public.members set coins = coins - v_charge where id = entry.member_id;
    end if;
    awarded := awarded + entry.coins;
    reversed := reversed + v_charge;
    details := details || jsonb_build_array(jsonb_build_object(
      'name', entry.display_name, 'awarded', entry.coins, 'reversed', v_charge, 'balance_after', entry.wallet - v_charge));
  end loop;
  return next;
end;
$$;

alter table public.assignment_cancellations add column if not exists participant_adjustments jsonb not null default '[]'::jsonb;

revoke all on function public.create_family_task(uuid,text,text,text,text,text,date,time,uuid,integer),
  public.edit_family_task(uuid,text,date,time,uuid,integer), public.family_task_assignees(),
  public.reverse_team_task_awards(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.create_family_task(uuid,text,text,text,text,text,date,time,uuid,integer),
  public.edit_family_task(uuid,text,date,time,uuid,integer), public.family_task_assignees() to authenticated;


-- Существующие действия учитывают новый режим, сохраняя поведение одиночных дел.
create or replace function public.claim_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.personal_work_mode = 'together' then return public.change_team_participation(p_id, 'join'); end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if a.assignee_id = v_me then
    return jsonb_build_object('id', p_id, 'status', a.status, 'mine', true);
  end if;
  if a.assignee_id is not null then raise exception 'already_taken'; end if;

  update public.assignments set assignee_id = v_me where id = p_id;

  perform public.push_feed(a.family_id, 'task_claimed', v_me, v_me,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category));

  return jsonb_build_object('id', p_id, 'status', a.status, 'mine', true);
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
  if a.personal_work_mode = 'together' then return public.change_team_participation(p_id, 'finish'); end if;
  if a.status not in ('pending', 'rejected') then raise exception 'not_pending'; end if;
  if (a.economy_daily or a.personal_work_mode is not null) and a.due_date > (select (now() at time zone timezone)::date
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

  if a.personal_work_mode is distinct from 'self' and a.personal_work_mode is distinct from 'help'
    and (a.approval = 'auto' or v_admin) then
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
  if a.personal_work_mode = 'together' then return public.change_team_participation(p_id, 'leave'); end if;
  if a.personal_work_mode is not null then raise exception 'personal_task_private'; end if;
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
  if a.personal_work_mode = 'together' then raise exception 'team_join_first'; end if;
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

create or replace function public.request_economy_help(p_assignment uuid,p_reason text,p_use_voucher boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_me uuid := public.current_member_id();
  v_voucher uuid;
  v_reason text := btrim(coalesce(p_reason,''));
begin
  if v_me is null then raise exception 'not_member'; end if;
  if char_length(v_reason) not between 1 and 500 or p_use_voucher is null then raise exception 'bad_help_reason'; end if;
  select * into a from public.assignments where id = p_assignment and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.assignee_id is distinct from v_me then raise exception 'forbidden'; end if;
  if a.personal_work_mode = 'together' then raise exception 'team_uses_participation'; end if;
  if a.status not in ('pending','rejected') then raise exception 'not_pending'; end if;
  if not exists (select 1 from public.family_economy e join public.families f on f.id = e.family_id
    where e.family_id = a.family_id and e.starts_on <= (now() at time zone f.timezone)::date)
  then raise exception 'reward_period_locked'; end if;
  if exists (select 1 from public.economy_help where assignment_id = p_assignment) then
    raise exception 'help_already_open';
  end if;
  if p_use_voucher then
    select id into v_voucher from public.redemptions where member_id = v_me and reward_special = 'help'
      and used_at is null and status in ('pending','approved','delivered') order by created_at,id limit 1;
    if not found then raise exception 'voucher_unavailable'; end if;
  end if;
  insert into public.economy_help (assignment_id,family_id,requester_id,reason,voucher_id)
  values (a.id,a.family_id,v_me,v_reason,v_voucher);
end;
$$;

create or replace function public.cancel_assignment(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.assignments;
  original public.ledger;
  cancellation public.assignment_cancellations;
  v_helper_award public.ledger;
  v_helper_balance integer;
  v_helper_reversed integer;
  v_actor uuid := public.current_member_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_balance integer;
  v_before integer := 0;
  v_reversed integer := 0;
  v_team_adjustments jsonb := '[]'::jsonb;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;

  select * into a from public.assignments
  where id = p_id and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;

  select * into cancellation from public.assignment_cancellations where assignment_id = p_id;
  if found then return to_jsonb(cancellation); end if;

  if char_length(v_reason) not between 1 and 500 then raise exception 'cancellation_reason_required'; end if;

  if a.personal_work_mode = 'together' then
    select result.awarded, result.reversed, result.details into v_before, v_reversed, v_team_adjustments
    from public.reverse_team_task_awards(a.id, a.family_id, v_actor) result;
  else
    select * into original from public.ledger
    where idempotency_key = 'assign:' || a.id::text and kind = 'award'
      and family_id = a.family_id and member_id = a.assignee_id;
    v_before := greatest(coalesce(original.coins, 0), 0);
    select * into v_helper_award from public.ledger
      where idempotency_key = 'help-award:' || a.id::text and family_id = a.family_id;
    perform id from public.members where id = a.assignee_id or id = v_helper_award.member_id order by id for update;
    if v_helper_award.id is not null then
      select coins into v_helper_balance from public.members where id = v_helper_award.member_id;
      v_helper_reversed := least(v_helper_award.coins,v_helper_balance);
      insert into public.ledger (family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
      values (a.family_id,v_helper_award.member_id,-v_helper_reversed,0,'adjust','task_help',a.id,
        'Отмена награды за помощь: ' || a.title,'cancel-help-award:' || a.id::text,v_actor);
      update public.members set coins = coins - v_helper_reversed where id = v_helper_award.member_id;
    end if;
    if a.assignee_id is not null then
      select coins into v_balance from public.members where id = a.assignee_id for update;
      v_reversed := least(v_before, v_balance);
      if v_reversed > 0 then
        insert into public.ledger (
          family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by
        )
        values (
          a.family_id, a.assignee_id, -v_reversed, 0, 'adjust', 'assignment', a.id,
          'Отмена задачи: ' || a.title, 'cancel:' || a.id::text, v_actor
        );

        update public.members set coins = coins - v_reversed
        where id = a.assignee_id returning coins into v_balance;
      end if;
    end if;
  end if;

  update public.assignments set status = 'cancelled', decided_at = now(), decided_by = v_actor
  where id = a.id;
  insert into public.assignment_cancellations (
    assignment_id, family_id, member_id, cancelled_by, title, reason,
    award_entry_id, coins_awarded, coins_reversed, balance_after, participant_adjustments
  )
  values (
    a.id, a.family_id, case when a.personal_work_mode = 'together' then null else a.assignee_id end,
    v_actor, a.title, v_reason,
    original.id, v_before, v_reversed, v_balance, v_team_adjustments
  )
  returning * into cancellation;

  return to_jsonb(cancellation);
end;
$$;

create or replace function public.my_today(p_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  f record;
  v_day date;
  v_result jsonb;
  v_can_edit_unowned boolean;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1;
  if not found then return '[]'::jsonb; end if;

  v_can_edit_unowned := public.can_cancel_tasks();
  select * into f from public.families where id = m.family_id;
  v_day := coalesce(p_date, (now() at time zone f.timezone)::date);

  select coalesce(
           jsonb_agg(to_jsonb(x) - 'sort_due'
                     order by x.sort_due nulls last, x.weight desc),
           '[]'::jsonb)
    into v_result
  from (
    select a.id, a.title, a.category, a.kind, a.weight, a.approval, a.status,
           a.due_at, a.due_date, a.coins_awarded, a.xp_awarded, a.source,
           a.submitted_at, a.decided_at, a.description, a.task_image, a.personal_work_mode,
           c.reason as cancellation_reason,
           case when a.status = 'rejected' then a.note end as review_reason,
           a.assignee_id, assignee.display_name as assignee_name, a.template_id is not null as fixed_day,
           a.economy_daily or coalesce(t.recurrence = 'daily', false) as keep_all_day,
           (a.status in ('pending', 'rejected') and
             (coalesce(a.created_by = m.id, false) or (a.created_by is null and v_can_edit_unowned))) as can_edit,
           (a.assignee_id is null and a.status = 'pending') as in_pool,
           (a.assignee_id = m.id) as mine,
           case when a.due_at is not null and now() > a.due_at and a.status = 'pending'
                then true else false end as overdue,
           coalesce(a.due_at, a.created_at) as sort_due
    from public.assignments a
    left join public.members assignee on assignee.id = a.assignee_id
    left join public.task_templates t on t.id = a.template_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = m.family_id
      and a.personal_work_mode is distinct from 'together'
      and (a.assignee_id = m.id or a.created_by = m.id or (a.assignee_id is null and a.status = 'pending')
        or (a.created_by is null and a.template_id is not null and v_can_edit_unowned
          and a.status in ('pending', 'rejected')))
      and a.status <> 'skipped'
      and (a.due_date = v_day
           or a.due_date is null
           or (a.due_date < v_day and a.status in ('pending', 'rejected', 'submitted')))
  ) x;

  return v_result;
end;
$$;

create or replace function public.my_planned_tasks()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.due_date, t.due_at nulls last, t.id), '[]'::jsonb)
  from (
    select a.id, a.title, a.category, a.description, a.task_image, a.personal_work_mode,
           a.due_date, a.due_at, a.status, a.assignee_id, a.template_id is not null as fixed_day,
           m.display_name as assignee_name,
           (a.status = 'pending' and coalesce(a.created_by = public.current_member_id(), false)) as can_edit,
           c.reason as cancellation_reason
    from public.assignments a
    join public.families f on f.id = a.family_id
    left join public.members m on m.id = a.assignee_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = public.current_family_id()
      and a.personal_work_mode is distinct from 'together'
      and (a.assignee_id = public.current_member_id() or a.created_by = public.current_member_id())
      and (a.personal_work_mode is not null or a.source = 'manual')
      and a.due_date > (now() at time zone f.timezone)::date
      and a.status in ('pending', 'cancelled')
  ) t;
$$;

-- Для ежедневных дел час в карточке служит ориентиром до конца семейного дня.
create or replace function public.economy_task_due(p_day date, p_due timestamptz, p_zone text)
returns timestamptz
language sql stable set search_path = public
as $$
  select coalesce((p_day + time '23:59:59.999999') at time zone p_zone, p_due);
$$;

create or replace function public.close_overdue()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_count int := 0;
  v_penalty int;
  v_coins int;
  v_inserted int;
begin
  for r in
    select a.id, a.family_id, a.assignee_id, a.title, a.weight, a.kind,
           coalesce((f.settings ->> 'fines_enabled')::boolean, false) as fines
    from public.assignments a
    join public.families f on f.id = a.family_id
    left join public.task_templates t on t.id = a.template_id
    where a.status = 'pending' and a.personal_work_mode is distinct from 'together'
      and case when a.economy_daily or t.recurrence = 'daily'
        then a.due_date < (now() at time zone f.timezone)::date
        else a.due_at < now()
      end
    for update of a skip locked
  loop
    -- Никто не взял задачу из общей очереди — убираем молча, виноватых нет.
    if r.assignee_id is null then
      update public.assignments
        set status = 'skipped', decided_at = now()
      where id = r.id;
      v_count := v_count + 1;
      continue;
    end if;

    -- Долг не «просрочивается»: закрываем молча, без штрафа и без записи в ленте.
    if r.kind = 'duty' or r.weight = 0 then
      update public.assignments
        set status = 'skipped', decided_at = now()
      where id = r.id;
      v_count := v_count + 1;
      continue;
    end if;

    update public.assignments
      set status = 'missed', decided_at = now()
    where id = r.id;

    perform public.push_feed(r.family_id, 'task_missed', r.assignee_id, r.assignee_id,
      jsonb_build_object('assignment', r.id, 'title', r.title));

    if r.fines and r.weight > 0 then
      v_penalty := round(r.weight * 0.2)::int;
      select coins into v_coins from public.members where id = r.assignee_id;
      v_penalty := least(v_penalty, coalesce(v_coins, 0));

      if v_penalty > 0 then
        insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                                   note, idempotency_key)
        values (r.family_id, r.assignee_id, -v_penalty, 0, 'penalty', 'assignment', r.id,
                r.title, 'penalty:' || r.id::text)
        on conflict (idempotency_key) do nothing;
        get diagnostics v_inserted = row_count;
        if v_inserted > 0 then
          update public.members set coins = coins - v_penalty where id = r.assignee_id;
        end if;
      end if;
    end if;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- Возвращаем в сегодняшний маршрут экземпляры, которые успел автоматически закрыть старый планировщик.
update public.assignments a set status = 'pending', decided_at = null
from public.families f
where a.family_id = f.id and a.economy_daily
  and a.due_date = (now() at time zone f.timezone)::date
  and a.due_at < now() and a.status in ('skipped', 'missed') and a.decided_by is null
  and not exists (select 1 from public.ledger l
    where l.family_id = a.family_id and l.ref_id = a.id and l.kind = 'penalty');

-- Личное дело без награды проверяет владелец семьи.
create or replace function public.approve_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_late boolean;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.personal_work_mode in ('self', 'help') then
    if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
    if a.status <> 'submitted' then raise exception 'not_awaiting'; end if;
  elsif a.status not in ('submitted', 'pending') then raise exception 'not_awaiting'; end if;

  v_late := a.due_at is not null and coalesce(a.submitted_at, now()) > a.due_at;
  perform public.award_internal(p_id, v_me, v_late);

  return (select jsonb_build_object('id', x.id, 'status', x.status,
                                    'coins', x.coins_awarded, 'xp', x.xp_awarded)
          from public.assignments x where x.id = p_id);
end;
$$;

create or replace function public.reject_assignment(p_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.personal_work_mode in ('self', 'help') and not public.can_cancel_tasks()
    then raise exception 'forbidden'; end if;
  if a.status <> 'submitted' then raise exception 'not_submitted'; end if;
  if char_length(p_reason) > 500 then raise exception 'review_reason_too_long'; end if;

  update public.assignments
    set status = 'rejected', decided_at = now(), decided_by = public.current_member_id(),
        note = coalesce(p_reason, note)
  where id = p_id;

  perform public.push_feed(a.family_id, 'task_rejected', public.current_member_id(), a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'reason', coalesce(p_reason, '')));

  return jsonb_build_object('id', p_id, 'status', 'rejected');
end;
$$;

create or replace function public.admin_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_today date;
  v_submitted jsonb;
  v_today_tasks jsonb;
  v_members jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select (now() at time zone f.timezone)::date into v_today
  from public.families f where f.id = v_family;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.submitted_at), '[]'::jsonb)
    into v_submitted
  from (
    select a.id, a.title, a.category, a.weight, a.status, a.due_at, a.submitted_at, a.personal_work_mode, a.task_image, a.description,
           m.display_name as assignee_name, m.emoji as assignee_emoji, m.color as assignee_color,
           false as in_pool
    from public.assignments a
    join public.members m on m.id = a.assignee_id
    where a.family_id = v_family and a.status = 'submitted'
      and (a.personal_work_mode is null or a.personal_work_mode = 'together' or public.can_cancel_tasks())
  ) x;

  select coalesce(jsonb_agg(to_jsonb(y) order by y.in_pool desc, y.due_at nulls last), '[]'::jsonb)
    into v_today_tasks
  from (
    select a.id, a.title, a.category, a.weight, a.status, a.due_at, a.approval,
           m.display_name as assignee_name, coalesce(m.emoji, '📥') as assignee_emoji,
           (a.assignee_id is null) as in_pool
    from public.assignments a
    left join public.members m on m.id = a.assignee_id
    where a.family_id = v_family and a.due_date = v_today
  ) y;

  select coalesce(jsonb_agg(to_jsonb(z) order by z.display_name), '[]'::jsonb)
    into v_members
  from (
    select m.id, m.login, m.display_name, m.emoji, m.color, m.avatar_url, m.role, m.birth_date,
           m.coins, m.xp_total, m.user_id is not null as has_account,
           case when m.birth_date is null then null
                else extract(year from age(m.birth_date))::int end as age
    from public.members m
    where m.family_id = v_family and m.deleted_at is null
  ) z;

  return jsonb_build_object(
    'date', v_today,
    'submitted', v_submitted,
    'today', v_today_tasks,
    'members', v_members
  );
end;
$$;

update public.assignments set approval = 'review'
where personal_work_mode in ('self', 'help') and status in ('pending','rejected');

create or replace function public.set_together_reward(p_id uuid, p_weight integer)
returns void
language plpgsql security definer set search_path = public
as $$
declare a public.assignments;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  if p_weight is null or p_weight not between 0 and 200 then raise exception 'invalid_personal_task'; end if;
  select * into a from public.assignments where id = p_id and family_id = public.current_family_id()
    and personal_work_mode = 'together' for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if p_weight = a.weight then return; end if;
  if exists (select 1 from public.task_participants where assignment_id = a.id and finished_at is not null)
  then raise exception 'team_reward_locked'; end if;
  update public.assignments set weight = p_weight, kind = case when p_weight > 0 then 'quest' else 'duty' end
    where id = a.id;
end;
$$;
revoke all on function public.set_together_reward(uuid,integer) from public, anon;
grant execute on function public.set_together_reward(uuid,integer) to authenticated;
