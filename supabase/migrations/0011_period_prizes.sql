-- FamilyQuest · призы по календарным периодам.
alter table public.rewards add column if not exists period_type text
  check (period_type in ('week','month','quarter','year'));
alter table public.rewards add column if not exists special text
  check (special in ('waiver','help','adult','school'));
alter table public.rewards add column if not exists audience_member uuid references public.members(id);

alter table public.rewards drop constraint if exists rewards_illustration_check;
alter table public.rewards add constraint rewards_illustration_check
  check (illustration in ('chest','film','gamepad','plate','book','ticket','board',
    'day_off','pc_evening','task_waiver','helping','meal','treat','school_day','barbecue',
    'restaurant','toy','spa','adult_drink','kazan','water_park'));

alter table public.redemptions add column if not exists period_type text
  check (period_type in ('week','month','quarter','year'));
alter table public.redemptions add column if not exists period_start date;
alter table public.redemptions add column if not exists reward_special text;
alter table public.redemptions add column if not exists used_at timestamptz;
create unique index if not exists redemptions_one_per_period
  on public.redemptions (member_id, period_type, period_start) where period_start is not null;

insert into public.rewards (id, family_id, title, tier, price_coins, illustration, period_type, special, audience_member)
select ('92000000-0000-4000-8000-' || lpad(d.slot::text,12,'0'))::uuid, e.family_id, d.title,
  case when d.period = 'week' then 'micro' when d.period = 'month' then 'medium' else 'global' end,
  d.price, d.illustration, d.period, d.special,
  case when d.special = 'school' then '22222222-2222-2222-2222-222222222203'::uuid end
from public.family_economy e
cross join (values
  (1,'Выбор настольной игры',65,'board','week',null),
  (2,'Фильм или мультфильм на выходные',65,'film','week',null),
  (3,'Целый день делаю что хочу',65,'day_off','week',null),
  (4,'Поиграть за ПК целый вечер',180,'pc_evening','month',null),
  (5,'Освобождение от задачи',0,'task_waiver','month','waiver'),
  (6,'Сделай заказ за меня или помоги с задачей',180,'helping','month','help'),
  (7,'Блюдо по желанию',180,'meal','month',null),
  (8,'Вкусняшка на выходные',180,'treat','month',null),
  (9,'Свободный день от школы без отработки',180,'school_day','month','school'),
  (10,'Шашлык Day',180,'barbecue','month',null),
  (11,'Ресторан или кафе',430,'restaurant','quarter',null),
  (12,'Игрушка или подарок',430,'toy','quarter',null),
  (13,'Спа-салон на день',430,'spa','quarter',null),
  (14,'Выбор напитка для взрослых',430,'adult_drink','quarter','adult'),
  (15,'Поездка в Казань',430,'kazan','quarter',null),
  (16,'Аквапарк и парк развлечений на целый день',950,'water_park','year',null)
) d(slot,title,price,illustration,period,special)
on conflict (id) do nothing;

create or replace function public.reward_period_progress(p_member uuid, p_period text)
returns jsonb
language plpgsql stable set search_path = public
as $$
declare
  m record;
  v_today date;
  v_from date;
  v_to date;
  v_ratio int;
  v_min int;
  v_slot boolean;
  v_stats record;
  v_consumed boolean;
begin
  select member.family_id, f.timezone, e.starts_on into m
  from public.members member join public.families f on f.id = member.family_id
  left join public.family_economy e on e.family_id = member.family_id
  where member.id = p_member and member.deleted_at is null;
  if not found or m.starts_on is null then return null; end if;

  v_today := (now() at time zone m.timezone)::date;
  case p_period
    when 'week' then
      v_to := date_trunc('week', v_today::timestamp)::date;
      v_from := v_to - 7; v_ratio := 80; v_min := 4;
    when 'month' then
      v_to := date_trunc('month', v_today::timestamp)::date;
      v_from := (v_to - interval '1 month')::date; v_ratio := 85; v_min := 12;
    when 'quarter' then
      v_to := date_trunc('quarter', v_today::timestamp)::date;
      v_from := (v_to - interval '3 months')::date; v_ratio := 90; v_min := 36;
    when 'year' then
      v_to := date_trunc('year', v_today::timestamp)::date;
      v_from := (v_to - interval '1 year')::date; v_ratio := 95; v_min := 120;
    else return null;
  end case;

  v_slot := v_from >= m.starts_on;
  select coalesce(sum(s.planned),0)::int as planned, coalesce(sum(s.done),0)::int as done,
    count(*) filter (where s.took_part)::int as personal_days,
    count(*) filter (where s.done * 2 >= s.planned)::int as half_days,
    coalesce(sum(s.waiting),0)::int as waiting
  into v_stats
  from (
    select a.due_date, count(*) as planned,
      count(*) filter (where result.done) as done,
      bool_or(result.done and (a.assignee_id = p_member or h.helper_id = p_member)) as took_part,
      count(*) filter (where a.status = 'submitted' and a.submitted_at <= result.deadline) as waiting
    from public.assignments a
    left join public.economy_help h on h.assignment_id = a.id and h.status = 'accepted'
    cross join lateral (
      select public.economy_task_due(a.due_date,a.due_at,m.timezone) as deadline,
        a.status = 'approved' and coalesce(a.submitted_at,a.decided_at) <=
          public.economy_task_due(a.due_date,a.due_at,m.timezone) as done
    ) result
    where v_slot and a.family_id = m.family_id and a.economy_daily and a.status <> 'cancelled'
      and a.due_date >= v_from and a.due_date < v_to
    group by a.due_date
  ) s;

  select exists (select 1 from public.redemptions
    where member_id = p_member and period_type = p_period and period_start = v_from)
  into v_consumed;

  return jsonb_build_object(
    'period',p_period,'start',v_from,'end',v_to-1,'planned',v_stats.planned,'done',v_stats.done,
    'personal_days',v_stats.personal_days,'required_days',v_min,'ratio',v_ratio,'half_days',v_stats.half_days,
    'waiting',v_stats.waiting,'previous_period',v_slot,'used',v_consumed,
    'eligible',v_slot and not v_consumed and v_stats.planned > 0
      and v_stats.done * 100 >= v_stats.planned * v_ratio and v_stats.personal_days >= v_min
      and (p_period <> 'week' or v_stats.half_days >= 5) and v_stats.waiting = 0
  );
end;
$$;

create or replace function public.period_reward_visible(r public.rewards, m public.members, p_today date)
returns boolean
language sql stable set search_path = public
as $$
  select (r.audience_member is null or r.audience_member = m.id)
    and (r.id <> '92000000-0000-4000-8000-000000000009'::uuid
      or m.id = '22222222-2222-2222-2222-222222222203'::uuid)
    and ((r.special is distinct from 'adult' and r.id <> '92000000-0000-4000-8000-000000000014'::uuid) or
      coalesce(m.birth_date <= (p_today - interval '18 years')::date, false));
$$;

create or replace function public.save_period_reward(
  p_id uuid, p_title text, p_description text, p_tier text, p_price integer,
  p_stock integer, p_active boolean, p_illustration text, p_update_stock boolean,
  p_period text, p_special text, p_audience uuid
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid; v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if (p_period is not null and p_period not in ('week','month','quarter','year'))
    or (p_special is not null and p_special not in ('waiver','help','adult','school'))
    or (p_special in ('waiver','help') and p_period is distinct from 'month')
    or (p_special = 'waiver' and p_price is distinct from 0)
    or (p_special = 'school' and p_audience is distinct from '22222222-2222-2222-2222-222222222203'::uuid)
    or (p_audience is not null and not exists (
      select 1 from public.members where id = p_audience and family_id = v_family and deleted_at is null
    )) or p_illustration is null or p_illustration not in ('chest','film','gamepad','plate','book','ticket','board',
      'day_off','pc_evening','task_waiver','helping','meal','treat','school_day','barbecue',
      'restaurant','toy','spa','adult_drink','kazan','water_park')
  then raise exception 'bad_reward_details'; end if;

  v_id := public.save_reward(p_id,p_title,p_description,p_tier,p_price,p_stock,p_active,'chest',p_update_stock);
  update public.rewards set period_type = p_period, special = p_special, audience_member = p_audience,
    illustration = p_illustration where id = v_id;
  return v_id;
end;
$$;

revoke execute on function public.save_period_reward(uuid,text,text,text,integer,integer,boolean,text,boolean,text,text,uuid)
  from public, anon;
grant execute on function public.save_period_reward(uuid,text,text,text,integer,integer,boolean,text,boolean,text,text,uuid)
  to authenticated;

revoke execute on function public.reward_period_progress(uuid,text), public.period_reward_visible(public.rewards,public.members,date)
  from public, anon, authenticated;

create table if not exists public.period_reward_proposals (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id),
  member_id uuid not null references public.members(id),
  title text not null,
  description text,
  period_type text not null check (period_type in ('week','month','quarter','year')),
  illustration text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reward_id uuid references public.rewards(id),
  created_at timestamptz not null default now(),
  decided_by uuid references public.members(id),
  decided_at timestamptz
);
alter table public.period_reward_proposals enable row level security;
revoke all on public.period_reward_proposals from public, anon, authenticated;

create or replace function public.period_reward_proposal_board()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  from (
    select p.id, p.title, p.description, p.period_type, p.illustration, p.status,
           p.created_at, m.display_name as author
    from public.period_reward_proposals p join public.members m on m.id = p.member_id
    where p.family_id = public.current_family_id()
      and (p.member_id = public.current_member_id() or public.is_admin())
  ) x;
$$;

create or replace function public.propose_period_reward(p_title text,p_description text,p_period text,p_illustration text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid; v_me uuid := public.current_member_id();
begin
  if v_me is null then raise exception 'not_member'; end if;
  if coalesce(char_length(btrim(p_title)),0) not between 1 and 100 or char_length(p_description) > 500
    or p_period is null or p_period not in ('week','month','quarter','year')
    or p_illustration is null or p_illustration not in ('chest','film','gamepad','plate','book','ticket','board',
      'day_off','pc_evening','task_waiver','helping','meal','treat','school_day','barbecue',
      'restaurant','toy','spa','adult_drink','kazan','water_park')
  then raise exception 'bad_reward_details'; end if;
  insert into public.period_reward_proposals (family_id,member_id,title,description,period_type,illustration)
  values (public.current_family_id(),v_me,btrim(p_title),nullif(btrim(p_description),''),p_period,p_illustration)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.decide_period_reward(p_id uuid,p_approve boolean)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare p public.period_reward_proposals; v_reward uuid;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select * into p from public.period_reward_proposals
  where id = p_id and family_id = public.current_family_id() for update;
  if not found or p_approve is null then raise exception 'reward_not_found'; end if;
  if p.status <> 'pending' then return p.reward_id; end if;
  if p_approve then
    v_reward := public.save_period_reward(null,p.title,p.description,
      case p.period_type when 'week' then 'micro' when 'month' then 'medium' else 'global' end,
      case p.period_type when 'week' then 65 when 'month' then 180 when 'quarter' then 430 else 950 end,
      null,true,p.illustration,false,p.period_type,null,null);
  end if;
  update public.period_reward_proposals set status = case when p_approve then 'approved' else 'rejected' end,
    reward_id = v_reward, decided_by = public.current_member_id(), decided_at = now() where id = p_id;
  return v_reward;
end;
$$;

revoke execute on function public.period_reward_proposal_board(), public.propose_period_reward(text,text,text,text),
  public.decide_period_reward(uuid,boolean) from public, anon;
grant execute on function public.period_reward_proposal_board(), public.propose_period_reward(text,text,text,text),
  public.decide_period_reward(uuid,boolean) to authenticated;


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
  if r.period_type is null and v_today >= v_start then raise exception 'reward_period_required'; end if;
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
          and (case when v_today >= v_start then rw.period_type is not null else rw.period_type is null end)
          and (rw.stock is null or rw.stock > 0)
      ) r), '[]'::jsonb),
    'redemptions', coalesce((
      select jsonb_agg(to_jsonb(rd) order by rd.created_at desc)
      from (
        select rp.id, rp.status, rp.coins_spent, rp.created_at, rp.period_type,
               rp.period_start, rp.reward_special, rp.used_at,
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
