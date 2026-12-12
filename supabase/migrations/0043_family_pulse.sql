-- Семейные номинации и собственная активность. Даты определяет часовой пояс семьи.
create or replace function public.family_pulse()
returns jsonb language sql stable security definer set search_path=public as $$
with ctx as (
  select f.id as fid, f.timezone as zone, public.current_member_id() as me,
    (now() at time zone f.timezone)::date as today,
    date_trunc('week',now() at time zone f.timezone)::date as monday
  from public.families f where f.id=public.current_family_id()
), people as (
  select m.id,m.display_name from public.members m join ctx on m.family_id=fid where m.deleted_at is null
), credit as (
  select m.id,(a.decided_at at time zone c.zone)::date as day,a.category,a.duration_minutes,
    a.personal_work_mode='together' as team,
    coalesce(p.finished_at,a.submitted_at,a.decided_at)<=a.due_at as punctual
  from ctx c join public.assignments a on a.family_id=c.fid
  left join public.task_participants p on p.assignment_id=a.id and a.personal_work_mode='together' and p.finished_at is not null
  join people m on m.id=case when a.personal_work_mode='together' then p.member_id else a.assignee_id end
  where a.status='approved' and a.decided_at>=((c.monday-63)::timestamp at time zone c.zone) and a.decided_at<=now()
), events as (
  select l.member_id as id,(l.created_at at time zone c.zone)::date as day,
    case when l.kind='award' then greatest(l.coins,0) else 0 end as coins,
    (l.ref_type='task_help' and l.kind='award') as helped,
    (l.ref_type='school_grade' and l.kind='bonus') as grade,false as thanked
  from ctx c join public.ledger l on l.family_id=c.fid
  where l.created_at>=((c.monday-63)::timestamp at time zone c.zone) and l.created_at<=now() and l.kind in ('award','bonus')
  union all
  select f.actor_id,(f.created_at at time zone c.zone)::date,0,false,false,true
  from ctx c join public.feed f on f.family_id=c.fid
  where f.kind='task_thanks' and f.created_at>=((c.monday-63)::timestamp at time zone c.zone) and f.created_at<=now()
), weeks as (
  select c.monday-7*i as start,c.me from ctx c cross join generate_series(0,8) i
), counts as (
  select w.start,m.id,m.display_name,w.me,
    count(a.day) as done,count(distinct a.day) as days,bool_or(a.team) as team,
    count(*) filter(where a.punctual) as timely
  from weeks w cross join people m left join credit a on a.id=m.id and a.day between w.start and w.start+6
  group by w.start,m.id,m.display_name,w.me
), awards as (
  select x.start,x.id,x.display_name,array_remove(array[
    case when x.days>=3 then 'bee' end,
    case when bool_or(e.helped) then 'helper' end,
    case when bool_or(e.thanked) then 'heart' end,
    case when x.done>prev.done and prev.done>0 then 'growth' end,
    case when x.team then 'team' end,
    case when x.id=x.me and bool_or(e.grade) then 'study' end,
    case when x.timely>=3 then 'clock' end
  ],null) as badges
  from counts x join counts prev on prev.id=x.id and prev.start=x.start-7
  left join events e on e.id=x.id and e.day between x.start and x.start+6
  group by x.start,x.id,x.display_name,x.days,x.done,prev.done,x.team,x.me,x.timely
), daily as (
  select c.today-i as day,
    (select count(*) from credit a where a.id=c.me and a.day=c.today-i) as done,
    (select coalesce(sum(e.coins),0) from events e where e.id=c.me and e.day=c.today-i) as coins
  from ctx c cross join generate_series(0,59) i
), categories as (
  select a.category,span,count(*) as tasks,sum(coalesce(a.duration_minutes,0)) as minutes,
    count(*) filter(where coalesce(a.duration_minutes,0)=0) as unknown
  from ctx c join credit a on a.id=c.me cross join unnest(array[7,30]) span
  where a.day>c.today-span group by a.category,span
)
select jsonb_build_object(
  'weeks',(select jsonb_agg(to_jsonb(r) order by r.start desc) from (
    select start,jsonb_agg(jsonb_build_object('name',display_name,'mine',id=c.me,'badges',badges)
      order by (id=c.me) desc,display_name,id) as members from awards group by start
  ) r),
  'daily',(select jsonb_agg(to_jsonb(d) order by day desc) from daily d),
  'categories',coalesce((select jsonb_agg(to_jsonb(k) order by minutes desc,category) from categories k),'[]'::jsonb)
) from ctx c;
$$;
revoke execute on function public.family_pulse() from public,anon;
grant execute on function public.family_pulse() to authenticated;
