-- Ранние ручные доплаты относятся только к исходному циклу закрытия дела.
create or replace function public.task_award_coins(p_award_id bigint,p_original integer)
returns integer language sql stable set search_path=public
as $$
  select coalesce(p_original,0)
    + coalesce((select sum(c.coins) from public.ledger c
      where c.ref_type='task_price' and c.idempotency_key like 'task-price:%:' || p_award_id::text),0)::integer
    + coalesce((
      select sum(c.coins) from public.ledger a join public.ledger c
        on c.family_id=a.family_id and c.member_id=a.member_id and c.ref_id=a.ref_id
      where a.id=p_award_id and a.kind='award' and a.ref_type='assignment'
        and a.idempotency_key='assign:' || a.ref_id
        and c.kind='adjust' and c.ref_type='assignment'
        and c.idempotency_key like 'papa-price-correction:' || a.ref_id || ':%'
    ),0)::integer;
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
    where l.family_id=a.family_id and l.ref_id=a.id and l.kind='award'
      and public.task_award_coins(l.id,l.coins)>0
      and case l.ref_type
        when 'assignment' then l.idempotency_key=public.task_award_key('assign:' || a.id::text,a.award_round)
        when 'task_help' then l.idempotency_key=public.task_award_key('help-award:' || a.id::text,a.award_round)
        when 'team_task' then l.idempotency_key=public.task_award_key('team-award:' || a.id::text || ':' || l.member_id::text,a.award_round)
        else false end;
    perform id from public.members where id in (select member_id from unnest(v_old_awards)) order by id for update;
    foreach v_entry in array v_old_awards loop
      select least(coins,public.task_award_coins(v_entry.id,v_entry.coins)) into v_taken from public.members where id=v_entry.member_id;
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
