-- Новый цикл выдачи сохраняет исходные записи журнала и не дублирует прежний опыт.
alter table public.assignments add column if not exists award_round integer not null default 0
  check (award_round >= 0);

create or replace function public.task_award_key(p_key text,p_round integer)
returns text language sql immutable set search_path=public
as $$ select p_key || case when p_round>0 then ':round:' || p_round::text else '' end; $$;

create or replace function public.task_remaining_xp(p_assignment uuid,p_member uuid,p_calculated integer)
returns integer language sql stable set search_path=public
as $$
  select greatest(0,p_calculated-coalesce(sum(l.xp),0))::int from public.ledger l
  where l.ref_id=p_assignment and l.member_id=p_member and l.kind='award'
    and l.ref_type in ('assignment','team_task');
$$;
revoke all on function public.task_award_key(text,integer),public.task_remaining_xp(uuid,uuid,integer)
  from public,anon,authenticated;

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
      where l.member_id = a.assignee_id and (l.kind = 'award' or (l.kind = 'adjust' and l.idempotency_key like 'reopen:%'))
        and l.ref_type in ('assignment','task_help')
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
        where l.member_id = v_helper and (l.kind = 'award' or (l.kind = 'adjust' and l.idempotency_key like 'reopen:%'))
        and l.ref_type in ('assignment','task_help')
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
    if a.award_round > 0 then
      v_xp := public.task_remaining_xp(a.id,a.assignee_id,v_xp);
    end if;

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
          a.title, public.task_award_key('assign:' || a.id::text,a.award_round), p_by)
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
      'Помощь: ' || a.title, public.task_award_key('help-award:' || a.id::text,a.award_round), p_by);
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

create or replace function public.credit_together_member(p_id uuid,p_member uuid,p_actor uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  m public.members;
  p public.task_participants;
  s public.streaks;
  v_day date;
  v_zone text;
  v_streak integer := 1;
  v_xp integer := 0;
begin
  select * into a from public.assignments where id = p_id;
  select * into p from public.task_participants where assignment_id = p_id and member_id = p_member and finished_at is not null;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  select * into m from public.members where id = p_member and family_id = a.family_id and deleted_at is null for update;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  select timezone into v_zone from public.families where id = a.family_id;
  v_day := (p.finished_at at time zone v_zone)::date;
  select * into s from public.streaks where member_id = m.id;
  if s.last_day = v_day then v_streak := greatest(s.current,1);
  elsif s.last_day = v_day - 1 then v_streak := s.current + 1;
  end if;
  if a.weight > 0 then
    v_xp := round(a.weight * public.age_coeff(m.birth_date) * public.combo_mult(v_streak));
    if a.award_round > 0 then v_xp := public.task_remaining_xp(a.id,m.id,v_xp); end if;
  end if;
  insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
  values (a.family_id,m.id,a.weight,v_xp,'award','team_task',a.id,a.title,
    public.task_award_key('team-award:' || a.id::text || ':' || m.id::text,a.award_round),p_actor)
  on conflict (idempotency_key) do nothing;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  if a.weight > 0 then
    update public.members set coins = coins + a.weight, xp_total = xp_total + v_xp where id = m.id;
    insert into public.streaks(member_id,current,best,last_day,updated_at)
    values (m.id,v_streak,v_streak,v_day,now())
    on conflict (member_id) do update set current=excluded.current,
      best=greatest(public.streaks.best,excluded.best),last_day=excluded.last_day,updated_at=excluded.updated_at
    where public.streaks.last_day is null or public.streaks.last_day <= excluded.last_day;
  end if;
  perform public.push_feed(a.family_id,'task_done',m.id,m.id,
    jsonb_build_object('assignment',a.id,'title',a.title,'category',a.category,
      'coins',a.weight,'xp',v_xp,'together',true));
  perform public.check_achievements(m.id);
  return jsonb_build_object('coins',a.weight,'xp',v_xp);
end;
$$;

create or replace function public.change_team_participation(p_id uuid, p_action text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_me uuid := public.current_member_id();
  v_finished_at timestamptz;
  v_coins integer;
  v_xp integer;
begin
  if v_me is null then raise exception 'not_member'; end if;
  select * into a from public.assignments
    where id = p_id and family_id = public.current_family_id()
      and personal_work_mode = 'together' for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if p_action is null or p_action not in ('join', 'finish', 'leave') then raise exception 'invalid_team_action'; end if;

  select finished_at into v_finished_at from public.task_participants where assignment_id = a.id and member_id = v_me;
  if a.status = 'approved' and p_action = 'finish' and v_finished_at is not null then
    select coins, xp into v_coins, v_xp from public.ledger
      where idempotency_key = public.task_award_key('team-award:' || a.id::text || ':' || v_me::text,a.award_round);
    return jsonb_build_object('id', a.id, 'status', a.status, 'coins', coalesce(v_coins, 0), 'xp', coalesce(v_xp, 0));
  end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if p_action = 'join' then
    insert into public.task_participants(assignment_id, member_id) values (a.id, v_me) on conflict (assignment_id,member_id) do update set assigned_only=false;
    return jsonb_build_object('id', a.id, 'status', a.status, 'mine', true);
  elsif p_action = 'leave' then
    if v_finished_at is not null then raise exception 'team_part_already_done'; end if;
    delete from public.task_participants where assignment_id = a.id and member_id = v_me;
    update public.assignments set assignee_id=null where id=a.id and assignee_id=v_me;
  else
    if a.due_date > (select (now() at time zone timezone)::date from public.families where id = a.family_id)
    then raise exception 'task_future'; end if;
    update public.task_participants set finished_at = coalesce(finished_at, now())
      where assignment_id = a.id and member_id = v_me;
    if not found then raise exception 'team_join_first'; end if;
  end if;

  perform public.finish_together_task(a.id, v_me);
  select status into a.status from public.assignments where id = a.id;
  select coins, xp into v_coins, v_xp from public.ledger
    where idempotency_key = public.task_award_key('team-award:' || a.id::text || ':' || v_me::text,a.award_round);
  return jsonb_build_object('id', a.id, 'status', a.status, 'coins', coalesce(v_coins, 0), 'xp', coalesce(v_xp, 0));
end;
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
    join public.assignments a on a.id = p_id
    where l.idempotency_key = public.task_award_key('team-award:' || a.id::text || ':' || l.member_id::text,a.award_round)
      and l.family_id = p_family and l.ref_id = p_id and l.ref_type = 'team_task' and l.kind = 'award'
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
    where idempotency_key = public.task_award_key('assign:' || a.id::text,a.award_round) and kind = 'award'
      and family_id = a.family_id and member_id = a.assignee_id;
    v_before := greatest(coalesce(original.coins, 0), 0);
    select * into v_helper_award from public.ledger
      where idempotency_key = public.task_award_key('help-award:' || a.id::text,a.award_round) and family_id = a.family_id;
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

create or replace function public.return_assignment(p_id uuid,p_destination text,p_status text)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  a public.assignments;
  v_actor uuid := public.current_member_id();
  v_owner boolean := public.can_cancel_tasks();
  v_day date;
  v_assignee uuid;
  v_pool boolean := p_destination='pool';
  v_old_awards public.ledger[];
  v_entry public.ledger;
  v_taken integer;
  v_reversed integer := 0;
  v_result jsonb;
begin
  if v_actor is null then raise exception 'not_member'; end if;
  if p_destination is null or p_destination not in ('work','pool') then raise exception 'invalid_destination'; end if;
  select * into a from public.assignments
  where id=p_id and family_id=public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status is distinct from p_status or a.status not in ('pending','submitted','rejected','approved') then
    raise exception 'task_return_changed';
  end if;
  if a.status='approved' and not v_owner then raise exception 'forbidden'; end if;
  if not v_owner and a.status='submitted' and a.assignee_id is distinct from v_actor then
    raise exception 'forbidden';
  end if;
  if not v_owner and a.status<>'submitted' and a.assignee_id is distinct from v_actor
    and a.created_by is distinct from v_actor and not exists (
      select 1 from public.task_participants where assignment_id=a.id and member_id=v_actor)
  then raise exception 'forbidden'; end if;
  if v_pool and exists(select 1 from public.economy_help where assignment_id=a.id and status in ('open','accepted'))
  then raise exception 'help_already_open'; end if;

  select (now() at time zone timezone)::date into v_day from public.families where id=a.family_id;
  if a.personal_work_mode='together' and a.status='pending' and not v_pool then
    update public.task_participants set finished_at=null
    where assignment_id=a.id and member_id=v_actor and finished_at is not null;
    if not found then raise exception 'task_return_changed'; end if;
    perform public.queue_family_action(a.family_id,v_actor,'task-return-part:' || a.id,'вернул свою часть дела «' || a.title || '» в работу','./#/today','task',array[v_actor]);
    return jsonb_build_object('id',a.id,'status','pending','pool',false,'coins_reversed',0);
  end if;

  if a.personal_work_mode='together' and v_pool and not v_owner and exists (
    select 1 from public.task_participants where assignment_id=a.id and member_id<>v_actor
  ) then raise exception 'task_return_team_active'; end if;

  if a.status='approved' then
    select coalesce(array_agg(l order by l.member_id,l.id),array[]::public.ledger[]) into v_old_awards
    from public.ledger l
    where l.family_id=a.family_id and l.ref_id=a.id and l.kind='award' and l.coins>0
      and case l.ref_type
        when 'assignment' then l.idempotency_key=public.task_award_key('assign:' || a.id::text,a.award_round)
        when 'task_help' then l.idempotency_key=public.task_award_key('help-award:' || a.id::text,a.award_round)
        when 'team_task' then l.idempotency_key=public.task_award_key('team-award:' || a.id::text || ':' || l.member_id::text,a.award_round)
        else false end;
    perform id from public.members where id in (select member_id from unnest(v_old_awards)) order by id for update;
    foreach v_entry in array v_old_awards loop
      select least(coins,v_entry.coins) into v_taken from public.members where id=v_entry.member_id;
      insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
      values(a.family_id,v_entry.member_id,-v_taken,0,'adjust',v_entry.ref_type,a.id,
        'Возврат дела: ' || a.title,'reopen:' || v_entry.id::text,v_actor);
      if v_taken>0 then
        update public.members set coins=coins-v_taken where id=v_entry.member_id;
      end if;
      v_reversed := v_reversed + v_taken;
    end loop;
  end if;

  if a.personal_work_mode='together' then
    if v_pool then
      delete from public.task_participants where assignment_id=a.id;
    else
      update public.task_participants set finished_at=null where assignment_id=a.id;
    end if;
  elsif not v_pool then
    v_assignee := coalesce(a.assignee_id,v_actor);
  end if;

  update public.assignments set status='pending',
    assignee_id=case when v_pool then null when a.personal_work_mode='together' then a.assignee_id else v_assignee end,
    due_date=case when a.template_id is null and v_pool then null
      when a.template_id is null and a.due_date < v_day then v_day else a.due_date end,
    due_at=case when (a.template_id is null and v_pool) or a.due_at<now() then null else a.due_at end,
    submitted_at=null,decided_at=null,decided_by=null,coins_awarded=0,xp_awarded=0,
    award_round=a.award_round + case when a.status='approved' then 1 else 0 end
  where id=a.id;

  perform public.push_feed(a.family_id,'task_released',v_actor,a.assignee_id,
    jsonb_build_object('assignment',a.id,'title',a.title,'destination',p_destination,'coins_reversed',v_reversed));
  if a.status <> 'pending' or a.assignee_id is null or not v_pool then
    perform public.queue_family_action(a.family_id,v_actor,'task-return:' || a.id,
      'вернул дело «' || a.title || '» ' || case when v_pool then 'в общий список' else 'в работу' end,
      './#/today','task',array[a.assignee_id,v_actor]);
  end if;
  v_result := jsonb_build_object('id',a.id,'status','pending','pool',v_pool,'coins_reversed',v_reversed);
  return v_result;
end;
$$;

revoke all on function public.return_assignment(uuid,text,text) from public,anon;
grant execute on function public.return_assignment(uuid,text,text) to authenticated;
