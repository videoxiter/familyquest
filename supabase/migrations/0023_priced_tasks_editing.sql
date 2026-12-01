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
      ('дом', 'кухня', 'мусор', 'уборка', 'питомцы', 'развитие', 'семья', 'бюрократия', 'участок', 'магазин')
    or p_image is null or p_image not in
      ('home', 'dishes', 'cooking', 'cleaning', 'laundry', 'trash', 'pet', 'book', 'garden', 'family', 'paper', 'yard', 'shop')
    or p_weight is null or p_weight not between 1 and 200
  then raise exception 'invalid_personal_task'; end if;
  if p_weight <> 4 and not public.can_cancel_tasks()
  then raise exception 'task_reward_owner_only'; end if;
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
  if not (coalesce(a.created_by = v_me, false) or public.can_cancel_tasks())
  then raise exception 'forbidden'; end if;
  if a.status not in ('pending', 'rejected') and not (a.status='submitted' and public.can_cancel_tasks()) then raise exception 'not_pending'; end if;
  if char_length(v_description) > 500 or p_date is null or not isfinite(p_date) or p_time = '24:00'::time
    or (p_weight is not null and p_weight not between 1 and 200)
  then raise exception 'invalid_personal_task'; end if;
  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  if a.template_id is not null and p_date is distinct from a.due_date then raise exception 'template_task_date'; end if;
  if p_date < v_today and p_date is distinct from a.due_date then raise exception 'personal_task_past_date'; end if;
  if p_assignee is not null and not exists (
    select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
  ) then raise exception 'invalid_task_assignee'; end if;
  if a.status='submitted' and a.assignee_id is distinct from p_assignee
  then raise exception 'submitted_task_assignee_locked'; end if;
  if a.assignee_id is distinct from p_assignee and exists (
    select 1 from public.economy_help h where h.assignment_id = a.id and h.status in ('open', 'accepted')
  ) then raise exception 'help_already_open'; end if;
  if p_weight is not null and p_weight is distinct from a.weight then
    if not public.can_cancel_tasks()
    then raise exception 'task_reward_owner_only'; end if;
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
      ('дом', 'кухня', 'мусор', 'уборка', 'питомцы', 'развитие', 'семья', 'бюрократия', 'участок', 'магазин')
    or p_image is null or p_image not in
      ('home', 'dishes', 'cooking', 'cleaning', 'laundry', 'trash', 'pet', 'book', 'garden', 'family', 'paper', 'yard', 'shop')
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
      'quest', 4, 'review', 'manual', p_date, v_due_at, p_image, p_mode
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

create or replace function public.set_together_reward(p_id uuid, p_weight integer)
returns void
language plpgsql security definer set search_path = public
as $$
declare a public.assignments;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  if p_weight is null or p_weight not between 1 and 200 then raise exception 'invalid_personal_task'; end if;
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

create or replace function public.task_edit_details(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public
as $$
declare a public.assignments;
begin
  select * into a from public.assignments where id=p_id and family_id=public.current_family_id();
  if not found then raise exception 'assignment_not_found'; end if;
  if not public.can_cancel_tasks() and a.created_by is distinct from public.current_member_id()
  then raise exception 'forbidden'; end if;
  return to_jsonb(a) || jsonb_build_object('fixed_day',a.template_id is not null);
end;
$$;

create or replace function public.update_family_task_details(
  p_id uuid,p_title text,p_description text,p_category text,p_image text,
  p_date date,p_time time,p_assignee uuid,p_weight integer
)
returns void language plpgsql security definer set search_path=public
as $$
declare
  a public.assignments;
  v_owner boolean:=public.can_cancel_tasks();
  v_zone text;
begin
  select * into a from public.assignments where id=p_id and family_id=public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if not v_owner and a.created_by is distinct from public.current_member_id() then raise exception 'forbidden'; end if;
  if coalesce(char_length(btrim(p_title)),0) not between 1 and 100
    or char_length(p_description)>500 or p_category not in
      ('дом','кухня','мусор','уборка','питомцы','развитие','семья','бюрократия','участок','магазин')
    or p_category is null or (p_image is not null and p_image not in
      ('home','dishes','cooking','cleaning','laundry','trash','pet','book','garden','family','paper','yard','shop'))
    or p_weight is null or (p_weight not between 1 and 200 and not (p_weight=a.weight and a.status not in ('pending','rejected','submitted')))
  then raise exception 'invalid_personal_task'; end if;
  if a.status in ('pending','rejected','submitted') then
    perform public.edit_family_task(p_id,p_description,p_date,p_time,p_assignee,
      case when p_weight is distinct from a.weight then p_weight end);
  else
    if not v_owner then raise exception 'forbidden'; end if;
    select timezone into v_zone from public.families where id=a.family_id;
    if p_date is distinct from a.due_date or
      ((p_date+p_time) at time zone v_zone) is distinct from a.due_at or
      p_assignee is distinct from a.assignee_id or p_weight is distinct from a.weight
    then raise exception 'completed_task_reward_locked'; end if;
  end if;
  update public.assignments set title=btrim(p_title),description=nullif(btrim(p_description),''),
    category=p_category,task_image=p_image where id=a.id;
end;
$$;

revoke all on function public.task_edit_details(uuid),
  public.update_family_task_details(uuid,text,text,text,text,date,time,uuid,integer) from public,anon;
grant execute on function public.task_edit_details(uuid),
  public.update_family_task_details(uuid,text,text,text,text,date,time,uuid,integer) to authenticated;

create or replace function public.create_oneoff_assignment(
  p_title text,
  p_assignee uuid,
  p_weight integer,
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
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  if p_weight is null or p_weight not between 1 and 200 then raise exception 'task_reward_required'; end if;
  if p_assignee is not null and not exists(select 1 from public.members
    where id=p_assignee and family_id=v_family and deleted_at is null)
  then raise exception 'invalid_task_assignee'; end if;
  select timezone into v_tz from public.families where id = v_family;

  insert into public.assignments (family_id, title, category, assignee_id, created_by,
                                  kind, weight, approval, due_date, due_at, source)
  values (
    v_family,
    coalesce(nullif(btrim(p_title), ''), 'Задача'),
    coalesce(nullif(btrim(p_category), ''), 'дом'),
    p_assignee,
    public.current_member_id(),
    case when coalesce(p_weight, 0) <= 0 then 'duty' else 'quest' end,
    greatest(coalesce(p_weight, 0), 0),
    case when p_approval = 'review' then 'review' else 'auto' end,
    case when p_due_at is null then null
         else (p_due_at at time zone v_tz)::date end,
    p_due_at,
    'manual'
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.require_template_reward()
returns trigger language plpgsql set search_path=public
as $$
begin
  if auth.uid() is not null and (new.base_weight is null or new.base_weight<1)
  then raise exception 'task_reward_required'; end if;
  return new;
end;
$$;
drop trigger if exists require_template_reward on public.task_templates;
create trigger require_template_reward before insert or update of base_weight on public.task_templates
for each row execute function public.require_template_reward();
revoke all on function public.require_template_reward() from public,anon,authenticated;
