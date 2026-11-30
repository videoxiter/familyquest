-- Сравнение доступно участникам текущей семьи.
create or replace function public.family_comparison()
returns jsonb language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(result) order by result.xp_total desc,result.display_name,result.id),'[]'::jsonb)
  from (
    select m.id,m.login,m.display_name,m.emoji,m.color,m.avatar_url,m.coins,m.xp_total,
      (select idx from public.levels where xp_threshold<=m.xp_total order by xp_threshold desc limit 1) as level,
      (select count(*) from public.assignments a
        where a.family_id=m.family_id and a.status='approved'
          and case when a.personal_work_mode='together' then
            exists(select 1 from public.task_participants p
              where p.assignment_id=a.id and p.member_id=m.id and p.finished_at is not null)
          else a.assignee_id=m.id end
      ) as completed_tasks,
      coalesce((select s.current from public.streaks s where s.member_id=m.id),0) as streak,
      coalesce((select jsonb_agg(jsonb_build_object('code',a.code,'title',a.title,
        'icon',a.icon,'description',a.description,'unlocked_at',ma.unlocked_at)
        order by ma.unlocked_at,a.code)
        from public.member_achievements ma join public.achievements a on a.code=ma.code
        where ma.member_id=m.id and ma.unlocked_at is not null),'[]'::jsonb) as badges
    from public.members m
    where m.family_id=public.current_family_id() and m.deleted_at is null
  ) result;
$$;
revoke all on function public.family_comparison() from public,anon;
grant execute on function public.family_comparison() to authenticated;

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
