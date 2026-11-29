-- Совместное дело остаётся одним экземпляром задачи. Участие и награды хранятся по людям.
alter table public.assignments drop constraint if exists assignments_personal_work_mode_check;
alter table public.assignments add constraint assignments_personal_work_mode_check
  check (personal_work_mode in ('self', 'help', 'together'));

create table if not exists public.task_participants (
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  joined_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (assignment_id, member_id)
);
alter table public.task_participants enable row level security;
revoke all on public.task_participants from public, anon, authenticated;

create index if not exists assignments_together_family_idx
  on public.assignments (family_id, due_date)
  where personal_work_mode = 'together';

-- Переносим только открытые бесплатные отметки. Запросы Красной кнопки сохраняются.
update public.assignments a set personal_work_mode = 'together'
where a.personal_work_mode = 'help' and a.status = 'pending'
  and not exists (select 1 from public.economy_help h where h.assignment_id = a.id);

create or replace function public.finish_together_task(p_id uuid, p_by uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  f public.families;
  participant record;
  v_day date;
  v_streak integer;
  v_xp integer;
  v_total_coins integer := 0;
  v_total_xp integer := 0;
begin
  select * into a from public.assignments where id = p_id for update;
  if a.personal_work_mode is distinct from 'together' or a.status <> 'pending' then return; end if;
  if not exists (select 1 from public.task_participants where assignment_id = p_id)
    or exists (select 1 from public.task_participants where assignment_id = p_id and finished_at is null)
  then return; end if;

  select * into f from public.families where id = a.family_id;
  v_day := (now() at time zone f.timezone)::date;
  for participant in
    select m.id, m.birth_date from public.task_participants p
    join public.members m on m.id = p.member_id and m.family_id = a.family_id
    where p.assignment_id = p_id and m.deleted_at is null
    order by m.id for update of m
  loop
    v_xp := 0;
    if a.weight > 0 then
      select case when last_day = v_day then greatest(current, 1)
                  when last_day = v_day - 1 then current + 1 else 1 end
        into v_streak from public.streaks where member_id = participant.id;
      v_streak := coalesce(v_streak, 1);
      v_xp := round(a.weight * public.age_coeff(participant.birth_date) * public.combo_mult(v_streak));
      insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
      values (a.family_id, participant.id, a.weight, v_xp, 'award', 'team_task', a.id, a.title,
              'team-award:' || a.id::text || ':' || participant.id::text, p_by)
      on conflict (idempotency_key) do nothing;
      if found then
        update public.members set coins = coins + a.weight, xp_total = xp_total + v_xp where id = participant.id;
        insert into public.streaks (member_id, current, best, last_day, updated_at)
        values (participant.id, v_streak, v_streak, v_day, now())
        on conflict (member_id) do update set current = excluded.current,
          best = greatest(public.streaks.best, excluded.best), last_day = excluded.last_day, updated_at = excluded.updated_at;
        v_total_coins := v_total_coins + a.weight;
        v_total_xp := v_total_xp + v_xp;
        perform public.check_achievements(participant.id);
      end if;
    end if;
    perform public.push_feed(a.family_id, 'task_done', participant.id, participant.id,
      jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category,
                         'coins', a.weight, 'xp', v_xp, 'together', true));
  end loop;

  update public.assignments set status = 'approved', decided_at = now(), decided_by = p_by,
    coins_awarded = v_total_coins, xp_awarded = v_total_xp where id = a.id;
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
      where idempotency_key = 'team-award:' || a.id::text || ':' || v_me::text;
    return jsonb_build_object('id', a.id, 'status', a.status, 'coins', coalesce(v_coins, 0), 'xp', coalesce(v_xp, 0));
  end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if p_action = 'join' then
    insert into public.task_participants(assignment_id, member_id) values (a.id, v_me) on conflict do nothing;
    return jsonb_build_object('id', a.id, 'status', a.status, 'mine', true);
  elsif p_action = 'leave' then
    if v_finished_at is not null then raise exception 'team_part_already_done'; end if;
    delete from public.task_participants where assignment_id = a.id and member_id = v_me;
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
    where idempotency_key = 'team-award:' || a.id::text || ':' || v_me::text;
  return jsonb_build_object('id', a.id, 'status', a.status, 'coins', coalesce(v_coins, 0), 'xp', coalesce(v_xp, 0));
end;
$$;

create or replace function public.my_together_tasks()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by (t.status <> 'pending'), t.due_date, t.id), '[]'::jsonb)
  from (
    select a.id, a.title, a.description, a.category, a.task_image, a.weight, a.status,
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

revoke all on function public.finish_together_task(uuid,uuid),
  public.change_team_participation(uuid,text), public.my_together_tasks() from public, anon, authenticated;
grant execute on function public.change_team_participation(uuid,text), public.my_together_tasks() to authenticated;
