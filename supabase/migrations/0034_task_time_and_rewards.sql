-- Длительность хранится отдельно от фактического начисления.
alter table public.task_templates add column if not exists duration_minutes integer
  check (duration_minutes between 1 and 480);
alter table public.assignments add column if not exists duration_minutes integer
  check (duration_minutes between 1 and 480);

create or replace function public.coins_for_task_minutes(p_minutes integer)
returns integer language plpgsql immutable set search_path = public
as $$
begin
  if p_minutes is null or p_minutes not between 1 and 480 then
    raise exception 'invalid_task_duration';
  end if;
  return greatest(1, round(p_minutes * 4.0 / 30)::integer);
end;
$$;
revoke all on function public.coins_for_task_minutes(integer) from public, anon, authenticated;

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
                                  created_by, kind, weight, approval, due_date, due_at, source, economy_daily, duration_minutes)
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
         'template', t.economy_daily, t.duration_minutes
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
    select a.id, a.title, a.duration_minutes, a.category, a.kind, a.weight, a.approval, a.status,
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
    select a.id, a.title, a.duration_minutes, a.category, a.description, a.task_image, a.personal_work_mode,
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

create or replace function public.my_together_tasks()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by (t.status <> 'pending'), t.due_date, t.id), '[]'::jsonb)
  from (
    select a.id, a.title, a.duration_minutes, a.description, a.category, a.task_image, a.weight, a.status,
           a.due_date, a.due_at, a.assignee_id, m.display_name as assignee_name,
           a.created_by = public.current_member_id() and a.status = 'pending' as can_edit,
           c.reason as cancellation_reason,
           coalesce((
             select jsonb_agg(jsonb_build_object('id', p.member_id, 'name', member.display_name,
               'finished', p.finished_at is not null) order by p.joined_at, p.member_id)
             from public.task_participants p join public.members member on member.id = p.member_id
             where p.assignment_id = a.id and member.deleted_at is null
           ), '[]'::jsonb) as participants
    from public.assignments a
    join public.families f on f.id = a.family_id
    left join public.members m on m.id = a.assignee_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = public.current_family_id() and a.personal_work_mode = 'together'
      and (a.status = 'pending'
        or (a.status in ('approved', 'cancelled') and (
          a.due_date >= (now() at time zone f.timezone)::date
          or (a.decided_at at time zone f.timezone)::date >= (now() at time zone f.timezone)::date
        )))
  ) t;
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
    select a.id, a.title, a.duration_minutes, a.category, a.weight, a.status, a.due_at, a.approval, a.due_date,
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
    select a.id, a.title, a.duration_minutes, a.category, a.weight, a.status, a.due_at, a.submitted_at, a.personal_work_mode, a.task_image, a.description,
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
    select a.id, a.title, a.duration_minutes, a.category, a.weight, a.status, a.due_at, a.approval,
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
        select id, title, due_time, base_weight, duration_minutes, approval, assignee_id, active, economy_daily
        from public.task_templates
        where family_id = v_family and recurrence='daily' and (economy_daily or id not between
          '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid)
      ) x
    ), '[]'::jsonb));
end;
$$;

create or replace function public.save_timed_daily_rule(
  p_id uuid, p_title text, p_due time, p_duration integer, p_approval text,
  p_assignee uuid, p_active boolean
)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if coalesce(char_length(btrim(p_title)), 0) not between 1 and 100
    or (p_due is null and exists (select 1 from public.task_templates where id=p_id and family_id=v_family and economy_daily))
    or p_approval is null or p_approval not in ('auto','review') or p_active is null
    or (p_assignee is not null and not exists (
      select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
    )) then raise exception 'bad_daily_rule'; end if;
  update public.task_templates set title = btrim(p_title), due_time = p_due, kind = 'quest', base_weight = public.coins_for_task_minutes(p_duration), duration_minutes = p_duration,
    approval = p_approval, assignee_id = p_assignee, active = p_active
  where id = p_id and family_id = v_family and recurrence='daily' and (economy_daily or id not between
    '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid);
  if not found then raise exception 'assignment_not_found'; end if;
end;
$$;

create or replace function public.create_timed_family_task(
  p_id uuid, p_title text, p_description text, p_category text, p_image text,
  p_mode text, p_date date, p_time time, p_assignee uuid, p_duration integer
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
  v_weight integer := public.coins_for_task_minutes(p_duration);
begin
  if v_me is null or v_family is null then raise exception 'not_member'; end if;
  if p_id is null or char_length(v_title) not between 1 and 100
    or char_length(v_description) > 500 or p_date is null or not isfinite(p_date) or p_time = '24:00'::time
    or p_mode is null or p_mode not in ('self', 'together')
    or p_category is null or p_category not in
      ('дом', 'кухня', 'мусор', 'уборка', 'питомцы', 'развитие', 'семья', 'бюрократия', 'участок', 'магазин')
    or p_image is null or p_image not in
      ('home', 'dishes', 'cooking', 'cleaning', 'laundry', 'trash', 'pet', 'book', 'garden', 'family', 'paper', 'yard', 'shop')
  then raise exception 'invalid_personal_task'; end if;
  if p_assignee is not null and not exists (
    select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
  ) then raise exception 'invalid_task_assignee'; end if;

  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  v_due_at := (p_date + p_time) at time zone v_zone;
  if p_date >= v_today then
    insert into public.assignments (
      id, family_id, assignee_id, created_by, title, description, category,
      kind, weight, approval, source, due_date, due_at, task_image, personal_work_mode, duration_minutes
    ) values (
      p_id, v_family, p_assignee, v_me, v_title, v_description, p_category,
      'quest', v_weight,
      case when p_mode = 'self' then 'review' else 'auto' end, 'manual',
      p_date, v_due_at, p_image, p_mode, p_duration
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
    and v_existing.assignee_id is not distinct from p_assignee and v_existing.duration_minutes = p_duration
  then return v_existing.id; end if;
  if p_date < v_today then raise exception 'personal_task_past_date'; end if;
  raise exception 'personal_task_conflict';
end;
$$;

create or replace function public.create_timed_assignment(
  p_title text,
  p_assignee uuid,
  p_duration integer,
  p_category text,
  p_due_at timestamptz,
  p_approval text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_tz text;
  v_id uuid;
  v_weight integer := public.coins_for_task_minutes(p_duration);
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  if p_assignee is not null and not exists(select 1 from public.members
    where id=p_assignee and family_id=v_family and deleted_at is null)
  then raise exception 'invalid_task_assignee'; end if;
  select timezone into v_tz from public.families where id = v_family;

  insert into public.assignments (family_id, title, category, assignee_id, created_by,
                                  kind, weight, approval, due_date, due_at, source, duration_minutes)
  values (
    v_family,
    coalesce(nullif(btrim(p_title), ''), 'Задача'),
    coalesce(nullif(btrim(p_category), ''), 'дом'),
    p_assignee,
    public.current_member_id(),
    'quest',
    v_weight,
    case when p_approval = 'review' then 'review' else 'auto' end,
    case when p_due_at is null then null
         else (p_due_at at time zone v_tz)::date end,
    p_due_at,
    'manual', p_duration
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.create_timed_template(
  p_title text,p_category text,p_recurrence text,p_weekdays smallint[],
  p_due time,p_approval text,p_assignee uuid,p_duration integer
)
returns void language plpgsql security definer set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if coalesce(char_length(btrim(p_title)),0) not between 1 and 100
    or p_recurrence is null or p_recurrence not in ('daily','weekly','monthly')
    or p_approval is null or p_approval not in ('auto','review')
    or (p_assignee is not null and not exists (
      select 1 from public.members where id=p_assignee and family_id=v_family and deleted_at is null
    )) then raise exception 'bad_daily_rule'; end if;
  insert into public.task_templates(
    family_id,assignee_id,created_by,title,category,kind,base_weight,
    recurrence,weekdays,due_time,approval,duration_minutes
  )
  values(v_family,p_assignee,public.current_member_id(),btrim(p_title),p_category,'quest',
    public.coins_for_task_minutes(p_duration),p_recurrence,p_weekdays,p_due,p_approval,p_duration);
end;
$$;

create or replace function public.update_timed_task_details(
  p_id uuid,p_title text,p_description text,p_category text,p_image text,
  p_date date,p_time time,p_assignee uuid,p_duration integer
)
returns void language plpgsql security definer set search_path = public
as $$
declare a public.assignments; v_weight integer;
begin
  select * into a from public.assignments where id=p_id and family_id=public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  v_weight := a.weight;
  if p_duration is distinct from a.duration_minutes then
    if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
    if a.status not in ('pending','rejected','submitted') then raise exception 'completed_task_reward_locked'; end if;
    if exists (select 1 from public.task_participants where assignment_id=a.id and finished_at is not null)
    then raise exception 'team_reward_locked'; end if;
    v_weight := public.coins_for_task_minutes(p_duration);
  end if;
  perform public.update_family_task_details(p_id,p_title,p_description,p_category,p_image,
    p_date,p_time,p_assignee,v_weight);
  update public.assignments set duration_minutes=p_duration where id=a.id and duration_minutes is distinct from p_duration;
end;
$$;

create or replace function public.set_together_duration(p_id uuid,p_duration integer)
returns void language plpgsql security definer set search_path = public
as $$
declare a public.assignments;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  select * into a from public.assignments where id=p_id and family_id=public.current_family_id()
    and personal_work_mode='together' for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if p_duration is not distinct from a.duration_minutes then return; end if;
  if exists (select 1 from public.task_participants where assignment_id=a.id and finished_at is not null)
  then raise exception 'team_reward_locked'; end if;
  perform public.set_together_reward(p_id,public.coins_for_task_minutes(p_duration));
  update public.assignments set duration_minutes=p_duration where id=a.id;
end;
$$;

revoke all on function public.save_timed_daily_rule(uuid,text,time,integer,text,uuid,boolean),
  public.create_timed_family_task(uuid,text,text,text,text,text,date,time,uuid,integer),
  public.create_timed_assignment(text,uuid,integer,text,timestamptz,text),
  public.create_timed_template(text,text,text,smallint[],time,text,uuid,integer),
  public.update_timed_task_details(uuid,text,text,text,text,date,time,uuid,integer),
  public.set_together_duration(uuid,integer) from public, anon;
grant execute on function public.save_timed_daily_rule(uuid,text,time,integer,text,uuid,boolean),
  public.create_timed_family_task(uuid,text,text,text,text,text,date,time,uuid,integer),
  public.create_timed_assignment(text,uuid,integer,text,timestamptz,text),
  public.create_timed_template(text,text,text,smallint[],time,text,uuid,integer),
  public.update_timed_task_details(uuid,text,text,text,text,date,time,uuid,integer),
  public.set_together_duration(uuid,integer) to authenticated;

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
    if a.economy_daily or a.duration_minutes is not null then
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
      if not a.economy_daily and a.duration_minutes is null and v_today >= v_start then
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

-- Пороги оформления выражены в накопленном опыте и независимы от карты уровней.
alter table public.level_style_catalog add column if not exists xp_required integer
  check (xp_required >= 0);
update public.level_style_catalog c set xp_required=v.xp
from (values
  ('flag_first',40),('camp_lantern',60),('frame_copper',100),('flag_pine',140),
  ('frame_jade',210),('camp_aurora',260),('flag_compass',320),('frame_sapphire',400),
  ('frame_silver',520),('camp_stars',580),('flag_captain',680),('frame_gold',800)
) v(code,xp) where c.code=v.code and c.xp_required is null;

create or replace function public.effective_level_style(p_member uuid)
returns jsonb language sql stable set search_path = public
as $$
  select coalesce(jsonb_object_agg(s.kind,s.code), '{}'::jsonb)
  from public.member_level_style s
  join public.level_style_catalog c on c.code=s.code and c.kind=s.kind
  join public.members m on m.id=s.member_id
  where s.member_id=p_member and m.deleted_at is null and m.xp_total>=c.xp_required;
$$;

create or replace function public.my_level_style()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'selected', public.effective_level_style(m.id),
    'catalog', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'code',c.code,'kind',c.kind,'title',c.title,'xp_required',c.xp_required
      ) order by c.xp_required,c.code),'[]'::jsonb)
      from public.level_style_catalog c
    )
  )
  from public.members m where m.id=public.current_member_id();
$$;

create or replace function public.set_my_level_style(p_kind text, p_code text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare m public.members;
begin
  select * into m from public.members where id=public.current_member_id() for update;
  if not found or m.deleted_at is not null then raise exception 'Сначала войди в игру'; end if;
  if p_kind is null or p_kind not in ('camp','frame','flag') then
    raise exception 'Выбери категорию оформления';
  end if;
  if p_code is null then
    delete from public.member_level_style where member_id=m.id and kind=p_kind;
  else
    if not exists (
      select 1 from public.level_style_catalog c
      where c.code=p_code and c.kind=p_kind and c.xp_required<=m.xp_total
    ) then raise exception 'Это оформление ещё не открыто или находится в другой категории'; end if;
    insert into public.member_level_style(member_id,kind,code) values(m.id,p_kind,p_code)
    on conflict(member_id,kind) do update set code=excluded.code;
  end if;
  return public.effective_level_style(m.id);
end;
$$;

-- Обычные призы открыты по балансу. Семейные права по-прежнему действуют по периодам.
-- Цена из действующего каталога меняется только у аквапарка.
with updated_family as (
  update public.families set settings=settings||'{"task_time_rewards_v1":true}'::jsonb
  where id='11111111-1111-1111-1111-111111111111' and not (settings ? 'task_time_rewards_v1')
  returning id
)
update public.rewards r set period_type=null,
  price_coins=case when r.id='92000000-0000-4000-8000-000000000016' then 500 else r.price_coins end
from updated_family f where r.family_id=f.id
  and r.special is distinct from 'waiver' and r.special is distinct from 'help';

create or replace function public.my_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_me uuid := public.current_member_id();
  v_result jsonb;
  m public.members;
  v_today date;
  v_start date;
begin
  if v_family is null then return '{"rewards": [], "redemptions": []}'::jsonb; end if;

  select * into m from public.members where id = v_me;
  select (now() at time zone f.timezone)::date, e.starts_on into v_today,v_start
  from public.families f left join public.family_economy e on e.family_id = f.id where f.id = v_family;
  select jsonb_build_object(
    'starts_on',v_start,
    'periods',case when v_start is null then '[]'::jsonb else jsonb_build_array(
      public.reward_period_progress(v_me,'week'), public.reward_period_progress(v_me,'month'),
      public.reward_period_progress(v_me,'quarter'), public.reward_period_progress(v_me,'year')) end,
    'rewards', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.price_coins)
      from (
        select rw.id, rw.title, rw.description, rw.tier, rw.price_coins, rw.stock, rw.illustration, rw.period_type
        from public.rewards rw
        where rw.family_id = v_family and rw.active and public.period_reward_visible(rw,m,v_today)
          and (rw.period_type is null or v_today >= v_start)
          and (rw.stock is null or rw.stock > 0)
      ) r), '[]'::jsonb),
    'redemptions', coalesce((
      select jsonb_agg(to_jsonb(rd) order by rd.created_at desc)
      from (
        select rp.id, rp.status, rp.coins_spent, rp.created_at, rp.period_type,
               rp.period_start, rp.reward_special, rp.used_at,
               rp.member_id=v_me and rp.recipient_id is null and rp.status in ('pending','approved')
                 and rp.used_at is null and coalesce(rp.reward_special,'none')='none' and coalesce(rw.special,'none')='none'
                 and rw.audience_member is null as can_gift,
               case when rp.recipient_id=v_me then 'in' when rp.recipient_id is not null then 'out' end as gift_direction,
               gift_member.display_name as gift_name,
               coalesce(rp.reward_title, rw.title) as title,
               coalesce(rp.reward_illustration, rw.illustration) as illustration
        from public.redemptions rp
        join public.rewards rw on rw.id = rp.reward_id
        left join public.members gift_member
          on gift_member.id=case when rp.recipient_id=v_me then rp.member_id else rp.recipient_id end
        where rp.member_id = v_me or rp.recipient_id = v_me
      ) rd), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

create or replace function public.redeem_reward(p_reward_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.rewards;
  m public.members;
  v_today date;
  v_start date;
  v_progress jsonb;
  v_redemption uuid;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1 for update;
  if not found then raise exception 'not_member'; end if;

  select * into r from public.rewards where id = p_reward_id and active for update;
  if not found then raise exception 'reward_not_found'; end if;
  if r.family_id <> m.family_id then raise exception 'forbidden'; end if;
  select (now() at time zone f.timezone)::date, e.starts_on into v_today, v_start
    from public.families f left join public.family_economy e on e.family_id = f.id where f.id = m.family_id;
  if not public.period_reward_visible(r,m,v_today) then raise exception 'forbidden'; end if;
  if r.period_type is not null then
    v_progress := public.reward_period_progress(m.id,r.period_type);
    if coalesce((v_progress ->> 'used')::boolean,false) then raise exception 'reward_period_used'; end if;
    if not coalesce((v_progress ->> 'eligible')::boolean,false) then raise exception 'reward_period_locked'; end if;
  end if;
  if public.settle_member_economy_bonus(m.id) > 0 then
    select coins into m.coins from public.members where id = m.id;
  end if;
  if r.price_coins > m.coins then raise exception 'not_enough_coins'; end if;
  if r.stock is not null and r.stock <= 0 then raise exception 'out_of_stock'; end if;

  insert into public.redemptions (member_id, reward_id, coins_spent, reward_title, reward_illustration,
    period_type, period_start, reward_special)
  values (m.id,r.id,r.price_coins,r.title,r.illustration,r.period_type,
    nullif(v_progress ->> 'start','')::date,r.special)
  returning id into v_redemption;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (r.family_id, m.id, -r.price_coins, 0, 'reward', 'redemption', v_redemption,
          r.title, 'redeem:' || v_redemption::text, m.id);

  update public.members set coins = coins - r.price_coins where id = m.id;
  if r.stock is not null then
    update public.rewards set stock = stock - 1 where id = r.id;
  end if;

  perform public.push_feed(r.family_id, 'reward_redeemed', m.id, m.id,
    jsonb_build_object('reward', r.title, 'coins', r.price_coins, 'redemption', v_redemption));

  return jsonb_build_object('redemption_id', v_redemption, 'coins_spent', r.price_coins);
end;
$$;

create or replace function public.record_alyosha_grade(
  p_grade integer, p_day date, p_subject text, p_work text
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_actor uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_member uuid;
  v_today date;
  v_subject text := regexp_replace(btrim(coalesce(p_subject,'')),'[[:space:]]+',' ','g');
  v_work text := regexp_replace(btrim(coalesce(p_work,'')),'[[:space:]]+',' ','g');
  v_key text;
  v_note text;
  v_coins integer;
  v_xp integer;
begin
  if v_actor is null or v_family is null then raise exception 'not_member'; end if;
  select id into v_member from public.members
  where family_id=v_family and login='alyosha' and deleted_at is null for update;
  if not found then raise exception 'grade_recipient_not_found'; end if;
  select (now() at time zone timezone)::date into v_today from public.families where id=v_family;
  if p_grade is null or p_grade not in (4,5) or p_day is null or not isfinite(p_day)
    or p_day > v_today or char_length(v_subject) not between 1 and 80 or char_length(v_work)>120
  then raise exception 'invalid_school_grade'; end if;
  v_coins := case p_grade when 5 then 10 else 5 end;
  v_xp := v_coins * 6 / 5;
  v_key := 'school-grade:' || v_member || ':' ||
    md5(jsonb_build_array(p_day,lower(v_subject),lower(v_work))::text);
  v_note := format('Оценка %s · %s · %s',p_grade,v_subject,to_char(p_day,'DD.MM.YYYY'));
  if v_work<>'' then v_note := v_note || ' · ' || v_work; end if;

  insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,note,idempotency_key,created_by)
  values(v_family,v_member,v_coins,v_xp,'bonus','school_grade',v_note,v_key,v_actor)
  on conflict(idempotency_key) do nothing;
  if not found then
    return jsonb_build_object('recorded',false,'coins',0,'xp',0);
  end if;
  update public.members set coins=coins+v_coins,xp_total=xp_total+v_xp where id=v_member;
  return jsonb_build_object('recorded',true,'coins',v_coins,'xp',v_xp);
end;
$$;
revoke all on function public.record_alyosha_grade(integer,date,text,text) from public, anon;
grant execute on function public.record_alyosha_grade(integer,date,text,text) to authenticated;
