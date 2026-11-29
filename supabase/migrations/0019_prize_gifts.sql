alter table public.redemptions add column if not exists recipient_id uuid references public.members(id);
alter table public.redemptions add column if not exists gifted_at timestamptz;
create index if not exists redemptions_recipient on public.redemptions(recipient_id) where recipient_id is not null;

create or replace function public.gift_profile_prize(p_login text,p_prize uuid)
returns void language plpgsql security definer set search_path=public
as $$
declare
  v_target uuid:=public.profile_recipient(p_login);
  d public.redemptions;
  r public.rewards;
begin
  select redemption.* into d from public.redemptions redemption
    join public.rewards reward on reward.id=redemption.reward_id
    where redemption.id=p_prize and redemption.member_id=public.current_member_id()
      and reward.family_id=public.current_family_id()
    for update of redemption;
  if not found then raise exception 'gift_prize_unavailable'; end if;
  if d.recipient_id=v_target then return; end if;
  select * into r from public.rewards where id=d.reward_id;
  if d.recipient_id is not null or d.status not in ('pending','approved') or d.used_at is not null
    or coalesce(d.reward_special,'none') <> 'none' or coalesce(r.special,'none') <> 'none'
    or r.audience_member is not null
  then raise exception 'gift_prize_unavailable'; end if;
  update public.redemptions set recipient_id=v_target,gifted_at=now() where id=d.id;
end;
$$;
revoke all on function public.gift_profile_prize(text,uuid) from public,anon;
grant execute on function public.gift_profile_prize(text,uuid) to authenticated;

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
        select d.id, d.created_at, d.coins_spent, coalesce(d.reward_title, r.title) as title, m.display_name, d.reward_special
        from public.redemptions d
        join public.rewards r on r.id = d.reward_id
        join public.members m on m.id = coalesce(d.recipient_id,d.member_id) and m.family_id = r.family_id
        where r.family_id = v_family and d.status in ('pending', 'approved')
          and d.reward_special is distinct from 'waiver'
          and (d.reward_special is distinct from 'help' or d.used_at is null)
      ) x), '[]'::jsonb)
  );
end;
$$;
