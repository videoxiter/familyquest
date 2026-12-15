-- Общие списки и согласованные действия. Клиент передаёт версию открытой записи.
create table if not exists public.family_days(
 id uuid primary key, family_id uuid not null references public.families on delete cascade,
 author uuid not null references public.members on delete cascade,
 kind text not null, title text not null, note text not null default '', day date,
 target uuid references public.members on delete cascade,
 details jsonb not null default '{}', state text not null default 'open',
 revision int not null default 0, stamp timestamptz not null default now(), deadline timestamptz
);
create index if not exists family_days_family on public.family_days(family_id,stamp desc);
alter table public.family_days enable row level security;
revoke all on public.family_days from public,anon,authenticated;

create table if not exists public.family_minutes(
 member_id uuid references public.members on delete cascade,
 task uuid references public.assignments on delete cascade,
 started timestamptz, seconds int not null default 0, primary key(member_id,task)
);
alter table public.family_minutes enable row level security;
revoke all on public.family_minutes from public,anon,authenticated;
create or replace function public.life_watch_timer() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if old.task is not null and old.paused is null then
   update public.family_minutes set seconds=seconds+greatest(0,extract(epoch from least(now(),old.until_at)-started)::int),
     started=null where member_id=old.member_id and task=old.task and started is not null;
 end if;
 if new.task is not null and new.paused is null then
   insert into public.family_minutes(member_id,task,started) values(new.member_id,new.task,now())
   on conflict(member_id,task) do update set started=now();
 end if;
 return null;
end $$;
drop trigger if exists life_clock on public.quest_home;
create trigger life_clock after update of task,paused,until_at on public.quest_home for each row execute function public.life_watch_timer();
revoke all on function public.life_watch_timer() from public,anon,authenticated;

create or replace function public.life_state(p_span int default 7) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare fam uuid:=public.current_family_id(); me uuid:=public.current_member_id(); today date; zone text;
begin
 select timezone,(now() at time zone timezone)::date into zone,today from public.families where id=fam;
 if me is null then raise exception 'Войди в семью'; end if;
 return jsonb_build_object('now',now(),'day',today,'items',coalesce((
 select jsonb_agg(to_jsonb(d)-'family_id' order by stamp desc) from public.family_days d where family_id=fam
 and (kind<>'offer' or me in (author,target))
 and (kind<>'capsule' or day<=today or author=me)
 and (state<>'closed' or stamp>now()-interval '30 days')),'[]'),
 'members',(select jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name,'role',m.role,
 'done',z.done,'minutes',z.minutes,'timed',z.timed,'unknown',z.unknown,'helped',
 (select count(*) from public.economy_help h join public.assignments a on a.id=h.assignment_id where h.helper_id=m.id
 and h.status='closed' and (a.decided_at at time zone zone)::date between today-least(366,greatest(1,p_span))+1 and today)))
 from public.members m cross join lateral (
 select count(*) done,coalesce(sum(case when f.seconds>=60 then round(f.seconds/60.0) else a.duration_minutes end),0) minutes,
 coalesce(sum(f.seconds),0) timed,count(*) filter(where coalesce(f.seconds,0)<60 and a.duration_minutes is null) unknown
 from public.assignments a left join public.family_minutes f on f.task=a.id and f.member_id=m.id
 where a.assignee_id=m.id and a.family_id=fam and a.status='approved'
 and (a.decided_at at time zone zone)::date between today-least(366,greatest(1,p_span))+1 and today
 )z where m.family_id=fam and m.deleted_at is null));
end $$;

create or replace function public.life_change(p_id uuid,p_op text,p_rev int,p_data jsonb default '{}')
returns void language plpgsql security definer set search_path=public as $$
declare me uuid:=public.current_member_id(); fam uuid:=public.current_family_id(); d public.family_days;
 today date; zone text; admin boolean:=public.is_admin(); owner boolean; msg text; dest text;
 audience uuid[]; important_for uuid[]:='{}'; minutes int; idx int; x jsonb; tid uuid; peer uuid; a public.assignments;
begin
 select timezone,(now() at time zone timezone)::date into zone,today from public.families where id=fam;
 if me is null or fam is null or p_id is null or p_data is null or jsonb_typeof(p_data)<>'object' or length(p_data::text)>10000
 then raise exception 'Проверь данные'; end if;
 if p_op='create' then
   d.id:=p_id; d.family_id:=fam; d.author:=me; d.kind:=p_data->>'kind'; d.title:=trim(p_data->>'title');
   d.day:=(p_data->>'day')::date; d.note:=coalesce(p_data->>'note',''); d.target:=(p_data->>'target')::uuid;
   d.state:='open';d.revision:=0;d.stamp:=now();
   if d.kind is null or d.kind not in ('mission','list','stock','menu','recipe','event','thanks','council','skill','capsule','room','wish','offer','limit','project','promise','story')
    or coalesce(length(d.title),0) not between 1 and 120 or length(d.note)>1800 or not isfinite(d.day)
    or (d.kind in ('event','capsule','menu','limit') and d.day is null)
    or (d.kind in ('offer','promise','thanks','limit','skill') and d.target is null)
    or (d.target is not null and not exists(select from public.members where family_id=fam and id=d.target and deleted_at is null))
    or (d.kind='limit' and not admin and d.target<>me)
    or (d.kind='capsule' and d.day<=today)
   then raise exception 'Укажи название, дату и участника'; end if;
   d.details:=jsonb_build_object('votes','[]'::jsonb,'members','[]'::jsonb,'value',left(p_data->>'value',80),'extra',left(p_data->>'extra',120));
   if d.kind in ('mission','project') then
     minutes:=coalesce((p_data->>'minutes')::int,15);
     if minutes not between 1 and 240 then raise exception 'Проверь длительность'; end if;
     select jsonb_agg(jsonb_build_object('text',left(trim(line),100))) into x
       from regexp_split_to_table(d.note,E'\n') line where trim(line)<>'';
     if x is null or jsonb_array_length(x)>30 then raise exception 'Добавь от 1 до 30 этапов'; end if;
     d.details:=d.details||jsonb_build_object('steps',x,'minutes',minutes,'members',jsonb_build_array(me));
   elsif d.kind='offer' then
     tid:=(p_data->>'task')::uuid; peer:=(p_data->>'other')::uuid;
     if d.target=me or not exists(select from public.assignments where id=tid and family_id=fam and assignee_id=me
       and status='pending' and personal_work_mode is distinct from 'together') or (peer is not null and not exists(
       select from public.assignments where id=peer and family_id=fam and assignee_id=d.target and status='pending'
       and personal_work_mode is distinct from 'together' and (created_by=me or admin)))
     then raise exception 'Проверь доступ к заданиям'; end if;
     select title into d.title from public.assignments where id=tid;
     d.details:=jsonb_build_object('task',tid,'other',peer,'otherTitle',(select title from public.assignments where id=peer));
   elsif d.kind='limit' then
     if coalesce((p_data->>'minutes')::int,-1) not between 0 and 1440 then raise exception 'Проверь лимит'; end if;
     d.details:=d.details||jsonb_build_object('minutes',(p_data->>'minutes')::int);
   end if;
   insert into public.family_days select d.* on conflict(id) do nothing;
   if not found then return; end if;
   msg:='Добавлено';
 else
   select * into d from public.family_days where id=p_id and family_id=fam and (kind<>'offer' or me in (author,target))
    and (kind<>'capsule' or day<=today or author=me) for update;
   if not found or d.revision is distinct from p_rev or d.state='closed' then raise exception 'Запись изменилась. Обнови список'; end if;
   owner:=admin or me=d.author;
   if p_op='close' and owner then d.state:='closed'; msg:='Завершено';
   elsif p_op='accept' and d.kind='offer' and d.state='open' and d.target=me then
     tid:=(d.details->>'task')::uuid; peer:=(d.details->>'other')::uuid;
     perform 1 from public.assignments where id in (tid,peer) order by id for update;
     for a in select * from public.assignments where id in (tid,peer) loop
       if a.family_id<>fam or a.assignee_id is distinct from (case when a.id=tid then d.author else me end)
        or a.status<>'pending' or a.personal_work_mode='together' or a.title is distinct from (case when a.id=tid then d.title else d.details->>'otherTitle' end)
        or exists(select from public.economy_help where assignment_id=a.id and status in ('open','accepted'))
        or exists(select from public.quest_home where task=a.id and (paused is not null or until_at>now()))
       then raise exception 'Дело изменилось, занято или уже выполняется'; end if;
     end loop;
     if (select count(*) from public.assignments where id in (tid,peer))<>(case when peer is null then 1 else 2 end)
       or not exists(select from public.members where id=d.author and deleted_at is null and family_id=fam)
     then raise exception 'Дело недоступно'; end if;
     update public.assignments set assignee_id=case when id=tid then me else d.author end where id in (tid,peer);
     d.state:='accepted';msg:='Передача принята';
   elsif p_op='decline' and d.kind in ('promise','offer') and d.target=me and d.state='open' then
     d.state:='declined';msg:='Предложение отклонено';
   elsif p_op='accept' and d.kind='promise' and d.target=me and d.state='open' then d.state:='accepted';msg:='Договорённость подтверждена';
   elsif p_op='vote' and d.kind in ('menu','recipe','event','wish','council','story') then
     x:=d.details->'votes';
     if x ? me::text then x:=x-me::text; msg:='Голос отозван'; else x:=x||jsonb_build_array(me);msg:='Новый голос';end if;
     d.details:=jsonb_set(d.details,'{votes}',x);
   elsif p_op='join' and d.kind in ('mission','project') and d.state in ('open','running') and not (d.details->'members' ? me::text) then
     d.details:=jsonb_set(d.details,'{members}',(d.details->'members')||jsonb_build_array(me));msg:='Новый участник';
   elsif p_op='start' and owner and d.kind='mission' and d.state='open' then
     d.deadline:=now()+make_interval(mins=>(d.details->>'minutes')::int);d.state:='running';msg:='Общий таймер запущен';
   elsif p_op in ('take','step','undo') and d.kind in ('mission','project') and d.state in ('open','running') and d.details->'members' ? me::text then
     idx:=(p_data->>'index')::int; x:=d.details->'steps'->idx;
     if x is null or idx<0 or (x->>'who' is not null and x->>'who'<>me::text and not owner)
       or (p_op='take' and x->>'who' is not null) or (p_op='undo')<>(x ? 'done') then raise exception 'Проверь этап';end if;
     if p_op='take' then x:=x||jsonb_build_object('who',me);msg:='Этап взят в работу';
     elsif p_op='undo' then x:=x-'done';msg:='Этап снова открыт';
     else x:=x||jsonb_build_object('who',me,'done',true);msg:='Этап выполнен';end if;
     d.details:=jsonb_set(d.details,array['steps',idx::text],x);
     if not exists(select from jsonb_array_elements(d.details->'steps') s where not (s ? 'done')) then d.state:='done';msg:='Все этапы выполнены!'; end if;
   elsif p_op='advance' and d.kind='skill' and admin and coalesce((d.details->>'level')::int,0)<5 then
     d.details:=d.details||jsonb_build_object('level',coalesce((d.details->>'level')::int,0)+1);msg:='Подтверждена новая ступень';
   elsif p_op='take' and d.kind='list' and d.state='open' and d.target is null then d.target:=me;msg:='Покупку взяли на себя';
   elsif p_op='state' and d.kind in ('stock','list','room') and p_data->>'state'=any(case d.kind
      when 'list' then array['open','bought','missing'] when 'stock' then array['open','low','out'] else array['open','clean','dirty'] end)
      and d.state<>p_data->>'state' then d.state:=p_data->>'state';msg:='Состояние обновлено';
   elsif p_op='edit' and (owner or d.kind in ('list','stock','menu','recipe')) and d.kind not in ('offer','mission','project','skill','limit')
     and length(trim(p_data->>'title')) between 1 and 120 and length(p_data->>'note')<=1800 then
     d.title:=trim(p_data->>'title');d.note:=p_data->>'note';msg:='Изменено';
   else raise exception 'Это действие недоступно';end if;
   update public.family_days set title=d.title,note=d.note,state=d.state,details=d.details,target=d.target,
     deadline=d.deadline,stamp=now(),revision=revision+1 where id=d.id;
 end if;
 if d.kind='offer' then audience:=array[d.author,d.target]; end if;
 if d.kind='capsule' then return; end if;
 if d.kind='mission' and p_op in ('create','start') then important_for:=null;
 else important_for:=array[d.author,d.target];end if;
 dest:=case d.kind when 'mission' then 'Уборка вместе' when 'project' then 'Проекты' when 'list' then 'Покупки'
 when 'stock' then 'Запасы' when 'recipe' then 'Рецепты' when 'menu' then 'Меню' when 'offer' then 'Обмен делами'
 when 'event' then 'Календарь' when 'limit' then 'План дня' when 'room' then 'Комнаты' when 'skill' then 'Навыки'
 when 'thanks' then 'Благодарность' when 'promise' then 'Договорённости' when 'story' then 'Наш мир'
 when 'wish' then 'Желания' else 'Семейный совет' end;
 perform public.life_emit(fam,me,'life:'||p_id||':'||p_op||':'||d.revision,dest||' · '||msg||
 case when d.kind in ('offer','limit','promise','event','thanks','skill') then '' else ' · '||d.title end,
 './#/life?tab='||d.kind,'other',important_for,audience);
end $$;
revoke all on function public.life_state(int),public.life_change(uuid,text,int,jsonb) from public,anon;
grant execute on function public.life_state(int),public.life_change(uuid,text,int,jsonb) to authenticated;

create or replace function public.life_distribute(p_plan jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare fam uuid:=public.current_family_id(); item jsonb; today date;
begin
 if not public.is_admin() or fam is null or jsonb_array_length(p_plan) not between 1 and 150 then raise exception 'Проверь план';end if;
 select (now() at time zone timezone)::date into today from public.families where id=fam;
 for item in select value from jsonb_array_elements(p_plan) order by value->>'task' loop
   update public.assignments set assignee_id=(item->>'member')::uuid
   where id=(item->>'task')::uuid and family_id=fam and assignee_id is null and status='pending'
   and personal_work_mode is distinct from 'together' and (due_date is null or due_date<=today)
   and exists(select from public.members where id=(item->>'member')::uuid and family_id=fam and deleted_at is null);
   if not found then raise exception 'Кто-то уже взял дело или изменился состав семьи. Обнови план'; end if;
 end loop;
end $$;
revoke all on function public.life_distribute(jsonb) from public,anon;
grant execute on function public.life_distribute(jsonb) to authenticated;

-- Персональные обзоры включаются самим участником.
alter table public.life_options add column if not exists morning time;
alter table public.life_options add column if not exists evening time;
create or replace function public.life_brief(p_save boolean default false,p_am time default null,p_pm time default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare me uuid:=public.current_member_id();
begin
 if me is null then raise exception 'Войди в семью'; end if;
 if p_save then
   insert into public.life_options(member_id,morning,evening) values(me,p_am,p_pm)
   on conflict(member_id) do update set morning=p_am,evening=p_pm;
 end if;
 return coalesce((select jsonb_build_object('am',morning,'pm',evening) from public.life_options where member_id=me),'{}');
end $$;
create or replace function public.life_summaries(p_stamp timestamptz default now()) returns integer
language plpgsql security definer set search_path=public as $$
declare n int;
begin
 insert into public.family_push_outbox(subscription_id,member_id,dedupe_key,title,body,url,important)
 select s.id,m.id,'overview:'||slot.typ||':'||local.d,'FamilyQuest · '||slot.label,
 'Осталось дел · '||tasks.n||' · по оценке '||tasks.minutes||' мин · выполнено сегодня '||tasks.done,
 './#/life?tab=plan',true
 from public.life_options opt join public.members m on m.id=opt.member_id and m.deleted_at is null
 join public.families f on f.id=m.family_id join public.push_subscriptions s on s.member_id=m.id
 left join public.member_family_push_preferences pref on pref.member_id=m.id
 cross join lateral (values('am','План дня',opt.morning),('pm','Итоги дня',opt.evening)) slot(typ,label,at_time)
 cross join lateral (select (p_stamp at time zone f.timezone)::date d, (p_stamp at time zone f.timezone)::time t) local
 cross join lateral (select count(*) filter(where status in ('pending','rejected')) n,
   coalesce(sum(duration_minutes) filter(where status in ('pending','rejected')),0) minutes,
   count(*) filter(where status='approved' and (decided_at at time zone f.timezone)::date=local.d) done
   from public.assignments where assignee_id=m.id and family_id=f.id and personal_work_mode is distinct from 'together'
   and (due_date<=local.d or due_date is null)) tasks
 where coalesce(pref.mode,'all')<>'digest' and local.t>=slot.at_time and local.t-slot.at_time<interval '5 minutes'
 and not coalesce(case when opt.quiet_from<opt.quiet_to then local.t>=opt.quiet_from and local.t<opt.quiet_to
 when opt.quiet_from>opt.quiet_to then local.t>=opt.quiet_from or local.t<opt.quiet_to else false end,false)
 on conflict(subscription_id,dedupe_key) do nothing;
 get diagnostics n=row_count;
 if n>0 then perform public.dispatch_family_push();end if;
 return n;
end $$;
revoke all on function public.life_summaries(timestamptz) from public,anon,authenticated;
revoke all on function public.life_brief(boolean,time,time) from public,anon;
grant execute on function public.life_brief(boolean,time,time) to authenticated;
do $$
begin
 if exists(select from pg_extension where extname='pg_cron') then
   perform cron.schedule('fq-life-overview','* * * * *','select public.life_summaries();');
 end if;
end $$;
