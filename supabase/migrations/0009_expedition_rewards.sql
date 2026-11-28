-- FamilyQuest · каталог призов и подарки за достижения.
alter table public.rewards add column if not exists illustration text;

update public.rewards set illustration = case id
  when '44444444-4444-4444-4444-444444444401' then 'film'
  when '44444444-4444-4444-4444-444444444402' then 'gamepad'
  when '44444444-4444-4444-4444-444444444403' then 'plate'
  when '44444444-4444-4444-4444-444444444404' then 'book'
  when '44444444-4444-4444-4444-444444444405' then 'ticket'
  when '44444444-4444-4444-4444-444444444406' then 'board'
  else 'chest' end
where illustration is null;

alter table public.rewards alter column illustration set default 'chest';
alter table public.rewards alter column illustration set not null;
alter table public.rewards drop constraint if exists rewards_illustration_check;
alter table public.rewards add constraint rewards_illustration_check
  check (illustration in ('chest', 'film', 'gamepad', 'plate', 'book', 'ticket', 'board',
    'day_off','pc_evening','task_waiver','helping','meal','treat','school_day','barbecue',
    'restaurant','toy','spa','adult_drink','kazan','water_park'));

alter table public.redemptions add column if not exists reward_title text;
alter table public.redemptions add column if not exists reward_illustration text;
update public.redemptions d set reward_title = r.title, reward_illustration = r.illustration
from public.rewards r where r.id = d.reward_id and d.reward_title is null;

revoke insert, update, delete on public.rewards from public, anon, authenticated;

create or replace function public.save_reward(
  p_id uuid, p_title text, p_description text, p_tier text, p_price integer,
  p_stock integer, p_active boolean, p_illustration text, p_update_stock boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_id uuid;
  v_title text := btrim(coalesce(p_title, ''));
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if char_length(v_title) not between 1 and 100 or char_length(p_description) > 500
     or p_price is null or p_price not between 0 and 100000
     or p_stock < 0 or p_active is null
     or p_tier is null or p_tier not in ('micro', 'medium', 'global')
     or p_illustration is null or p_illustration not in ('chest', 'film', 'gamepad', 'plate', 'book', 'ticket', 'board')
  then raise exception 'bad_reward_details'; end if;

  if p_id is null then
    insert into public.rewards (family_id, title, description, tier, price_coins, stock, active, illustration)
    values (v_family, v_title, nullif(btrim(p_description), ''), p_tier, p_price, p_stock, p_active, p_illustration)
    returning id into v_id;
  else
    update public.rewards set title = v_title, description = nullif(btrim(p_description), ''),
      tier = p_tier, price_coins = p_price, stock = case when p_update_stock then p_stock else stock end,
      active = p_active, illustration = p_illustration
    where id = p_id and family_id = v_family returning id into v_id;
    if not found then raise exception 'reward_not_found'; end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.admin_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'catalog', coalesce((select jsonb_agg(to_jsonb(r) order by r.title, r.id)
      from public.rewards r where r.family_id = v_family), '[]'::jsonb),
    'pending', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at)
      from (
        select d.id, d.created_at, d.coins_spent, coalesce(d.reward_title, r.title) as title, m.display_name
        from public.redemptions d
        join public.rewards r on r.id = d.reward_id
        join public.members m on m.id = d.member_id and m.family_id = r.family_id
        where r.family_id = v_family and d.status in ('pending', 'approved')
      ) x), '[]'::jsonb)
  );
end;
$$;

create or replace function public.deliver_redemption(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_redemption public.redemptions;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select d.* into v_redemption from public.redemptions d
    join public.rewards r on r.id = d.reward_id
    where d.id = p_id and r.family_id = public.current_family_id()
    for update of d;
  if not found then raise exception 'reward_not_found'; end if;
  if v_redemption.status = 'delivered' then return; end if;
  if v_redemption.status not in ('pending', 'approved') then raise exception 'bad_gift_state'; end if;
  update public.redemptions set status = 'delivered', decided_by = public.current_member_id(),
    decided_at = now() where id = p_id;
end;
$$;

create table if not exists public.achievement_gifts (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id),
  proposer_id uuid not null references public.members(id),
  recipient_id uuid not null references public.members(id),
  title text not null check (char_length(title) between 1 and 100),
  description text check (char_length(description) <= 500),
  illustration text not null check (illustration in ('chest', 'film', 'gamepad', 'plate', 'book', 'ticket', 'board')),
  goal text not null check (goal in ('level', 'perfect_month', 'perfect_year')),
  level_idx integer references public.levels(idx),
  period_start date,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'claimed', 'delivered')),
  created_at timestamptz not null default now(),
  decided_by uuid references public.members(id),
  decided_at timestamptz,
  claimed_at timestamptz,
  delivered_at timestamptz,
  check (proposer_id <> recipient_id),
  check (
    (goal = 'level' and level_idx is not null and period_start is null)
    or (goal = 'perfect_month' and level_idx is null and period_start is not null and extract(day from period_start) = 1)
    or (goal = 'perfect_year' and level_idx is null and period_start is not null
      and extract(day from period_start) = 1 and extract(month from period_start) = 1)
  )
);

create index if not exists achievement_gifts_family_idx on public.achievement_gifts (family_id, created_at desc);
alter table public.achievement_gifts enable row level security;
revoke all on public.achievement_gifts from public, anon, authenticated;

create or replace function public.perfect_gift_month(p_family uuid, p_member uuid, p_start date)
returns boolean
language sql
stable
set search_path = public
as $$
  select count(*) > 0 and coalesce(bool_and(
    a.status = 'approved'
    and coalesce(a.submitted_at, a.decided_at) is not null
    and coalesce(a.submitted_at, a.decided_at) <= coalesce(
      a.due_at, (a.due_date + time '23:59:59.999999') at time zone f.timezone
    )
  ), false)
  from public.assignments a
  join public.families f on f.id = a.family_id
  where a.family_id = p_family and a.assignee_id = p_member and a.kind = 'duty'
    and a.source = 'template' and a.status <> 'cancelled'
    and a.due_date >= p_start and a.due_date < p_start + interval '1 month';
$$;

create or replace function public.achievement_gift_ready(g public.achievement_gifts)
returns boolean
language plpgsql
stable
set search_path = public
as $$
declare v_today date;
begin
  if g.goal = 'level' then
    return exists (
      select 1 from public.members m join public.levels l on l.idx = g.level_idx
      where m.id = g.recipient_id and m.family_id = g.family_id and m.deleted_at is null
        and m.xp_total >= l.xp_threshold
    );
  end if;

  select (now() at time zone f.timezone)::date into v_today from public.families f where id = g.family_id;
  if g.goal = 'perfect_month' then
    return v_today >= (g.period_start + interval '1 month')::date
      and public.perfect_gift_month(g.family_id, g.recipient_id, g.period_start);
  end if;
  return v_today >= (g.period_start + interval '1 year')::date and not exists (
    select 1 from generate_series(0, 11) as i(month_offset)
    where not public.perfect_gift_month(
      g.family_id, g.recipient_id, (g.period_start + make_interval(months => i.month_offset))::date
    )
  );
end;
$$;

create or replace function public.propose_achievement_gift(
  p_recipient uuid, p_title text, p_description text, p_illustration text,
  p_goal text, p_level integer, p_period date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_title text := btrim(coalesce(p_title, ''));
  v_id uuid;
begin
  if v_me is null then raise exception 'not_member'; end if;
  if p_recipient is null or p_recipient = v_me or not exists (
    select 1 from public.members where id = p_recipient and family_id = v_family and deleted_at is null
  ) then raise exception 'bad_gift_recipient'; end if;
  if char_length(v_title) not between 1 and 100 or char_length(p_description) > 500
     or p_illustration is null or p_illustration not in ('chest', 'film', 'gamepad', 'plate', 'book', 'ticket', 'board')
  then raise exception 'bad_reward_details'; end if;
  if p_goal is null or (p_period is not null and p_period not between date '2000-01-01' and date '9999-12-31') or not (
    (p_goal = 'level' and p_level is not null and p_period is null
      and exists (select 1 from public.levels where idx = p_level))
    or (p_goal = 'perfect_month' and p_level is null and p_period is not null
      and extract(day from p_period) = 1)
    or (p_goal = 'perfect_year' and p_level is null and p_period is not null
      and extract(day from p_period) = 1 and extract(month from p_period) = 1)
  ) then raise exception 'bad_gift_goal'; end if;

  insert into public.achievement_gifts (family_id, proposer_id, recipient_id, title, description,
    illustration, goal, level_idx, period_start)
  values (v_family, v_me, p_recipient, v_title, nullif(btrim(p_description), ''), p_illustration,
    p_goal, p_level, p_period)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.achievement_gift_board()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_admin boolean := public.is_admin();
begin
  return jsonb_build_object(
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'display_name', m.display_name)
      order by m.display_name) from public.members m
      where m.family_id = v_family and m.deleted_at is null and m.id <> v_me), '[]'::jsonb),
    'gifts', coalesce((select jsonb_agg(to_jsonb(g) || jsonb_build_object(
      'proposer_name', author.display_name, 'recipient_name', recipient.display_name,
      'ready', case when g.status = 'approved' then public.achievement_gift_ready(g) else false end
    ) order by g.created_at desc, g.id)
    from public.achievement_gifts g
    join public.members author on author.id = g.proposer_id
    join public.members recipient on recipient.id = g.recipient_id
    where g.family_id = v_family and (
      v_admin or g.proposer_id = v_me
      or (g.recipient_id = v_me and g.status in ('approved', 'claimed', 'delivered'))
    )), '[]'::jsonb)
  );
end;
$$;

create or replace function public.act_on_achievement_gift(p_id uuid, p_action text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.achievement_gifts;
  v_me uuid := public.current_member_id();
begin
  if v_me is null then raise exception 'not_member'; end if;
  select * into g from public.achievement_gifts
  where id = p_id and family_id = public.current_family_id() for update;
  if not found then raise exception 'reward_not_found'; end if;

  if p_action = 'claim' then
    if v_me <> g.recipient_id then raise exception 'forbidden'; end if;
    if g.status in ('claimed', 'delivered') then return g.status; end if;
    if g.status <> 'approved' or not public.achievement_gift_ready(g) then raise exception 'gift_not_ready'; end if;
    update public.achievement_gifts set status = 'claimed', claimed_at = now() where id = p_id;
    return 'claimed';
  end if;

  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_action in ('approved', 'rejected') then
    if g.status = p_action then return g.status; end if;
    if g.status <> 'pending' then raise exception 'bad_gift_state'; end if;
    update public.achievement_gifts set status = p_action, decided_by = v_me,
      decided_at = now() where id = p_id;
    return p_action;
  end if;
  if p_action = 'deliver' then
    if g.status = 'delivered' then return g.status; end if;
    if g.status <> 'claimed' then raise exception 'bad_gift_state'; end if;
    update public.achievement_gifts set status = 'delivered', delivered_at = now() where id = p_id;
    return 'delivered';
  end if;
  raise exception 'bad_gift_state';
end;
$$;

revoke execute on function public.perfect_gift_month(uuid, uuid, date),
  public.achievement_gift_ready(public.achievement_gifts) from public, anon, authenticated;
revoke execute on function public.save_reward(uuid, text, text, text, integer, integer, boolean, text, boolean),
  public.admin_rewards(), public.deliver_redemption(uuid),
  public.propose_achievement_gift(uuid, text, text, text, text, integer, date),
  public.achievement_gift_board(), public.act_on_achievement_gift(uuid, text) from public, anon;
grant execute on function public.save_reward(uuid, text, text, text, integer, integer, boolean, text, boolean),
  public.admin_rewards(), public.deliver_redemption(uuid),
  public.propose_achievement_gift(uuid, text, text, text, text, integer, date),
  public.achievement_gift_board(), public.act_on_achievement_gift(uuid, text) to authenticated;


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
begin
  if v_family is null then return '{"rewards": [], "redemptions": []}'::jsonb; end if;

  select jsonb_build_object(
    'rewards', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.price_coins)
      from (
        select rw.id, rw.title, rw.description, rw.tier, rw.price_coins, rw.stock, rw.illustration
        from public.rewards rw
        where rw.family_id = v_family and rw.active
          and (rw.stock is null or rw.stock > 0)
      ) r), '[]'::jsonb),
    'redemptions', coalesce((
      select jsonb_agg(to_jsonb(rd) order by rd.created_at desc)
      from (
        select rp.id, rp.status, rp.coins_spent, rp.created_at,
               coalesce(rp.reward_title, rw.title) as title,
               coalesce(rp.reward_illustration, rw.illustration) as illustration
        from public.redemptions rp
        join public.rewards rw on rw.id = rp.reward_id
        where rp.member_id = v_me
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

  insert into public.redemptions (member_id, reward_id, coins_spent, reward_title, reward_illustration)
  values (m.id, r.id, r.price_coins, r.title, r.illustration)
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
