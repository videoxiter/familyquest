-- Назначенный участник теперь входит в состав команды, пока явно не выйдет.
alter table public.task_participants add column if not exists assigned_only boolean not null default false;

create or replace function public.sync_together_assignee()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if new.personal_work_mode is distinct from 'together' or new.status <> 'pending' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.assignee_id is not distinct from new.assignee_id then return new; end if;
    delete from public.task_participants
      where assignment_id = new.id and member_id = old.assignee_id and assigned_only and finished_at is null;
  end if;
  if new.assignee_id is not null then
    insert into public.task_participants (assignment_id,member_id,assigned_only)
    values(new.id,new.assignee_id,true) on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_together_assignee on public.assignments;
create trigger sync_together_assignee after insert or update of assignee_id on public.assignments
for each row execute function public.sync_together_assignee();

insert into public.task_participants (assignment_id,member_id,assigned_only)
select id, assignee_id, true from public.assignments
where personal_work_mode = 'together' and status = 'pending' and assignee_id is not null
on conflict do nothing;

-- Этот помощник используется под блокировкой дела и участника.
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
  end if;
  insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
  values (a.family_id,m.id,a.weight,v_xp,'award','team_task',a.id,a.title,
    'team-award:' || a.id::text || ':' || m.id::text,p_actor)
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

create or replace function public.finish_together_task(p_id uuid,p_by uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_member uuid;
  v_award jsonb;
  v_coins integer := 0;
  v_xp integer := 0;
begin
  select * into a from public.assignments where id = p_id for update;
  if a.personal_work_mode is distinct from 'together' or a.status <> 'pending' then return; end if;
  if not exists (select 1 from public.task_participants where assignment_id = p_id)
    or exists (select 1 from public.task_participants where assignment_id = p_id and finished_at is null)
  then return; end if;

  update public.assignments set status='approved',decided_at=now(),decided_by=p_by where id=p_id;
  for v_member in select member_id from public.task_participants where assignment_id=p_id order by member_id
  loop
    v_award := public.credit_together_member(p_id,v_member,p_by);
    v_coins := v_coins + (v_award->>'coins')::int;
    v_xp := v_xp + (v_award->>'xp')::int;
  end loop;
  update public.assignments set coins_awarded=v_coins,xp_awarded=v_xp where id=p_id;
end;
$$;

create or replace function public.record_together_completion(p_id uuid,p_member uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  award jsonb;
  v_actor uuid := public.current_member_id();
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  select * into a from public.assignments
    where id=p_id and family_id=public.current_family_id() and personal_work_mode='together' for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status not in ('pending','approved') then raise exception 'not_pending'; end if;
  if a.status = 'pending' and a.due_date > (
    select (now() at time zone timezone)::date from public.families where id = a.family_id
  ) then raise exception 'task_future'; end if;
  if not exists (select 1 from public.members where id=p_member and family_id=a.family_id and deleted_at is null)
  then raise exception 'invalid_task_assignee'; end if;

  insert into public.task_participants(assignment_id,member_id,finished_at)
  values (p_id,p_member,coalesce(a.decided_at,now()))
  on conflict(assignment_id,member_id) do update
    set finished_at=coalesce(public.task_participants.finished_at,excluded.finished_at),assigned_only=false;
  if a.status = 'approved' then
    award := public.credit_together_member(p_id,p_member,v_actor);
    update public.assignments set coins_awarded=coins_awarded+(award->>'coins')::int,
      xp_awarded=xp_awarded+(award->>'xp')::int where id=p_id;
  else
    perform public.finish_together_task(p_id,v_actor);
  end if;
  return (select jsonb_build_object('status',status,'coins',coalesce((award->>'coins')::int,0),
    'xp',coalesce((award->>'xp')::int,0)) from public.assignments where id=p_id);
end;
$$;

revoke all on function public.sync_together_assignee(),public.credit_together_member(uuid,uuid,uuid),
  public.record_together_completion(uuid,uuid) from public, anon, authenticated;
grant execute on function public.record_together_completion(uuid,uuid) to authenticated;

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
    where idempotency_key = 'team-award:' || a.id::text || ':' || v_me::text;
  return jsonb_build_object('id', a.id, 'status', a.status, 'coins', coalesce(v_coins, 0), 'xp', coalesce(v_xp, 0));
end;
$$;
