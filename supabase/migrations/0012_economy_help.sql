-- FamilyQuest · Красная кнопка и использование месячных прав.
create or replace function public.economy_help_board()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_me uuid := public.current_member_id(); v_family uuid := public.current_family_id();
begin
  return jsonb_build_object(
    'enabled', exists (select 1 from public.family_economy e
      join public.families f on f.id = e.family_id
      where e.family_id = v_family and e.starts_on <= (now() at time zone f.timezone)::date),
    'day', (select jsonb_build_object(
      'planned',count(a.id),'done',count(a.id) filter (where a.status = 'approved'
        and coalesce(a.submitted_at,a.decided_at) <= public.economy_task_due(a.due_date,a.due_at,f.timezone)),
      'waiting',count(a.id) filter (where a.status = 'submitted' and
        a.submitted_at <= public.economy_task_due(a.due_date,a.due_at,f.timezone)))
      from public.families f left join public.assignments a on a.family_id = f.id
        and a.economy_daily and a.status <> 'cancelled' and a.due_date = (now() at time zone f.timezone)::date
      where f.id = v_family),
    'vouchers', (select count(*) from public.redemptions r where r.member_id = v_me
      and r.reward_special = 'help' and r.used_at is null and r.status in ('pending','approved','delivered')),
    'waivers', (select count(*) from public.redemptions r where r.member_id = v_me
      and r.reward_special = 'waiver' and r.used_at is null and r.status in ('pending','approved','delivered')),
    'requests', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
      select h.assignment_id, h.requester_id, h.helper_id, h.reason, h.status, h.charged,
        h.balance_before,h.balance_after,h.created_at,h.accepted_at,h.refunded_at,
        h.voucher_id is not null as uses_voucher, a.title, a.status as task_status,
        owner.display_name as requester_name, helper.display_name as helper_name
      from public.economy_help h join public.assignments a on a.id = h.assignment_id
      join public.members owner on owner.id = h.requester_id
      left join public.members helper on helper.id = h.helper_id
      where h.family_id = v_family and (
        (h.status in ('open','accepted') and a.status in ('pending','rejected','submitted'))
        or h.requester_id = v_me or h.helper_id = v_me or public.can_cancel_tasks()
      )
      order by h.created_at desc limit 40
    ) x),'[]'::jsonb)
  );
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

create or replace function public.accept_economy_help(p_assignment uuid)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  h public.economy_help;
  v_me uuid := public.current_member_id();
  v_balance integer;
  v_fee integer := 0;
begin
  if v_me is null then raise exception 'not_member'; end if;
  select * into a from public.assignments where id = p_assignment and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  select * into h from public.economy_help where assignment_id = p_assignment for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if v_me = h.requester_id then raise exception 'forbidden'; end if;
  if h.status = 'accepted' and h.helper_id = v_me then return h.charged; end if;
  if h.status <> 'open' or a.status not in ('pending','rejected')
    or a.assignee_id is distinct from h.requester_id then raise exception 'help_unavailable'; end if;

  select coins into v_balance from public.members where id = h.requester_id for update;
  if h.voucher_id is not null then
    update public.redemptions set used_at = now()
    where id = h.voucher_id and used_at is null and member_id = h.requester_id and reward_special = 'help'
      and status in ('pending','approved','delivered');
    if not found then raise exception 'voucher_unavailable'; end if;
  else
    v_fee := ((v_balance::bigint + 1) / 2)::integer;
  end if;

  if v_fee > 0 then
    insert into public.ledger (family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
    values (a.family_id,h.requester_id,-v_fee,0,'adjust','task_help',a.id,'Красная кнопка: ' || a.title,
      'red-help:' || a.id::text,v_me);
    update public.members set coins = coins - v_fee where id = h.requester_id;
  end if;
  update public.economy_help set status = 'accepted', helper_id = v_me, accepted_at = now(),
    balance_before = v_balance, balance_after = v_balance - v_fee, charged = v_fee
  where assignment_id = a.id;
  return v_fee;
end;
$$;

create or replace function public.close_economy_help(p_assignment uuid,p_refund boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  h public.economy_help;
  v_me uuid := public.current_member_id();
begin
  if v_me is null or p_refund is null then raise exception 'forbidden'; end if;
  select * into a from public.assignments where id = p_assignment and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  select * into h from public.economy_help where assignment_id = a.id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if not p_refund then
    if v_me <> h.requester_id and not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
    if h.status = 'closed' then return; end if;
    if h.status <> 'open' then raise exception 'help_unavailable'; end if;
    update public.economy_help set status = 'closed' where assignment_id = a.id;
    return;
  end if;

  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  if h.status = 'refunded' then return; end if;
  if h.status <> 'accepted' or a.status = 'approved' then raise exception 'help_unavailable'; end if;
  perform id from public.members where id = h.requester_id for update;
  if h.charged > 0 then
    insert into public.ledger (family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
    values (a.family_id,h.requester_id,h.charged,0,'adjust','task_help',a.id,'Возврат за помощь: ' || a.title,
      'red-refund:' || a.id::text,v_me);
    update public.members set coins = coins + h.charged where id = h.requester_id;
  end if;
  if h.voucher_id is not null then update public.redemptions set used_at = null where id = h.voucher_id; end if;
  update public.economy_help set status = 'refunded', refunded_by = v_me, refunded_at = now()
  where assignment_id = a.id;
end;
$$;

create or replace function public.apply_economy_waiver(p_assignment uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare a public.assignments; v_voucher uuid;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  select * into a from public.assignments
  where id = p_assignment and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status = 'cancelled' and exists (
    select 1 from public.assignment_cancellations c
    where c.assignment_id = a.id and c.reason = 'Месячный приз: освобождение от задачи'
  ) then return; end if;
  if a.status not in ('pending','rejected') or a.assignee_id is null
    or exists (select 1 from public.economy_help h where h.assignment_id = a.id and h.status = 'accepted')
  then raise exception 'not_pending'; end if;
  select id into v_voucher from public.redemptions
  where member_id = a.assignee_id and reward_special = 'waiver' and used_at is null
    and status in ('pending','approved','delivered')
  order by created_at,id limit 1 for update;
  if not found then raise exception 'voucher_unavailable'; end if;
  perform public.cancel_assignment(a.id,'Месячный приз: освобождение от задачи');
  update public.redemptions set used_at = now(), status = 'delivered',
    decided_by = public.current_member_id(), decided_at = now() where id = v_voucher;
end;
$$;

revoke execute on function public.economy_help_board(),public.request_economy_help(uuid,text,boolean),
  public.accept_economy_help(uuid),public.close_economy_help(uuid,boolean),public.apply_economy_waiver(uuid)
  from public, anon;
grant execute on function public.economy_help_board(),public.request_economy_help(uuid,text,boolean),
  public.accept_economy_help(uuid),public.close_economy_help(uuid,boolean),public.apply_economy_waiver(uuid)
  to authenticated;


create or replace function public.admin_tasks_on(p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_today date;
  v_tasks jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select (now() at time zone timezone)::date into v_today
  from public.families where id = v_family;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.due_at nulls last, t.title, t.id), '[]'::jsonb)
    into v_tasks
  from (
    select a.id, a.title, a.category, a.weight, a.status, a.due_at, a.approval,
           m.display_name as assignee_name, coalesce(m.emoji, '📥') as assignee_emoji,
           a.assignee_id is null as in_pool, a.coins_awarded,
           exists (select 1 from public.redemptions r where r.member_id = a.assignee_id
             and r.reward_special = 'waiver' and r.used_at is null
             and r.status in ('pending','approved','delivered')) as has_waiver
    from public.assignments a
    left join public.members m on m.id = a.assignee_id
    where a.family_id = v_family
      and (a.due_date = coalesce(p_date, v_today) or (a.due_date is null and coalesce(p_date, v_today) = v_today))
  ) t;
  return v_tasks;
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
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;

  select * into a from public.assignments
  where id = p_id and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;

  select * into cancellation from public.assignment_cancellations where assignment_id = p_id;
  if found then return to_jsonb(cancellation); end if;

  if char_length(v_reason) not between 1 and 500 then raise exception 'cancellation_reason_required'; end if;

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

  update public.assignments set status = 'cancelled', decided_at = now(), decided_by = v_actor
  where id = a.id;
  insert into public.assignment_cancellations (
    assignment_id, family_id, member_id, cancelled_by, title, reason,
    award_entry_id, coins_awarded, coins_reversed, balance_after
  )
  values (
    a.id, a.family_id, a.assignee_id, v_actor, a.title, v_reason,
    original.id, v_before, v_reversed, v_balance
  )
  returning * into cancellation;

  return to_jsonb(cancellation);
end;
$$;


create or replace function public.admin_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'catalog', coalesce((select jsonb_agg(to_jsonb(r) order by r.title, r.id)
      from public.rewards r where r.family_id = v_family), '[]'::jsonb),
    'pending', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at)
      from (
        select d.id, d.created_at, d.coins_spent, coalesce(d.reward_title, r.title) as title, m.display_name, d.reward_special
        from public.redemptions d
        join public.rewards r on r.id = d.reward_id
        join public.members m on m.id = d.member_id and m.family_id = r.family_id
        where r.family_id = v_family and d.status in ('pending', 'approved')
          and d.reward_special is distinct from 'waiver'
          and (d.reward_special is distinct from 'help' or d.used_at is null)
      ) x), '[]'::jsonb)
  );
end;
$$;

create or replace function public.deliver_redemption(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_redemption public.redemptions;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select d.* into v_redemption from public.redemptions d
    join public.rewards r on r.id = d.reward_id
    where d.id = p_id and r.family_id = public.current_family_id()
    for update of d;
  if not found then raise exception 'reward_not_found'; end if;
  if v_redemption.status = 'delivered' then return; end if;
  if v_redemption.reward_special = 'waiver' then raise exception 'voucher_unavailable'; end if;
  if v_redemption.status not in ('pending', 'approved') then raise exception 'bad_gift_state'; end if;
  update public.redemptions set status = 'delivered', decided_by = public.current_member_id(),
    decided_at = now(),
    used_at = case when v_redemption.reward_special = 'help' then coalesce(used_at,now()) else used_at end where id = p_id;
end;
$$;

create or replace function public.perfect_gift_month(p_family uuid, p_member uuid, p_start date)
returns boolean
language sql
stable
set search_path = public
as $$
  select count(*) > 0 and coalesce(bool_and(
    a.status = 'approved'
    and coalesce(a.submitted_at, a.decided_at) is not null
    and coalesce(a.submitted_at, a.decided_at) <= coalesce(
      a.due_at, (a.due_date + time '23:59:59.999999') at time zone f.timezone
    )
  ), false)
  from public.assignments a
  join public.families f on f.id = a.family_id
  left join public.family_economy e on e.family_id = a.family_id
  where a.family_id = p_family and a.assignee_id = p_member and (
      (a.kind = 'duty' and a.source = 'template' and (e.starts_on is null or a.due_date < e.starts_on))
      or a.economy_daily
    ) and a.status <> 'cancelled'
    and a.due_date >= p_start and a.due_date < p_start + interval '1 month';
$$;
