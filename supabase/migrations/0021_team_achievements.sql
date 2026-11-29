-- Совместное дело даёт прогресс значков тем, кто завершил свою часть.
create or replace function public.check_achievements(p_member uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_family uuid;
  v_tz text;
  v_total int := 0;
  v_trash int := 0;
  v_kitchen int := 0;
  v_clean int := 0;
  v_night int := 0;
  v_streak int := 0;
  v_before text[] := '{}';
  r record;
begin
  select m.family_id, f.timezone into v_family, v_tz
  from public.members m join public.families f on f.id = m.family_id
  where m.id = p_member;
  if v_family is null then return; end if;

  select count(*),
         count(*) filter (where a.category = 'мусор'),
         count(*) filter (where a.category = 'кухня'),
         count(*) filter (where a.category = 'уборка'),
         count(*) filter (where a.decided_at is not null
                            and extract(hour from (a.decided_at at time zone v_tz)) >= 23)
    into v_total, v_trash, v_kitchen, v_clean, v_night
  from public.assignments a
  where a.family_id = v_family and a.status = 'approved'
    and case when a.personal_work_mode = 'together' then
      exists (
        select 1 from public.task_participants p
        where p.assignment_id = a.id and p.member_id = p_member and p.finished_at is not null
      )
    else a.assignee_id = p_member end;

  select coalesce(s.current, 0) into v_streak from public.streaks s where s.member_id = p_member;
  v_streak := coalesce(v_streak, 0);

  select coalesce(array_agg(ma.code), '{}')
    into v_before
  from public.member_achievements ma
  where ma.member_id = p_member and ma.unlocked_at is not null;

  insert into public.member_achievements (member_id, code, progress, unlocked_at)
  values
    (p_member, 'first_task',  v_total,   case when v_total   >= 1  then now() end),
    (p_member, 'trash_lord',  v_trash,   case when v_trash   >= 25 then now() end),
    (p_member, 'iron_belly',  v_kitchen, case when v_kitchen >= 10 then now() end),
    (p_member, 'clean_hands', v_clean,   case when v_clean   >= 30 then now() end),
    (p_member, 'night_watch', v_night,   case when v_night   >= 1  then now() end),
    (p_member, 'streak_7',    v_streak,  case when v_streak  >= 7  then now() end),
    (p_member, 'streak_30',   v_streak,  case when v_streak  >= 30 then now() end)
  on conflict (member_id, code) do update
    set progress = greatest(public.member_achievements.progress, excluded.progress),
        unlocked_at = coalesce(public.member_achievements.unlocked_at, excluded.unlocked_at);

  for r in
    select ach.code, ach.title, ach.icon
    from public.member_achievements ma
    join public.achievements ach on ach.code = ma.code
    where ma.member_id = p_member
      and ma.unlocked_at is not null
      and not (ach.code = any (v_before))
  loop
    perform public.push_feed(v_family, 'achievement', p_member, p_member,
      jsonb_build_object('code', r.code, 'title', r.title, 'icon', r.icon));
  end loop;
end;
$$;

-- Восстановить значок за подтверждённое совместное дело без повторения начисления.
do $backfill$
declare
  v_member uuid;
begin
  for v_member in
    select distinct m.id
    from public.task_participants p
    join public.assignments a on a.id = p.assignment_id
    join public.members m on m.id = p.member_id and m.family_id = a.family_id
    where a.personal_work_mode = 'together' and a.status = 'approved'
      and p.finished_at is not null and m.deleted_at is null
      and not exists (
        select 1 from public.member_achievements ma
        where ma.member_id = m.id and ma.code = 'first_task' and ma.unlocked_at is not null
      )
  loop
    perform public.check_achievements(v_member);
  end loop;
end;
$backfill$;
