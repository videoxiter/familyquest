-- FamilyQuest · право владельца и журнал отмены задач.
create table if not exists public.family_task_owners (
  family_id uuid primary key references public.families(id),
  member_id uuid not null unique references public.members(id)
);

-- Привязка к существующему профилю Папы, а не к изменяемому отображаемому имени.
insert into public.family_task_owners (family_id, member_id)
select family_id, id from public.members
where id = '22222222-2222-2222-2222-222222222201'
on conflict (family_id) do nothing;

alter table public.family_task_owners enable row level security;
revoke all on public.family_task_owners from public, anon, authenticated;

create or replace function public.can_cancel_tasks()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.family_task_owners o
    join public.members m on m.id = o.member_id and m.family_id = o.family_id
    where m.user_id = auth.uid() and m.deleted_at is null and m.role = 'admin'
  );
$$;

alter table public.assignments drop constraint if exists assignments_status_check;
alter table public.assignments add constraint assignments_status_check
  check (status in ('pending', 'submitted', 'approved', 'rejected', 'missed', 'skipped', 'cancelled'));

create table if not exists public.assignment_cancellations (
  assignment_id uuid primary key references public.assignments(id),
  family_id uuid not null references public.families(id),
  member_id uuid references public.members(id),
  cancelled_by uuid not null references public.members(id),
  title text not null,
  reason text not null,
  award_entry_id bigint references public.ledger(id),
  coins_awarded integer not null check (coins_awarded >= 0),
  coins_reversed integer not null check (coins_reversed between 0 and coins_awarded),
  balance_after integer check (balance_after >= 0),
  created_at timestamptz not null default now()
);

create index if not exists assignment_cancellations_family_date
  on public.assignment_cancellations (family_id, created_at desc);

alter table public.assignment_cancellations enable row level security;
revoke all on public.assignment_cancellations from public, anon, authenticated;
grant select on public.assignment_cancellations to authenticated;
drop policy if exists assignment_cancellations_select on public.assignment_cancellations;
create policy assignment_cancellations_select on public.assignment_cancellations
  for select to authenticated using (
    family_id = public.current_family_id()
    and (member_id = public.current_member_id() or public.can_cancel_tasks())
  );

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

-- Совместимость со старым интерфейсом в момент обновления Pages.
create or replace function public.waive_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.cancel_assignment(p_id, 'Отменено через прежнюю версию приложения');
  return jsonb_build_object('id', p_id, 'status', 'skipped');
end;
$$;

revoke all on function public.can_cancel_tasks() from public, anon;
revoke all on function public.cancel_assignment(uuid, text) from public, anon;
grant execute on function public.can_cancel_tasks() to authenticated;
grant execute on function public.cancel_assignment(uuid, text) to authenticated;

-- Серверные помощники вызывают только RPC-обёртки и планировщик.
revoke execute on function public.award_internal(uuid, uuid, boolean) from public, anon, authenticated;
revoke execute on function public.close_overdue() from public, anon, authenticated;
revoke execute on function public.push_feed(uuid, text, uuid, uuid, jsonb) from public, anon, authenticated;

-- Из интерфейса напрямую редактируется только дата рождения.
revoke insert, update on public.members from public, anon, authenticated;
grant update (birth_date) on public.members to authenticated;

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
           a.assignee_id is null as in_pool, a.coins_awarded
    from public.assignments a
    left join public.members m on m.id = a.assignee_id
    where a.family_id = v_family
      and (a.due_date = coalesce(p_date, v_today) or (a.due_date is null and coalesce(p_date, v_today) = v_today))
  ) t;
  return v_tasks;
end;
$$;

revoke all on function public.admin_tasks_on(date) from public, anon;
grant execute on function public.admin_tasks_on(date) to authenticated;

-- Display cancellations without returning them to the shared queue.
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
           or (a.due_date < v_day and a.status = 'pending'))
  ) x;

  return v_result;
end;
$$;

-- Serialize reward spending with cancellation on the member row.
create or replace function public.redeem_reward(p_reward_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  m record;
  v_redemption uuid;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1 for update;
  if not found then raise exception 'not_member'; end if;

  select * into r from public.rewards where id = p_reward_id and active for update;
  if not found then raise exception 'reward_not_found'; end if;
  if r.family_id <> m.family_id then raise exception 'forbidden'; end if;
  if r.price_coins > m.coins then raise exception 'not_enough_coins'; end if;
  if r.stock is not null and r.stock <= 0 then raise exception 'out_of_stock'; end if;

  insert into public.redemptions (member_id, reward_id, coins_spent)
  values (m.id, r.id, r.price_coins)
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

-- An invitation is only for initial activation of its assigned account.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'invite', '')), ''));
  v_login text := lower(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'login', '')), ''));
  v_name text := coalesce(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), ''),
                          split_part(new.email, '@', 1));
  v_inv public.invites;
  v_member public.members;
begin
  if v_code is null then
    return new;  -- регистрация без инвайта: доступа к данным не будет
  end if;

  select * into v_inv from public.invites where code = v_code for update;
  if not found then raise exception 'invite_not_found'; end if;
  if v_inv.used_at is not null then raise exception 'invite_used'; end if;
  if v_inv.expires_at is not null and v_inv.expires_at < now() then
    raise exception 'invite_expired';
  end if;

  if v_inv.member_id is not null then
    update public.members
      set user_id = new.id,
          login = coalesce(public.members.login, v_login, split_part(new.email, '@', 1))
    where id = v_inv.member_id
      and family_id = v_inv.family_id and deleted_at is null and user_id is null
      and login = coalesce(v_login, split_part(lower(new.email), '@', 1))
      and lower(new.email) = login || '@family.local'
    returning * into v_member;
    if not found then raise exception 'invite_account_mismatch'; end if;
  else
    insert into public.members (family_id, user_id, login, role, display_name)
    values (v_inv.family_id, new.id,
            coalesce(v_login, split_part(new.email, '@', 1)),
            v_inv.role, v_name)
    returning * into v_member;
  end if;

  update public.invites set used_at = now(), used_by = new.id where code = v_inv.code;

  insert into public.streaks (member_id) values (v_member.id) on conflict do nothing;

  perform public.push_feed(v_member.family_id, 'member_joined', v_member.id, v_member.id,
    jsonb_build_object('name', v_member.display_name));

  return new;
end;
$$;
