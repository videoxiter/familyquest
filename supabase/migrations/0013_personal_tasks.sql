-- Личные дела участника. Старые задачи продолжают использовать прежние поля.
alter table public.assignments
  add column if not exists personal_work_mode text
    check (personal_work_mode in ('self', 'help')),
  add column if not exists description text,
  add column if not exists task_image text;

create index if not exists assignments_personal_plan_idx
  on public.assignments (assignee_id, due_date, due_at)
  where personal_work_mode is not null;

create index if not exists assignments_personal_help_idx
  on public.assignments (family_id, due_date)
  where personal_work_mode = 'help' and status in ('pending', 'rejected', 'submitted');

create or replace function public.create_personal_task(
  p_id uuid, p_title text, p_description text, p_category text,
  p_image text, p_mode text, p_date date, p_time time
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
    or char_length(v_description) > 500 or p_date is null or not isfinite(p_date)
    or p_time = '24:00'::time
    or p_mode is null or p_mode not in ('self', 'help')
    or p_category is null or p_category not in
      ('дом', 'кухня', 'мусор', 'уборка', 'питомцы', 'развитие', 'семья', 'бюрократия')
    or p_image is null or p_image not in
      ('home', 'dishes', 'cooking', 'cleaning', 'laundry', 'trash', 'pet', 'book', 'garden', 'family', 'paper')
  then raise exception 'invalid_personal_task'; end if;

  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  v_due_at := (p_date + p_time) at time zone v_zone;

  if p_date >= v_today then
    insert into public.assignments (
      id, family_id, assignee_id, created_by, title, description, category,
      kind, weight, approval, source, due_date, due_at, task_image, personal_work_mode
    ) values (
      p_id, v_family, v_me, v_me, v_title, v_description, p_category,
      'duty', 0, 'auto', 'manual', p_date, v_due_at, p_image, p_mode
    )
    on conflict (id) do nothing
    returning id into v_id;
    if found then return v_id; end if;
  end if;

  select * into v_existing from public.assignments
    where id = p_id and family_id = v_family and created_by = v_me and personal_work_mode is not null;
  if found and v_existing.title = v_title and v_existing.description is not distinct from v_description
    and v_existing.category = p_category and v_existing.task_image = p_image
    and v_existing.personal_work_mode = p_mode and v_existing.due_date = p_date
    and v_existing.due_at is not distinct from v_due_at
  then return v_existing.id; end if;
  if p_date < v_today then raise exception 'personal_task_past_date'; end if;
  raise exception 'personal_task_conflict';
end;
$$;

create or replace function public.my_planned_tasks()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.due_date, t.due_at nulls last, t.id), '[]'::jsonb)
  from (
    select a.id, a.title, a.category, a.description, a.task_image, a.personal_work_mode,
           a.due_date, a.due_at, a.status, c.reason as cancellation_reason
    from public.assignments a
    join public.families f on f.id = a.family_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = public.current_family_id()
      and a.assignee_id = public.current_member_id()
      and a.personal_work_mode is not null
      and a.due_date > (now() at time zone f.timezone)::date
      and a.status in ('pending', 'cancelled')
  ) t;
$$;

create or replace function public.admin_personal_help()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_tasks jsonb;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.due_date, t.due_at nulls last, t.id), '[]'::jsonb)
  into v_tasks
  from (
    select a.id, a.title, a.category, a.weight, a.status, a.approval, a.due_date, a.due_at,
           a.description, a.task_image, a.personal_work_mode, a.coins_awarded,
           m.display_name as assignee_name, coalesce(m.emoji, '📥') as assignee_emoji,
           a.assignee_id is null as in_pool
    from public.assignments a
    left join public.members m on m.id = a.assignee_id
    where a.family_id = v_family and a.personal_work_mode = 'help'
      and a.status in ('pending', 'rejected', 'submitted')
  ) t;
  return v_tasks;
end;
$$;

revoke all on function public.create_personal_task(uuid,text,text,text,text,text,date,time),
  public.my_planned_tasks(), public.admin_personal_help() from public, anon;
grant execute on function public.create_personal_task(uuid,text,text,text,text,text,date,time),
  public.my_planned_tasks(), public.admin_personal_help() to authenticated;


-- Дополняем существующие списки, сохраняя формат прежних задач.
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
           a.submitted_at, a.decided_at, a.description, a.task_image, a.personal_work_mode,
           c.reason as cancellation_reason,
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
    select a.id, a.title, a.category, a.weight, a.status, a.due_at, a.approval, a.due_date,
           a.description, a.task_image, a.personal_work_mode,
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

-- Личное дело открывается в назначенный день и остаётся за автором.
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
