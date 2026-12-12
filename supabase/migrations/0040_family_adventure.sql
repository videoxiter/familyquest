-- Один общий питомец. Каждое одобренное дело с даты появления даёт одно угощение.
create table if not exists public.camp_pet (
  family_id uuid primary key references public.families(id) on delete cascade,
  arrived date not null,
  fed integer not null default 0 check (fed >= 0)
);
alter table public.camp_pet enable row level security;
revoke all on public.camp_pet from public, anon, authenticated;
insert into public.camp_pet(family_id,arrived)
select id,(now() at time zone timezone)::date from public.families on conflict do nothing;

create unique index if not exists feed_thanks_once on public.feed(actor_id,(payload->>'event'))
  where kind='task_thanks';

create or replace function public.thank_task(p_event bigint)
returns void language plpgsql security definer set search_path=public as $$
declare
  me uuid := public.current_member_id();
  original public.feed%rowtype;
begin
  select * into original from public.feed
    where id=p_event and family_id=public.current_family_id() and kind in ('task_done','task_late');
  if not found or me is null or original.actor_id is null or original.actor_id=me then
    raise exception 'forbidden';
  end if;
  insert into public.feed(family_id,kind,actor_id,subject_id,payload)
  values(original.family_id,'task_thanks',me,original.actor_id,
    jsonb_build_object('event',original.id,'title',original.payload->>'title'))
  on conflict do nothing;
end;
$$;

create or replace function public.camp_companion()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'fed',coalesce(p.fed,0),
    'food',greatest(0,(select count(*) from public.assignments a
      where a.family_id=f.id and a.status='approved'
        and a.decided_at >= (coalesce(p.arrived,(now() at time zone f.timezone)::date)::timestamp at time zone f.timezone))
        - coalesce(p.fed,0)),
    'received',(select count(*) from public.feed where family_id=f.id and kind='task_thanks'
      and subject_id=public.current_member_id()),
    'sent',coalesce((select jsonb_agg(payload->'event') from public.feed where family_id=f.id
      and kind='task_thanks' and actor_id=public.current_member_id()),'[]'::jsonb))
  from public.families f left join public.camp_pet p on p.family_id=f.id
  where f.id=public.current_family_id();
$$;

create or replace function public.feed_companion(p_expected integer)
returns void language plpgsql security definer set search_path=public as $$
declare
  family uuid := public.current_family_id();
  previous integer;
begin
  if family is null then raise exception 'forbidden'; end if;
  insert into public.camp_pet(family_id,arrived)
    select id,(now() at time zone timezone)::date from public.families where id=family
    on conflict do nothing;
  select fed into previous from public.camp_pet where family_id=family for update;
  if previous is distinct from p_expected then return; end if;
  if (public.camp_companion()->>'food')::int < 1 then raise exception 'Нет угощений'; end if;
  update public.camp_pet set fed=fed+1 where family_id=family;
end;
$$;

-- Семь дней по местному календарю. Будущие повторы показываются до материализации.
create or replace function public.family_week(p_start date)
returns jsonb language sql stable security definer set search_path=public as $$
  with family as (
    select f.id,f.timezone,(now() at time zone f.timezone)::date as today
    from public.families f where f.id=public.current_family_id()
  ), schedule as (
    select a.id,a.due_date as day,a.due_at,a.duration_minutes,a.status,a.assignee_id,
      a.personal_work_mode='together' as team,
      case when a.assignee_id is null or a.assignee_id=public.current_member_id()
        or a.created_by=public.current_member_id() or public.is_admin() or a.personal_work_mode='together'
        then a.title else 'Личное дело' end as title,
      (select jsonb_agg(p.member_id) from public.task_participants p where p.assignment_id=a.id) as participants
    from family f join public.assignments a on a.family_id=f.id
    where a.due_date between p_start and p_start+6 and a.status not in ('cancelled','skipped')
    union all
    select t.id,d.day,((d.day+coalesce(t.due_time,time '23:59')) at time zone f.timezone),
      t.duration_minutes,'planned',t.assignee_id,false,
      case when t.assignee_id is null or t.assignee_id=public.current_member_id()
        or t.created_by=public.current_member_id() or public.is_admin() then t.title else 'Личное дело' end,null
    from family f join public.task_templates t on t.family_id=f.id
    left join public.family_economy e on e.family_id=f.id
    cross join lateral (select p_start+i as day from generate_series(0,6) i) d
    where d.day>f.today and t.active and (not t.economy_daily or d.day>=e.starts_on)
      and (e.starts_on is null or d.day<e.starts_on or t.id not between
        '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid)
      and (t.recurrence='daily' or (t.recurrence='monthly' and extract(day from d.day)=1)
        or (t.recurrence='weekly' and (t.weekdays is null or extract(isodow from d.day)::int=any(t.weekdays))))
      and not exists (select 1 from public.assignments a where a.template_id=t.id and a.due_date=d.day)
  )
  select jsonb_build_object('members',coalesce((select jsonb_agg(jsonb_build_object(
    'id',m.id,'name',m.display_name,'color',m.color) order by m.display_name)
    from public.members m join family f on m.family_id=f.id where m.deleted_at is null),'[]'::jsonb),
    'tasks',coalesce((select jsonb_agg(to_jsonb(s) order by day,due_at,title) from schedule s),'[]'::jsonb));
$$;
revoke execute on function public.family_week(date), public.camp_companion(), public.feed_companion(integer), public.thank_task(bigint) from public,anon;
grant execute on function public.family_week(date), public.camp_companion(), public.feed_companion(integer), public.thank_task(bigint) to authenticated;
