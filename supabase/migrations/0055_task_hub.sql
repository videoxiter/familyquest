-- Центр дел. Права проверяются заново при каждом открытии карточки.
alter table public.assignments add column if not exists home_effect text;
alter table public.task_templates add column if not exists cycle jsonb;
create table if not exists public.task_journal(
 id bigint generated always as identity primary key,
 task uuid not null references public.assignments on delete cascade,
 actor uuid references public.members on delete set null,
 stamp timestamptz not null default clock_timestamp(),
 kind text not null, body text, checked boolean default false
);
create index if not exists task_journal_task on public.task_journal(task,id);
alter table public.task_journal enable row level security;
revoke all on public.task_journal from public,anon,authenticated;

create or replace function public.hub_log() returns trigger language plpgsql security definer set search_path=public as $$
declare event text;
begin
 if tg_table_name='quest_home' then
   if new.task is distinct from old.task and old.task is not null then
     insert into public.task_journal(task,actor,kind) select id,old.member_id,'Остановлен таймер' from public.assignments where id=old.task;
   end if;
   if new.task is not null then
     insert into public.task_journal(task,actor,kind) values(new.task,new.member_id,
       case when new.paused is not null then 'Пауза' when old.paused is not null and old.task=new.task then 'Продолжение' else 'Запущен таймер' end);
   end if;
 else
   event:=case when tg_op='INSERT' then 'Создано'
     when new.status is distinct from old.status then case new.status when 'approved' then 'Выполнено'
     when 'submitted' then 'На проверке' when 'rejected' then 'Возвращено' when 'cancelled' then 'Отменено'
     when 'missed' then 'Пропущено' else 'Изменён статус' end
     when new.assignee_id is distinct from old.assignee_id then 'Изменён исполнитель'
     when new.due_date is distinct from old.due_date or new.due_at is distinct from old.due_at then 'Изменён срок'
     else 'Изменено' end;
   insert into public.task_journal(task,actor,kind) values(new.id,public.current_member_id(),event);
 end if;
 return new;
end $$;
drop trigger if exists hub_task_log on public.assignments;
create trigger hub_task_log after insert or update of title,status,assignee_id,due_date,due_at,description,home_effect on public.assignments
 for each row execute function public.hub_log();
drop trigger if exists hub_focus_log on public.quest_home;
create trigger hub_focus_log after update of task,paused,until_at on public.quest_home for each row execute function public.hub_log();

create or replace function public.hub_detail(p_id uuid,p_op text default 'read',p_value text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare a public.assignments; me uuid:=public.current_member_id();
begin
 select * into a from public.assignments where id=p_id and family_id=public.current_family_id()
 and (assignee_id=me or created_by=me or public.is_admin()) for update;
 if not found or me is null then raise exception 'Карточка недоступна'; end if;
 if p_op='effect' and a.status in ('pending','rejected') and (a.created_by=me or public.is_admin())
 and p_value in ('','home','dishes','garden','laundry','trash','cooking','pet','book','toys','bed','cleaning','upstairs') then
   update public.assignments set home_effect=nullif(p_value,'') where id=p_id;
 elsif p_op='toggle' and a.status in ('pending','rejected') then
   update public.task_journal set checked=not checked where task=p_id and id=p_value::bigint and kind='Шаг';
 elsif (p_op in ('Комментарий','Спасибо','Шаг') and length(trim(p_value)) between 1 and 500
   and (p_op<>'Шаг' or a.status in ('pending','rejected')))
   or (p_op='Фото' and a.assignee_id=me and a.status in ('pending','rejected','submitted')
     and length(p_value)<180000 and p_value ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/=]+$'
     and (select count(*) from public.task_journal where task=p_id and kind='Фото')<3) then
   insert into public.task_journal(task,actor,kind,body) values(p_id,me,p_op,trim(p_value));
 elsif p_op='remove' then
   delete from public.task_journal where task=p_id and actor=me and kind in ('Фото','Комментарий','Шаг') and id=p_value::bigint;
 elsif p_op is distinct from 'read' then raise exception 'Проверь действие, права или размер фото'; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',j.id,'name',m.display_name,'own',j.actor=me,
 'stamp',j.stamp,'kind',j.kind,'body',j.body,'checked',j.checked) order by j.id desc),'[]')
 from public.task_journal j left join public.members m on m.id=j.actor where j.task=p_id);
end $$;

create or replace function public.hub_start(p_id uuid,p_revision bigint,p_seconds int) returns void
language plpgsql security definer set search_path=public as $$
begin
 perform public.claim_assignment(p_id);
 perform public.change_focus(p_revision,p_id,'start',p_seconds);
end $$;

create or replace function public.hub_day(t public.task_templates,d date) returns boolean
language plpgsql stable set search_path=public as $$
declare c jsonb:=t.cycle; anchor date:=(c->>'start')::date; n int:=(c->>'interval')::int; last_day date;
begin
 if c is null then return t.recurrence='daily' or (t.recurrence='weekly' and (t.weekdays is null or extract(isodow from d)::int=any(t.weekdays)))
   or (t.recurrence='monthly' and extract(day from d)=1); end if;
 if d<anchor then return false; end if;
 case c->>'mode'
 when 'week' then return extract(isodow from d)::int=any(t.weekdays) and ((d-anchor)/7)%n=0;
 when 'month' then return extract(day from d)=extract(day from anchor);
 when 'year' then return to_char(d,'MMDD')=to_char(anchor,'MMDD');
 when 'after' then
   select max((a.decided_at at time zone f.timezone)::date) into last_day from public.assignments a
    join public.families f on f.id=a.family_id where a.template_id=t.id and a.status='approved';
   return d=coalesce(last_day+n,anchor);
 else return (d-anchor)%n=0;
 end case;
end $$;

create or replace function public.hub_owner(t public.task_templates,d date) returns uuid
language plpgsql stable set search_path=public as $$
declare c jsonb:=t.cycle; ids uuid[]; pos integer; today date;
begin
 if c is null then return t.assignee_id; end if;
 select array_agg(m.id order by i) into ids from jsonb_array_elements_text(c->'people') with ordinality x(id,i)
 join public.members m on m.id=x.id::uuid and m.family_id=t.family_id and m.deleted_at is null;
 if ids is null then return null; end if;
 select (now() at time zone timezone)::date into today from public.families where id=t.family_id;
 pos:=case when c->>'order'='weekday' then extract(isodow from d)::int-1
 else (select count(*) from public.assignments a where a.template_id=t.id and a.due_date<d) end;
 -- Учитываем ещё не созданные дни прогноза в пределах ближайшего года.
 if c->>'order'='turn' and d>today+1 and d<=today+366 then
   pos:=pos+(select count(*) from generate_series(1,d-today-1) i where public.hub_day(t,today+i)
     and not exists(select from public.assignments a where a.template_id=t.id and a.due_date=today+i));
 end if;
 for k in 0..cardinality(ids)-1 loop
   if not coalesce(ids[1+(pos+k)%cardinality(ids)]::text=c->>'away' and d<=(c->>'until')::date,false)
    then return ids[1+(pos+k)%cardinality(ids)]; end if;
 end loop;
 return null;
end $$;
create or replace function public.materialize_daily(
  p_family uuid default null,
  p_date date default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int := 0;
  v_family uuid := p_family;
begin
  if auth.uid() is not null then
    if not public.is_admin() or (p_family is not null and p_family <> public.current_family_id())
    then raise exception 'forbidden'; end if;
    v_family := public.current_family_id();
  end if;
  insert into public.assignments (family_id, template_id, title, category, assignee_id,
                                  created_by, kind, weight, approval, due_date, due_at, source, economy_daily, duration_minutes)
  select t.family_id, t.id, t.title, t.category, public.hub_owner(t,d.day),
         t.created_by, t.kind, t.base_weight, t.approval, d.day,
         -- Если день сегодняшний, а время дедлайна уже прошло (например, задачи
         -- создаются в 21:00, а «завтрак» был в 08:30) — создаём задачу БЕЗ дедлайна,
         -- иначе она родится сразу просроченной.
         case
           when t.economy_daily then ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone)
           when d.day = (now() at time zone f.timezone)::date
                and ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone) < now()
             then null
           else ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone)
         end,
         'template', t.economy_daily, t.duration_minutes
  from public.task_templates t
  join public.families f on f.id = t.family_id
  left join public.family_economy e on e.family_id = t.family_id
  cross join lateral (
    select coalesce(p_date, (now() at time zone f.timezone)::date) as day
  ) d
  where t.active
    and (v_family is null or t.family_id = v_family)
    and (not t.economy_daily or d.day >= e.starts_on)
    and (e.starts_on is null or d.day < e.starts_on or t.id not between
      '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid)
    and public.hub_day(t,d.day)
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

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
      t.duration_minutes,'planned',public.hub_owner(t,d.day),false,
      case when public.hub_owner(t,d.day) is null or public.hub_owner(t,d.day)=public.current_member_id()
        or t.created_by=public.current_member_id() or public.is_admin() then t.title else 'Личное дело' end,null
    from family f join public.task_templates t on t.family_id=f.id
    left join public.family_economy e on e.family_id=f.id
    cross join lateral (select p_start+i as day from generate_series(0,6) i) d
    where d.day>f.today and t.active and (not t.economy_daily or d.day>=e.starts_on)
      and (e.starts_on is null or d.day<e.starts_on or t.id not between
        '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid)
      and public.hub_day(t,d.day)
      and not exists (select 1 from public.assignments a where a.template_id=t.id and a.due_date=d.day)
  )
  select jsonb_build_object('members',coalesce((select jsonb_agg(jsonb_build_object(
    'id',m.id,'name',m.display_name,'color',m.color) order by m.display_name)
    from public.members m join family f on m.family_id=f.id where m.deleted_at is null),'[]'::jsonb),
    'tasks',coalesce((select jsonb_agg(to_jsonb(s) order by day,due_at,title) from schedule s),'[]'::jsonb));
$$;

create or replace function public.family_home(p_action text default 'read',p_value text default null,
  p_revision integer default null,p_parts text[] default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  fam uuid:=public.current_family_id();
  d date;
  h public.family_homes%rowtype;
  needed text[];
  done int;
  effects jsonb;
  viewer uuid:=public.current_member_id();
  admin_view boolean:=coalesce(public.is_admin(),false);
  tz text;
begin
  select (now() at time zone f.timezone)::date,f.timezone into d,tz
    from public.members m join public.families f on m.family_id=f.id
    where m.id=public.current_member_id() and m.family_id=fam and m.deleted_at is null;
  if d is null then raise exception 'forbidden'; end if;
  select count(*) into done from public.assignments where family_id=fam and status='approved';
  if p_action='read' then
    select * into h from public.family_homes where family_id=fam;
  else
    insert into public.family_homes(family_id) values(fam) on conflict do nothing;
    select * into h from public.family_homes where family_id=fam for update;
    if p_revision is distinct from h.revision then raise exception 'Дом уже изменился'; end if;
    case p_action
      when 'cook' then
        if h.dish is not null then raise exception 'Сначала поужинайте'; end if;
        needed:=case p_value
          when 'cookie' then array['flour','honey','milk']
          when 'soup' then array['carrot','potato']
          when 'pie' then array['apple','flour']
          when 'porridge' then array['honey','milk']
          when 'fish' then array['fish','potato']
          when 'salad' then array['apple','carrot']
          when 'garden' then array['crop','honey'] end;
        if needed is null or (select array_agg(v order by v) from unnest(p_parts) v) is distinct from needed
          then raise exception 'Проверь рецепт'; end if;
        if p_value='garden' then
          if h.harvest<1 then raise exception 'Нужен урожай'; end if;
          h.harvest:=h.harvest-1;
        end if;
        h.dish:=p_value;
      when 'dine' then
        if h.dish is null then raise exception 'Ужин ещё не готов'; end if;
        h.dish:=null;h.dinners:=h.dinners+1;
      when 'sow' then
        if h.seed is not null or coalesce(p_value,'') not in ('carrot','berry','pumpkin')
          then raise exception 'Проверь грядку'; end if;
        h.seed:=p_value;
      when 'water' then
        if h.seed is null or h.ripe_at is not null then raise exception 'Проверь грядку'; end if;
        h.ripe_at:=now()+interval '60 seconds';
      when 'collect' then
        if h.ripe_at is null or h.ripe_at>now() then raise exception 'Ещё растёт'; end if;
        h.seed:=null;h.ripe_at:=null;h.harvest:=h.harvest+1;
      when 'pick' then
        if extract(month from d) not between 9 and 11 or coalesce(p_value,'') not in ('apple','mushroom')
          then raise exception 'Дождись осени'; end if;
        if h.pick_day is distinct from d then h.picked:='{}';h.pick_day:=d;end if;
        if p_value=any(h.picked) then raise exception 'Уже собрано'; end if;
        h.picked:=array_append(h.picked,p_value);h.harvest:=h.harvest+1;
      else raise exception 'Неизвестное действие';
    end case;
    update public.family_homes set dish=h.dish,dinners=h.dinners,seed=h.seed,ripe_at=h.ripe_at,
      harvest=h.harvest,pick_day=h.pick_day,picked=h.picked,revision=revision+1
      where family_id=fam returning * into h;
  end if;
  -- Match the privacy boundary of family_week. No assignment titles or IDs leave this function.
  with visible as (
    select status,case
      when not (assignee_id is null or assignee_id=viewer or coalesce(created_by=viewer,false)
        or admin_view or coalesce(personal_work_mode='together',false)) then 'home'
      when home_effect is not null then home_effect
      when lower(title) ~ 'посуд|тарелк|чашк|сковород|кастрюл|столовы[ех] прибор' then 'dishes'
      when lower(title) ~ 'втор(ой|ого|ом) этаж|2[- ]?(й|го|м)? ?этаж' then 'upstairs'
      when lower(title) ~ 'перв(ый|ого|ом) этаж|1[- ]?(й|го|м)? ?этаж' then 'cleaning'
      when lower(title) ~ 'кроват|постел' then 'bed'
      when lower(title) ~ 'стирк|стирать|бель[еёя]|постира|развесить одежд' then 'laundry'
      when lower(title) ~ 'мусор|отход|помойк' then 'trash'
      when lower(title) ~ 'полить|полив|цвет(ы|ок|ов)|растени|грядк' then 'garden'
      when lower(title) ~ 'пылесос|протереть|пыль|помыть пол|вымыть пол|прибр|уборк|подмести' then 'cleaning'
      when lower(title) ~ 'завтрак|обед|ужин|готов(к|ить)|испечь' then 'cooking'
      when lower(title) ~ 'собак|выгул|кошк| кот[ау]|питомц' then 'pet'
      when lower(title) ~ 'урок|книг|читать|домашн(ее|юю) задан' then 'book'
      when lower(title) ~ 'игрушк' then 'toys'
      when task_image in ('dishes','cooking','cleaning','laundry','trash','pet','book','garden','family','paper','yard','shop') then task_image
      else case category when 'кухня' then 'cooking' when 'уборка' then 'cleaning' when 'мусор' then 'trash'
        when 'питомцы' then 'pet' when 'развитие' then 'book' when 'семья' then 'family'
        when 'бюрократия' then 'paper' when 'участок' then 'yard' when 'магазин' then 'shop'
        else 'home' end end as effect
    from public.assignments
    where family_id=fam and status not in ('skipped','cancelled') and
      (due_date=d or (due_date is null and coalesce((due_at at time zone tz)::date,d)=d and status in ('pending','rejected','submitted'))
       or (status='approved' and decided_at>=d::timestamp at time zone tz and decided_at<(d+1)::timestamp at time zone tz)
       or (status='submitted' and submitted_at>=d::timestamp at time zone tz and submitted_at<(d+1)::timestamp at time zone tz))
  ), summary as (
    select effect,count(*) filter(where status not in ('approved','submitted')) as todo,
      count(*) filter(where status='submitted') as review,count(*) filter(where status='approved') as finished
    from visible group by effect
  )
  select coalesce(jsonb_object_agg(effect,jsonb_build_object('todo',todo,'review',review,'finished',finished)),'{}')
    into effects from summary;
  return jsonb_build_object('effects',effects,'revision',coalesce(h.revision,0),'day',d,'dish',h.dish,
    'dinners',coalesce(h.dinners,0),'seed',h.seed,'harvest',coalesce(h.harvest,0),
    'seconds',case when h.ripe_at is not null then greatest(0,ceil(extract(epoch from h.ripe_at-now()))) end,
    'picked',case when h.pick_day=d then h.picked else '{}'::text[] end,
    'done',done,'lights',done>=3,'piano',done>=8,'greenhouse',done>=15);
end;
$$;

create or replace function public.task_hub()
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
  v_can_edit_unowned boolean;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1;
  if not found then return '[]'::jsonb; end if;

  v_can_edit_unowned := public.can_cancel_tasks();
  select * into f from public.families where id = m.family_id;
  v_day := (now() at time zone f.timezone)::date;

  select coalesce(
           jsonb_agg(to_jsonb(x) - 'sort_due'
                     order by x.sort_due nulls last, x.weight desc),
           '[]'::jsonb)
    into v_result
  from (
    select a.created_by,a.created_at,a.template_id,a.home_effect,owner.display_name as author,
           case when h.paused is not null then 'paused' when h.until_at>now() then 'working'
                when h.task is not null then 'expired' end as focus,
           h.until_at,h.paused,a.id, a.title, a.duration_minutes, a.category, a.kind, a.weight, a.approval, a.status,
           a.due_at, a.due_date, a.coins_awarded, a.xp_awarded, a.source,
           a.submitted_at, a.decided_at, a.description, a.task_image, a.personal_work_mode,
           c.reason as cancellation_reason,
           case when a.status = 'rejected' then a.note end as review_reason,
           a.assignee_id, assignee.display_name as assignee_name, a.template_id is not null as fixed_day,
           a.economy_daily or coalesce(t.recurrence = 'daily', false) as keep_all_day,
           (a.status in ('pending', 'rejected') and
             (coalesce(a.created_by = m.id, false) or (a.created_by is null and v_can_edit_unowned))) as can_edit,
           (a.assignee_id is null and a.status = 'pending' and a.personal_work_mode is distinct from 'together') as in_pool,
           (a.assignee_id = m.id) as mine,
           case when a.due_at is not null and now() > a.due_at and a.status = 'pending'
                then true else false end as overdue,
           coalesce(a.due_at, a.created_at) as sort_due
    from public.assignments a
    left join public.quest_home h on h.member_id=a.assignee_id and h.task=a.id
    left join public.members owner on owner.id=a.created_by
    left join public.members assignee on assignee.id = a.assignee_id
    left join public.task_templates t on t.id = a.template_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = m.family_id
      and (a.assignee_id=m.id or a.created_by=m.id or public.is_admin()
        or a.personal_work_mode='together' or (a.assignee_id is null and a.status='pending'))
      and (a.status in ('pending','rejected','submitted') or coalesce(a.due_date,a.decided_at::date,a.created_at::date)>=v_day-90)
  ) x;

  return jsonb_build_object('tasks',v_result,'load',coalesce((
    select jsonb_agg(to_jsonb(l)) from (
      select a.assignee_id as id,count(*) as n,coalesce(sum(a.duration_minutes),0) as mins,
        bool_or(a.duration_minutes is null) as unknown,
        count(*) filter(where h.paused is null and h.until_at>now()) as working
      from public.assignments a left join public.quest_home h on h.member_id=a.assignee_id and h.task=a.id
      where a.family_id=m.family_id and a.assignee_id is not null and a.status in ('pending','rejected')
        and (a.due_date=v_day or a.assignee_id=m.id or a.created_by=m.id or public.is_admin())
        and (a.due_date is null or a.due_date<=v_day) and a.personal_work_mode is distinct from 'together'
      group by a.assignee_id
    ) l
  ),'[]'),'series',coalesce((
    select jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'days',t.weekdays,'repeat',t.recurrence,
      'category',t.category,'time',t.due_time,'duration',t.duration_minutes,'approval',t.approval,
      'cycle',t.cycle,'locked',t.economy_daily or t.created_by is null,'owner',t.assignee_id) order by t.title)
    from public.task_templates t where t.family_id=m.family_id and t.active and t.recurrence<>'none'
    and (t.assignee_id=m.id or t.created_by=m.id or public.is_admin() or (t.assignee_id is null and t.cycle is null)
      or t.cycle->'people' ? m.id::text or t.cycle->'people'='[]'::jsonb)
    and (t.id not between '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid
      or not exists(select from public.family_economy where family_id=m.family_id and starts_on<=v_day))
  ),'[]'));

end;
$$;
create or replace function public.hub_series(p_id uuid,p_rule jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare fam uuid:=public.current_family_id(); today date; mins int:=(p_rule->>'duration')::int;
 days smallint[]; first_id uuid; start_day date:=(p_rule->>'start')::date;
begin
 if not public.is_admin() or fam is null then raise exception 'Недостаточно прав'; end if;
 if p_id is not null then
   perform 1 from public.task_templates where id=p_id and family_id=fam and active and not economy_daily and created_by is not null for update;
   if not found then raise exception 'Серия защищена'; end if;
   if p_rule is null then update public.task_templates set active=false where id=p_id; return; end if;
 end if;
 select (now() at time zone timezone)::date into today from public.families where id=fam;
 days:=array(select jsonb_array_elements_text(p_rule->'days')::smallint);
 first_id:=(p_rule->'people'->>0)::uuid;
 if not coalesce(length(trim(p_rule->>'title')) between 1 and 100 and length(p_rule->>'category') between 1 and 50
   and p_rule->>'mode' in ('interval','week','month','year','after') and start_day>=today and isfinite(start_day)
   and p_rule->>'order' in ('turn','weekday')
   and (coalesce(p_rule->>'away','')='' or ((p_rule->'people') ? (p_rule->>'away') and (p_rule->>'until')::date>=today and jsonb_array_length(p_rule->'people')>1))
   and (p_rule->>'interval')::int between 1 and 365 and p_rule->>'approval' in ('review','auto')
   and jsonb_typeof(p_rule->'people')='array' and jsonb_array_length(p_rule->'people')<=50
   and (p_rule->>'mode'<>'week' or (cardinality(days)>0 and days <@ array[1,2,3,4,5,6,7]::smallint[])),false)
   or exists(select from jsonb_array_elements_text(p_rule->'people') x where not exists(
     select from public.members where id=x::uuid and family_id=fam and deleted_at is null))
   or length(p_rule::text)>4000 then raise exception 'Проверь расписание и участников'; end if;
 if p_id is null then
   insert into public.task_templates(family_id,created_by,title) values(fam,public.current_member_id(),p_rule->>'title') returning id into p_id;
 end if;
 update public.task_templates set title=trim(p_rule->>'title'),category=p_rule->>'category',duration_minutes=mins,
   base_weight=public.coins_for_task_minutes(mins),approval=p_rule->>'approval',assignee_id=first_id,
   recurrence=case when p_rule->>'mode'='interval' and p_rule->>'interval'='1' then 'daily' else 'weekly' end,
   weekdays=days,due_time=(p_rule->>'time')::time,cycle=p_rule where id=p_id;
 if start_day=today then perform public.materialize_daily(fam,today); end if;
end $$;

revoke all on function public.hub_log(),public.hub_day(public.task_templates,date),public.hub_owner(public.task_templates,date) from public,anon,authenticated;
revoke all on function public.task_hub(),public.hub_detail(uuid,text,text),public.hub_start(uuid,bigint,int),public.hub_series(uuid,jsonb) from public,anon;
grant execute on function public.task_hub(),public.hub_detail(uuid,text,text),public.hub_start(uuid,bigint,int),public.hub_series(uuid,jsonb) to authenticated;

-- Вся группа подтверждается одной транзакцией с повторным расчётом наград.
create or replace function public.hub_approve(p_items jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare item jsonb;
begin
 if not public.can_cancel_tasks() or jsonb_array_length(p_items) not between 1 and 30 then raise exception 'Проверь выбор'; end if;
 for item in select value from jsonb_array_elements(p_items) order by value->>'id' loop
   perform public.camp_review_assignment((item->>'id')::uuid,(item->>'submitted_at')::timestamptz,item->'people',null);
 end loop;
end $$;
revoke all on function public.hub_approve(jsonb) from public,anon;
grant execute on function public.hub_approve(jsonb) to authenticated;

-- Дополнительный выбор сцены сохраняется вместе с делом, включая повтор запроса.
create or replace function public.hub_create(
  p_id uuid,p_title text,p_description text,p_category text,p_image text,p_mode text,
  p_date date,p_time time,p_assignee uuid,p_duration integer,p_effect text
) returns uuid language plpgsql security definer set search_path=public as $$
declare task uuid;
begin
 task:=public.create_timed_family_task(p_id,p_title,p_description,p_category,p_image,p_mode,p_date,p_time,p_assignee,p_duration);
 if exists(select from public.assignments where id=task and home_effect is null) then
   perform public.hub_detail(task,'effect',p_effect);
 end if;
 return task;
end $$;
revoke all on function public.hub_create(uuid,text,text,text,text,text,date,time,uuid,int,text) from public,anon;
grant execute on function public.hub_create(uuid,text,text,text,text,text,date,time,uuid,int,text) to authenticated;
