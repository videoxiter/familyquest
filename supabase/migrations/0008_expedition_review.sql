-- FamilyQuest: returned tasks can be submitted again.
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
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1;
  if not found then return '[]'::jsonb; end if;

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
           a.submitted_at, a.decided_at, c.reason as cancellation_reason,
           case when a.status = 'rejected' then a.note end as review_reason,
           (a.assignee_id is null) as in_pool,
           (a.assignee_id = m.id) as mine,
           case when a.due_at is not null and now() > a.due_at and a.status = 'pending'
                then true else false end as overdue,
           coalesce(a.due_at, a.created_at) as sort_due
    from public.assignments a
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = m.family_id
      and (a.assignee_id = m.id or (a.assignee_id is null and a.status = 'pending'))
      and a.status <> 'skipped'
      and (a.due_date = v_day
           or a.due_date is null
           or (a.due_date < v_day and a.status in ('pending', 'rejected', 'submitted')))
  ) x;

  return v_result;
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
