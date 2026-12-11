alter table public.camp_decor_owned add column if not exists earned_month date
  check (extract(day from earned_month)=1);
alter table public.camp_decor_owned add column if not exists milestone integer
  check (milestone>0);
alter table public.camp_decor_owned drop constraint if exists camp_decor_owned_member_id_code_key;
create unique index if not exists camp_decor_owned_month_milestone_idx
  on public.camp_decor_owned(member_id,earned_month,milestone) where earned_month is not null;
create unique index if not exists camp_decor_owned_legacy_code_idx
  on public.camp_decor_owned(member_id,code) where earned_month is null;

update public.camp_decor_catalog set price_coins=0,xp_required=sort_order*20
where price_coins<>0 or xp_required<>sort_order*20;

-- Ранее полученные предметы остаются у владельцев. Возмещаем только прежние списания за декор.
with refunded as (
  insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key)
  select l.family_id,l.member_id,-l.coins,0,'adjust','camp_decor_refund',l.ref_id,
    'Возврат монет за предмет лагеря','camp-decor-refund:' || l.id
  from public.ledger l join public.members m on m.id=l.member_id and m.family_id=l.family_id
  where l.ref_type='camp_decor' and l.kind='reward' and l.coins<0
  on conflict(idempotency_key) do nothing returning member_id,coins
), totals as (
  select member_id,sum(coins)::integer as amount from refunded group by member_id
)
update public.members m set coins=m.coins+t.amount from totals t where m.id=t.member_id;

create or replace function public.camp_decor_xp_step()
returns integer language sql immutable set search_path=public
as $$ select 20; $$;

create or replace function public.camp_decor_month_progress(p_member uuid,p_at timestamptz)
returns table(month_start date,earned_xp integer)
language sql stable set search_path=public
as $$
  select d.month_start::date,greatest(0,coalesce((
    select sum(l.xp) from public.ledger l where l.member_id=m.id and l.family_id=m.family_id
      and l.created_at>=(d.month_start at time zone f.timezone)
      and l.created_at<=p_at
  ),0))::integer
  from public.members m join public.families f on f.id=m.family_id
  cross join lateral (select date_trunc('month',p_at at time zone f.timezone) as month_start) d
  where m.id=p_member and m.deleted_at is null;
$$;

create or replace function public.camp_decor_next_milestone(p_member uuid,p_month date,p_code text)
returns integer language sql stable set search_path=public
as $$
  select c.sort_order + (
    select count(*)::integer from public.camp_decor_owned o
    where o.member_id=p_member and o.earned_month=p_month and o.code=c.code
  ) * (select count(*)::integer from public.camp_decor_catalog)
  from public.camp_decor_catalog c where c.code=p_code;
$$;

-- Положение в процентах сохраняется при любом размере картинки.
alter table public.camp_decor_placements add column if not exists x_percent smallint
  check (x_percent between 6 and 94);
alter table public.camp_decor_placements add column if not exists y_percent smallint
  check (y_percent between 10 and 90);
alter table public.camp_decor_placements alter column slot drop not null;
update public.camp_decor_placements set
  x_percent=10+((slot-1)%5)*20,y_percent=23+((slot-1)/5)*26
where x_percent is null and slot is not null;
alter table public.camp_decor_placements alter column x_percent set not null;
alter table public.camp_decor_placements alter column y_percent set not null;

alter table public.camp_decor_catalog add column if not exists coin_extra smallint not null default 0;
alter table public.camp_decor_catalog add column if not exists xp_extra smallint not null default 0;
alter table public.camp_decor_catalog add column if not exists coin_percent smallint not null default 0;
alter table public.camp_decor_catalog add column if not exists xp_percent smallint not null default 0;
alter table public.camp_decor_catalog add column if not exists effect text not null default '';
update public.camp_decor_catalog c set
  coin_extra=b.coin_extra,xp_extra=b.xp_extra,coin_percent=b.coin_percent,xp_percent=b.xp_percent,effect=b.effect
from (values
  ('pennant',1,0,0,0,'+1 монета за дело'),
  ('lantern',0,2,0,0,'+2 опыта за дело'),
  ('chest',0,0,25,0,'+25% монет за дело'),
  ('tent',0,0,0,50,'+50% опыта за дело'),
  ('fire',0,0,0,100,'Удваивает опыт за дело'),
  ('beacon',0,0,100,0,'Удваивает монеты за дело')
) b(code,coin_extra,xp_extra,coin_percent,xp_percent,effect) where c.code=b.code;

create or replace function public.position_camp_decor(p_item uuid,p_theme text,p_x integer,p_y integer)
returns void language plpgsql security definer set search_path=public
as $$
declare
  v_member uuid:=public.current_member_id();
  v_family uuid:=public.current_family_id();
begin
  if v_member is null or v_family is null then raise exception 'not_member'; end if;
  if p_theme is null or p_theme not in ('winter','forest','space')
    or (p_x is null)<>(p_y is null)
    or (p_x is not null and (p_x not between 6 and 94 or p_y not between 10 and 90))
  then raise exception 'camp_decor_bad_spot'; end if;
  perform id from public.camp_decor_owned where id=p_item and member_id=v_member for update;
  if not found then raise exception 'camp_decor_not_owned'; end if;

  if p_x is null then
    delete from public.camp_decor_placements where item_id=p_item and family_id=v_family and theme=p_theme;
    return;
  end if;

  -- Два владельца не займут соседние точки одновременно.
  perform id from public.families where id=v_family for update;
  if exists (
    select 1 from public.camp_decor_placements p
    join public.camp_decor_owned o on o.id=p.item_id
    join public.members m on m.id=o.member_id and m.family_id=v_family and m.deleted_at is null
    where p.family_id=v_family and p.theme=p_theme and p.item_id<>p_item
      and abs(p.x_percent-p_x)<14 and abs(p.y_percent-p_y)<22
  ) then raise exception 'camp_decor_spot_taken'; end if;

  insert into public.camp_decor_placements(item_id,family_id,theme,x_percent,y_percent)
  values(p_item,v_family,p_theme,p_x,p_y)
  on conflict(item_id,theme) do update set family_id=excluded.family_id,slot=null,
    x_percent=excluded.x_percent,y_percent=excluded.y_percent;
end;
$$;

create or replace function public.place_camp_decor(p_item uuid,p_theme text,p_slot integer)
returns void language plpgsql security definer set search_path=public
as $$
begin
  if p_slot is not null and p_slot not between 1 and 15 then raise exception 'camp_decor_bad_spot'; end if;
  perform public.position_camp_decor(p_item,p_theme,10+((p_slot-1)%5)*20,23+((p_slot-1)/5)*26);
end;
$$;

create or replace function public.camp_decor_task_reward(p_member uuid,p_coins integer,p_xp integer)
returns table(coins integer,xp integer)
language sql stable set search_path=public
as $$
  with active as (
    select c.coin_extra,c.xp_extra,c.coin_percent,c.xp_percent
    from public.members m join public.families f on f.id=m.family_id
    cross join lateral (select date_trunc('month',now() at time zone f.timezone)::date as month_start) d
    join public.camp_decor_owned o on o.member_id=m.id and o.earned_month=d.month_start
    join public.camp_decor_placements p on p.item_id=o.id and p.family_id=m.family_id
      and p.theme=public.family_camp_theme(m.family_id,d.month_start)
    join public.camp_decor_catalog c on c.code=o.code
    where m.id=p_member and m.deleted_at is null
  )
  select p_coins+case when p_coins>0 then coalesce(max(greatest(coin_extra,ceil(p_coins*coin_percent/100.0)::integer)),0) else 0 end,
         p_xp+case when p_xp>0 then coalesce(max(greatest(xp_extra,ceil(p_xp*xp_percent/100.0)::integer)),0) else 0 end
  from active;
$$;

revoke all on function public.position_camp_decor(uuid,text,integer,integer) from public,anon;
grant execute on function public.position_camp_decor(uuid,text,integer,integer) to authenticated;
revoke all on function public.camp_decor_task_reward(uuid,integer,integer) from public,anon,authenticated;

create or replace function public.my_camp_decor(p_theme text)
returns jsonb language sql stable security definer set search_path=public
as $$
  select jsonb_build_object(
    'month_start',progress.month_start,'earned_xp',progress.earned_xp,'xp_step',public.camp_decor_xp_step(),
    'catalog',coalesce((
      select jsonb_agg(jsonb_build_object('code',c.code,'title',c.title,'milestone',c.milestone,
        'xp_required',c.milestone*public.camp_decor_xp_step(),'effect',c.effect) order by c.milestone)
      from (
        select catalog.code,catalog.title,catalog.effect,public.camp_decor_next_milestone(me.id,progress.month_start,catalog.code) as milestone
        from public.camp_decor_catalog catalog
      ) c
    ),'[]'::jsonb),
    'inventory',coalesce((
      select jsonb_agg(jsonb_build_object('code',c.code,'title',c.title,'item_id',o.id,
        'earned_month',o.earned_month,'earned_at_xp',o.milestone*public.camp_decor_xp_step(),'effect',c.effect)
        order by o.earned_month desc nulls last,o.milestone,c.sort_order)
      from public.camp_decor_owned o join public.camp_decor_catalog c on c.code=o.code
      where o.member_id=me.id
    ),'[]'::jsonb),
    'placements',coalesce((
      select jsonb_agg(jsonb_build_object('item_id',o.id,'code',c.code,'title',c.title,'slot',coalesce(p.slot,
          greatest(0,least(4,round((p.x_percent-10)/20.0)::integer))+
          greatest(0,least(2,round((p.y_percent-23)/26.0)::integer))*5+1),
        'x',p.x_percent,'y',p.y_percent,'effect',c.effect,
        'active',coalesce(o.earned_month=progress.month_start and p.theme=public.family_camp_theme(me.family_id,progress.month_start),false),
        'owner_id',m.id,'owner_name',m.display_name,'avatar_url',m.avatar_url,'emoji',m.emoji,'color',m.color)
        order by p.slot)
      from public.camp_decor_placements p
      join public.camp_decor_owned o on o.id=p.item_id
      join public.camp_decor_catalog c on c.code=o.code
      join public.members m on m.id=o.member_id and m.family_id=me.family_id and m.deleted_at is null
      where p.family_id=me.family_id and p.theme=p_theme
    ),'[]'::jsonb)
  )
  from public.members me cross join lateral public.camp_decor_month_progress(me.id,now()) progress
  where me.id=public.current_member_id();
$$;

drop function if exists public.claim_camp_decor(text);

create or replace function public.claim_month_camp_decor(p_month date,p_milestone integer)
returns uuid language plpgsql security definer set search_path=public
as $$
declare
  v_member uuid:=public.current_member_id();
  v_month date;
  v_xp integer;
  v_step integer:=public.camp_decor_xp_step();
  v_count integer;
  v_code text;
  v_item uuid;
begin
  perform id from public.members where id=v_member and deleted_at is null for update;
  if not found then raise exception 'not_member'; end if;
  select month_start,earned_xp into v_month,v_xp from public.camp_decor_month_progress(v_member,clock_timestamp());
  if v_month is distinct from p_month then raise exception 'camp_decor_month_changed'; end if;
  if p_milestone is null or p_milestone<1 then raise exception 'camp_decor_not_found'; end if;

  select id into v_item from public.camp_decor_owned
  where member_id=v_member and earned_month=v_month and milestone=p_milestone;
  if found then return v_item; end if;
  if p_milestone>v_xp/v_step then raise exception 'camp_decor_not_enough_xp'; end if;
  select count(*)::integer into v_count from public.camp_decor_catalog;
  if v_count=0 then raise exception 'camp_decor_not_found'; end if;
  select code into v_code from public.camp_decor_catalog where sort_order=(p_milestone-1)%v_count+1;
  if not found then raise exception 'camp_decor_not_found'; end if;
  if p_milestone<>public.camp_decor_next_milestone(v_member,v_month,v_code)
  then raise exception 'camp_decor_claim_earlier'; end if;

  insert into public.camp_decor_owned(member_id,code,earned_month,milestone)
  values(v_member,v_code,v_month,p_milestone) returning id into v_item;
  return v_item;
end;
$$;

revoke all on function public.camp_decor_xp_step(),public.camp_decor_month_progress(uuid,timestamptz),
  public.camp_decor_next_milestone(uuid,date,text) from public,anon,authenticated;
revoke all on function public.claim_month_camp_decor(date,integer) from public,anon;
grant execute on function public.claim_month_camp_decor(date,integer) to authenticated;

create or replace function public.assignment_base_reward_quote(a public.assignments, p_late boolean, v_helper uuid)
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
    if a.economy_daily or a.fixed_coin_reward or a.duration_minutes is not null then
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
      if not a.economy_daily and not a.fixed_coin_reward and a.duration_minutes is null and v_today >= v_start then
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

create or replace function public.assignment_reward_quote(a public.assignments,p_late boolean,v_helper uuid)
returns table (assignee_coins integer,helper_coins integer)
language sql stable set search_path=public
as $$
  select owner.coins,helper.coins
  from public.assignment_base_reward_quote(a,p_late,v_helper) q
  cross join lateral public.camp_decor_task_reward(a.assignee_id,q.assignee_coins,0) owner
  cross join lateral public.camp_decor_task_reward(v_helper,q.helper_coins,0) helper;
$$;
revoke all on function public.assignment_base_reward_quote(public.assignments,boolean,uuid)
  from public,anon,authenticated;

create or replace function public.award_internal(
  p_assignment uuid,
  p_by uuid,
  p_late boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.assignments;
  m record;
  f record;
  s record;
  v_coins int := 0;
  v_xp int := 0;
  v_age numeric := 1.0;
  v_streak int := 0;
  v_today date;
  v_inserted int := 0;
  v_helper uuid;
  v_helper_coins int := 0;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.personal_work_mode = 'together' then raise exception 'team_join_first'; end if;
  if a.status = 'approved' then return; end if;

  select helper_id into v_helper from public.economy_help
    where assignment_id = a.id and status = 'accepted';
  perform id from public.members where id = a.assignee_id or id = v_helper order by id for update;
  select * into m from public.members where id = a.assignee_id;
  if not found then raise exception 'member_not_found'; end if;
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;

  -- Долг (duty) и опоздание оплачиваются нулём баллов — по правилам игры.
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    select * into s from public.streaks where member_id = a.assignee_id;
    if found and s.last_day = v_today then
      v_streak := greatest(s.current, 1);
    elsif found and s.last_day = v_today - 1 then
      v_streak := s.current + 1;
    else
      v_streak := 1;
    end if;

    v_age := public.age_coeff(m.birth_date);
    select q.assignee_coins, q.helper_coins into v_coins, v_helper_coins
    from public.assignment_base_reward_quote(a, p_late, v_helper) q;
    v_xp := round(v_coins * v_age * public.combo_mult(v_streak));
    select b.coins,b.xp into v_coins,v_xp from public.camp_decor_task_reward(a.assignee_id,v_coins,v_xp) b;
    select b.coins into v_helper_coins from public.camp_decor_task_reward(v_helper,v_helper_coins,0) b;
    if a.award_round > 0 then
      v_xp := public.task_remaining_xp(a.id,a.assignee_id,v_xp);
    end if;

    insert into public.streaks (member_id, current, best, last_day, updated_at)
    values (a.assignee_id, v_streak, v_streak, v_today, now())
    on conflict (member_id) do update
      set current = v_streak,
          best = greatest(public.streaks.best, v_streak),
          last_day = v_today,
          updated_at = now();
  end if;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (a.family_id, a.assignee_id, v_coins, v_xp, 'award', 'assignment', a.id,
          a.title, public.task_award_key('assign:' || a.id::text,a.award_round), p_by)
  on conflict (idempotency_key) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 and (v_coins <> 0 or v_xp <> 0) then
    update public.members
      set coins = coins + v_coins, xp_total = xp_total + v_xp
    where id = a.assignee_id;
  end if;

  if v_inserted > 0 and v_helper_coins > 0 then
    insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
    values (a.family_id, v_helper, v_helper_coins, 0, 'award', 'task_help', a.id,
      'Помощь: ' || a.title, public.task_award_key('help-award:' || a.id::text,a.award_round), p_by);
    update public.members set coins = coins + v_helper_coins where id = v_helper;
  end if;

  update public.assignments
    set status = 'approved',
        decided_at = now(),
        decided_by = p_by,
        coins_awarded = v_coins,
        xp_awarded = v_xp
  where id = a.id;

  perform public.push_feed(
    a.family_id,
    case when p_late then 'task_late' else 'task_done' end,
    a.assignee_id, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category,
                       'coins', v_coins, 'xp', v_xp, 'late', p_late));

  perform public.check_achievements(a.assignee_id);
end;
$$;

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
  v_coins integer := 0;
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
    select b.coins,b.xp into v_coins,v_xp from public.camp_decor_task_reward(m.id,a.weight,v_xp) b;
    if a.award_round > 0 then v_xp := public.task_remaining_xp(a.id,m.id,v_xp); end if;
  end if;
  insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
  values (a.family_id,m.id,v_coins,v_xp,'award','team_task',a.id,a.title,
    public.task_award_key('team-award:' || a.id::text || ':' || m.id::text,a.award_round),p_actor)
  on conflict (idempotency_key) do nothing;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  if a.weight > 0 then
    update public.members set coins = coins + v_coins, xp_total = xp_total + v_xp where id = m.id;
    insert into public.streaks(member_id,current,best,last_day,updated_at)
    values (m.id,v_streak,v_streak,v_day,now())
    on conflict (member_id) do update set current=excluded.current,
      best=greatest(public.streaks.best,excluded.best),last_day=excluded.last_day,updated_at=excluded.updated_at
    where public.streaks.last_day is null or public.streaks.last_day <= excluded.last_day;
  end if;
  perform public.push_feed(a.family_id,'task_done',m.id,m.id,
    jsonb_build_object('assignment',a.id,'title',a.title,'category',a.category,
      'coins',v_coins,'xp',v_xp,'together',true));
  perform public.check_achievements(m.id);
  return jsonb_build_object('coins',v_coins,'xp',v_xp);
end;
$$;
