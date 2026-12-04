create table if not exists public.member_family_push_preferences (
  member_id uuid primary key references public.members(id) on delete cascade,
  mode text not null check (mode in ('all','important','digest'))
);

create table if not exists public.family_push_digest_events (
  member_id uuid not null references public.members(id) on delete cascade,
  send_after timestamptz not null,
  event_key text not null,
  category text not null check (category in ('task','help','reward','other')),
  primary key (member_id, send_after, event_key)
);
create index if not exists family_push_digest_due on public.family_push_digest_events(send_after);
alter table public.member_family_push_preferences enable row level security;
alter table public.family_push_digest_events enable row level security;
revoke all on public.member_family_push_preferences, public.family_push_digest_events
  from public, anon, authenticated;

alter table public.family_push_outbox add column if not exists important boolean not null default false;
alter table public.family_push_outbox add column if not exists digest boolean not null default false;
alter table public.family_push_outbox add column if not exists release_notice boolean not null default false;

create table if not exists public.family_push_releases (
  family_id uuid not null references public.families(id) on delete cascade,
  release_id text not null,
  announced_at timestamptz not null default now(),
  primary key (family_id, release_id)
);
alter table public.family_push_releases enable row level security;
revoke all on public.family_push_releases from public, anon, authenticated;

create or replace function public.my_family_push_mode()
returns text language sql stable security definer set search_path = public
as $$
  select coalesce((select mode from public.member_family_push_preferences
    where member_id = public.current_member_id()), 'all');
$$;

create or replace function public.set_my_family_push_mode(p_mode text)
returns text language plpgsql security definer set search_path = public
as $$
declare v_member uuid := public.current_member_id();
begin
  if v_member is null then raise exception 'Сначала войди в игру'; end if;
  if p_mode is null or p_mode not in ('all','important','digest') then
    raise exception 'Выбери один из трёх режимов уведомлений';
  end if;
  insert into public.member_family_push_preferences(member_id,mode)
  values(v_member,p_mode) on conflict(member_id) do update set mode=excluded.mode;
  if p_mode <> 'digest' then delete from public.family_push_digest_events where member_id=v_member; end if;
  update public.family_push_outbox set finished_at=now(),outcome='mode_changed'
    where member_id=v_member and finished_at is null and request_id is null and not release_notice and not (
      (p_mode='digest' and digest) or (p_mode='all' and not digest)
      or (p_mode='important' and not digest and important));
  return p_mode;
end;
$$;

create or replace function public.family_push_digest_time(p_at timestamptz, p_zone text)
returns timestamptz language sql stable set search_path = public
as $$
  select ((p_at at time zone p_zone)::date + time '20:00' +
    case when (p_at at time zone p_zone)::time >= time '20:00' then interval '1 day' else interval '0' end
  ) at time zone p_zone;
$$;

create or replace function public.queue_family_action(
  p_family uuid, p_actor uuid, p_key text, p_action text, p_url text, p_category text, p_important uuid[]
)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_name text;
  v_due timestamptz;
  v_key text := p_key || ':' || txid_current()::text;
  v_queued integer;
begin
  select m.display_name, public.family_push_digest_time(now(),f.timezone) into v_name,v_due
  from public.members m join public.families f on f.id=m.family_id
  where m.id=p_actor and m.family_id=p_family and m.deleted_at is null;
  if not found then return; end if;

  insert into public.family_push_digest_events(member_id,send_after,event_key,category)
  select m.id,v_due,v_key,p_category
  from public.member_family_push_preferences pref join public.members m on m.id=pref.member_id
  where m.family_id=p_family and m.deleted_at is null and pref.mode='digest'
  on conflict do nothing;

  insert into public.family_push_outbox(subscription_id,member_id,dedupe_key,title,body,url,important)
  select s.id,m.id,v_key,'FamilyQuest · ' || v_name,left(p_action,240),p_url,
    p_important is null or coalesce(m.id = any(p_important),false)
  from public.push_subscriptions s join public.members m on m.id=s.member_id
  left join public.member_family_push_preferences pref on pref.member_id=m.id
  where m.family_id=p_family and m.deleted_at is null and
    (coalesce(pref.mode,'all')='all' or (pref.mode='important' and
      (p_important is null or m.id=any(p_important))))
  on conflict(subscription_id,dedupe_key) do nothing;
  get diagnostics v_queued = row_count;
  if v_queued>0 then perform public.dispatch_family_push(); end if;
end;
$$;

-- Совместимость с проверочными вызовами и прежней сигнатурой.
create or replace function public.queue_family_action(
  p_family uuid,p_actor uuid,p_key text,p_action text,p_url text default './#/feed'
)
returns void language sql security definer set search_path = public
as $$
  select public.queue_family_action(p_family,p_actor,p_key,p_action,p_url,'other',array[]::uuid[]);
$$;

create or replace function public.enqueue_family_push_digests(p_at timestamptz default now())
returns integer language plpgsql security definer set search_path = public
as $$
declare v_queued integer;
begin
  -- Повторный запуск оставляет одну запись на устройство и окно сводки.
  if not pg_try_advisory_xact_lock(109698, 31) then return 0; end if;
  delete from public.family_push_digest_events where send_after < p_at - interval '7 days';
  with due as (
    delete from public.family_push_digest_events e
    using public.member_family_push_preferences pref, public.members m
    where e.member_id=m.id and m.id=pref.member_id and pref.mode='digest' and m.deleted_at is null
      and e.send_after<=p_at and exists (select 1 from public.push_subscriptions where member_id=m.id)
    returning e.member_id,e.send_after,e.category
  ), summary as (
    select member_id,max(send_after) as latest,count(*) as total,
      count(*) filter(where category='task') as tasks,
      count(*) filter(where category='help') as help,
      count(*) filter(where category='reward') as rewards,
      count(*) filter(where category='other') as other
    from due group by member_id
  )
  insert into public.family_push_outbox(subscription_id,member_id,dedupe_key,title,body,url,digest)
  select s.id,d.member_id,'digest:' || extract(epoch from d.latest)::bigint::text,
    'FamilyQuest · Сводка за день',
    concat_ws(' · ', 'Событий: ' || d.total,
      case when d.tasks>0 then 'Дела: ' || d.tasks end,
      case when d.help>0 then 'Помощь: ' || d.help end,
      case when d.rewards>0 then 'Призы: ' || d.rewards end,
      case when d.other>0 then 'Другое: ' || d.other end),
    './#/feed',true
  from summary d join public.push_subscriptions s on s.member_id=d.member_id
  on conflict(subscription_id,dedupe_key) do nothing;
  get diagnostics v_queued = row_count;
  return v_queued;
end;
$$;

-- Вызывается только после проверки опубликованной версии.
create or replace function public.announce_family_release(
  p_family uuid, p_release text, p_body text
)
returns integer language plpgsql security definer set search_path = public
as $$
declare v_queued integer;
begin
  if p_release is null or p_release !~ '^[a-z0-9][a-z0-9-]{0,79}$'
    or p_body is null or btrim(p_body)='' then
    raise exception 'Укажи название версии и текст объявления';
  end if;
  insert into public.family_push_releases(family_id,release_id) values(p_family,p_release)
  on conflict do nothing;
  if not found then return 0; end if;
  insert into public.family_push_outbox(subscription_id,member_id,dedupe_key,title,body,url,important,release_notice)
  select s.id,m.id,'release:' || p_release,'FamilyQuest · Что нового',left(btrim(p_body),240),'./#/whats-new',true,true
  from public.push_subscriptions s join public.members m on m.id=s.member_id
  where m.family_id=p_family and m.deleted_at is null
  on conflict do nothing;
  get diagnostics v_queued = row_count;
  if v_queued>0 then perform public.dispatch_family_push(); end if;
  return v_queued;
end;
$$;

revoke all on function public.family_push_digest_time(timestamptz,text),
  public.queue_family_action(uuid,uuid,text,text,text,text,uuid[]),
  public.queue_family_action(uuid,uuid,text,text,text),
  public.enqueue_family_push_digests(timestamptz), public.announce_family_release(uuid,text,text)
  from public,anon,authenticated;
revoke all on function public.my_family_push_mode(), public.set_my_family_push_mode(text) from public,anon;
grant execute on function public.my_family_push_mode(), public.set_my_family_push_mode(text) to authenticated;

do $schedule$
declare v_job bigint;
begin
  if exists(select from pg_extension where extname='pg_cron') then
    for v_job in select jobid from cron.job where jobname='fq-family-digest'
    loop perform cron.unschedule(v_job); end loop;
    perform cron.schedule('fq-family-digest','* * * * *','select public.enqueue_family_push_digests();');
  end if;
exception when others then raise notice 'Настройте fq-family-digest в pg_cron: %',sqlerrm;
end;
$schedule$;

create or replace function public.dispatch_family_push()
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  settings jsonb;
  item record;
  response record;
  result jsonb;
  request bigint;
  queued integer:=0;
begin
  select value into settings from public.app_settings where key='push_function';
  if coalesce(settings->>'url','')='' or coalesce(settings->>'secret','')=''
    or coalesce(settings->>'jwt','')=''
  then return jsonb_build_object('configured',false,'queued',0); end if;

  for item in select o.* from public.family_push_outbox o
    where o.finished_at is null and o.request_id is not null
    order by o.id limit 100 for update skip locked
  loop
    select status_code,content,timed_out into response from net._http_response where id=item.request_id;
    if not found then
      if item.requested_at > now()-interval '2 minutes' then continue; end if;
      result:=null;
    else
      begin result:=response.content::jsonb; exception when others then result:=null; end;
      if response.status_code=200 and not coalesce(response.timed_out,false)
        and jsonb_typeof(result->'sent')='number' and jsonb_typeof(result->'errors')='array'
        and jsonb_array_length(result->'errors')=0 and jsonb_typeof(result->'sent')='number'
        and (result->>'sent')::int between 0 and 1
      then
        update public.family_push_outbox set finished_at=now(),
          outcome=case when (result->>'sent')::int>0 then 'sent' else 'device_unavailable' end
          where id=item.id;
        continue;
      end if;
    end if;
    update public.family_push_outbox set request_id=null,
      next_attempt_at=now()+make_interval(secs=>least(300,30*attempts)),
      finished_at=case when attempts>=5 then now() end,
      outcome=case when attempts>=5 then 'failed' else 'retry' end
      where id=item.id;
  end loop;

  for item in select o.*,s.endpoint from public.family_push_outbox o
    join public.push_subscriptions s on s.id=o.subscription_id
    join public.members m on m.id=o.member_id
    left join public.member_family_push_preferences pref on pref.member_id=m.id
    where o.finished_at is null and o.request_id is null and o.next_attempt_at<=now()
      and (o.release_notice or case coalesce(pref.mode,'all')
        when 'digest' then o.digest
        when 'important' then not o.digest and o.important
        else not o.digest end)
      and s.member_id=o.member_id and m.deleted_at is null and o.attempts<5
    order by o.id limit 50 for update of o skip locked
  loop
    request:=net.http_post(
      url:=settings->>'url',
      body:=jsonb_build_object('items',jsonb_build_array(jsonb_build_object(
        'member_id',item.member_id,'endpoint',item.endpoint,'title',item.title,
        'body',item.body,'url',item.url))),
      headers:=jsonb_build_object('Content-Type','application/json',
        'x-push-secret',settings->>'secret','Authorization','Bearer ' || (settings->>'jwt')),
      timeout_milliseconds:=15000
    );
    update public.family_push_outbox set request_id=request,requested_at=now(),attempts=attempts+1
      where id=item.id;
    queued:=queued+1;
  end loop;
  delete from public.family_push_outbox where created_at<now()-interval '7 days';
  return jsonb_build_object('configured',true,'queued',queued);
exception when others then
  -- Вложенная транзакция отправки откатится. Уже записанные события сохранятся для повтора.
  return jsonb_build_object('configured',true,'queued',0,'error','delivery_temporarily_unavailable');
end;
$$;

create or replace function public.notify_family_action()
returns trigger language plpgsql security definer set search_path=public
as $$
declare
  n jsonb;
  o jsonb:='{}'::jsonb;
  v_actor uuid:=public.current_member_id();
  v_family uuid;
  v_key text;
  v_action text;
  v_url text:='./#/feed';
  v_title text;
  v_person text;
  v_task public.assignments;
  v_level integer;
  v_previous integer;
  v_category text := 'other';
  v_targets uuid[] := array[]::uuid[];
  v_owner uuid;
begin
  if tg_op='DELETE' and tg_table_name not in ('task_participants','reactions','profile_likes')
  then return null; end if;
  if tg_op='DELETE' then n:=to_jsonb(old); else n:=to_jsonb(new); end if;
  if tg_op='UPDATE' then
    o:=to_jsonb(old);
    if n=o then return null; end if;
  end if;
  v_family:=(n->>'family_id')::uuid;
  v_key:=tg_table_name || ':' || coalesce(n->>'id',n->>'assignment_id',n->>'feed_id',n->>'target_id','');
  v_title:=coalesce(n->>'title','дело');
  case tg_table_name
  when 'assignments' then
    v_url:='./#/today';
    if tg_op='INSERT' then
      if n->>'source'<>'manual' then return null; end if;
      if (n->>'due_date')::date > (select (now() at time zone timezone)::date from public.families where id=v_family)
      then v_action:='запланировал дело «' || v_title || '» на ' || to_char((n->>'due_date')::date,'DD.MM');
      else v_action:='создал дело «' || v_title || '»'; end if;
    elsif n->>'status' is distinct from o->>'status' then
      v_action:=case n->>'status'
        when 'submitted' then 'отправил на проверку'
        when 'approved' then 'подтвердил выполнение'
        when 'rejected' then 'вернул на доработку'
        when 'cancelled' then 'отменил'
        when 'missed' then 'пропустил'
        else null end;
      if v_action is null then return null; end if;
      v_action:=v_action || ' дело «' || v_title || '»';
      if n->>'status'='approved' and coalesce((n->>'coins_awarded')::int,0)>0
      then v_action:=v_action || ' · награда ' || (n->>'coins_awarded') || ' 🪙'; end if;
    elsif n->>'assignee_id' is distinct from o->>'assignee_id' then
      v_action:=case when n->>'assignee_id' is null then 'вернул в общий список'
        when n->>'assignee_id'=v_actor::text then 'взял'
        else 'назначил исполнителя на' end || ' дело «' || v_title || '»';
    elsif (n->'due_date',n->'due_at') is distinct from (o->'due_date',o->'due_at') then
      v_action:='изменил срок дела «' || v_title || '»';
    elsif (n->'title',n->'description',n->'category',n->'task_image',n->'weight')
      is distinct from (o->'title',o->'description',o->'category',o->'task_image',o->'weight') then
      v_action:='отредактировал дело «' || v_title || '»';
    end if;
  when 'task_participants' then
    select * into v_task from public.assignments where id=(n->>'assignment_id')::uuid;
    v_family:=v_task.family_id; v_url:='./#/today';
    if coalesce((n->>'assigned_only')::boolean,false) then return null; end if;
    v_key:=v_key || ':' || (n->>'member_id');
    if tg_op='INSERT' then v_action:='присоединился к делу «' || v_task.title || '»';
    elsif tg_op='DELETE' and v_task.status='pending' then v_action:='вышел из дела «' || v_task.title || '»';
    elsif tg_op='UPDATE' and o->>'finished_at' is null and n->>'finished_at' is not null then
      v_action:='выполнил свою часть дела «' || v_task.title || '»';
    end if;
  when 'feed' then
    if n->>'kind'='achievement' then
      select display_name into v_person from public.members where id=(n->>'subject_id')::uuid;
      v_action:=coalesce(v_person,'Участник') || ' получил значок «' || (n->'payload'->>'title') || '»';
      v_url:='./#/levels';
    elsif n->>'kind'='member_joined' then v_action:='присоединился к семье';
    else return null; end if;
    v_actor:=coalesce(v_actor,(n->>'actor_id')::uuid);
  when 'economy_help' then
    select title into v_title from public.assignments where id=(n->>'assignment_id')::uuid;
    v_url:='./#/today';
    if tg_op='INSERT' then v_action:='нажал Красную кнопку по делу «' || v_title || '»';
    elsif n->>'status' is distinct from o->>'status' then
      v_action:=case n->>'status'
        when 'accepted' then 'подтвердил помощь'
        when 'closed' then 'завершил помощь'
        when 'refunded' then 'отменил запрос помощи'
      end || ' по делу «' || v_title || '»';
    end if;
  when 'redemptions' then
    select r.family_id,coalesce(n->>'reward_title',r.title) into v_family,v_title
      from public.rewards r where r.id=(n->>'reward_id')::uuid;
    v_url:='./#/rewards';
    if tg_op='INSERT' then v_action:='выбрал приз «' || v_title || '»';
    elsif n->>'recipient_id' is distinct from o->>'recipient_id' then
      select display_name into v_person from public.members where id=(n->>'recipient_id')::uuid;
      v_action:='подарил приз «' || v_title || '» участнику ' || v_person;
    elsif n->>'status' is distinct from o->>'status' then
      v_action:=case n->>'status' when 'delivered' then 'выдал' when 'rejected' then 'отклонил' else 'подтвердил' end
        || ' приз «' || v_title || '»';
    elsif n->>'used_at' is distinct from o->>'used_at' then v_action:='использовал право «' || v_title || '»';
    end if;
  when 'achievement_gifts', 'period_reward_proposals' then
    v_url:='./#/rewards';
    if tg_op='INSERT' then v_action:='предложил приз «' || v_title || '»';
    elsif n->>'status' is distinct from o->>'status' then
      v_action:=case n->>'status' when 'approved' then 'одобрил' when 'rejected' then 'отклонил'
        when 'claimed' then 'получил' when 'delivered' then 'выдал' end || ' подарок «' || v_title || '»';
    end if;
  when 'reactions' then
    select family_id into v_family from public.feed where id=(n->>'feed_id')::bigint;
    v_key:=v_key || ':' || (n->>'member_id') || ':' || (n->>'emoji');
    v_action:=case when tg_op='DELETE' then 'убрал реакцию ' else 'поставил реакцию ' end || (n->>'emoji') || ' в ленте';
  when 'profile_likes','profile_wishes' then
    select family_id,display_name into v_family,v_person from public.members where id=(n->>'target_id')::uuid;
    v_key:=v_key || ':' || (n->>'author_id');
    if tg_table_name='profile_wishes' then v_action:='оставил пожелание участнику ' || v_person;
    else v_action:=case when tg_op='DELETE' then 'убрал лайк у участника ' else 'поставил лайк участнику ' end || v_person; end if;
    v_url:='./#/family';
  when 'ledger' then
    if n->>'ref_type'='profile_gift' and (n->>'coins')::int<0 then
      select display_name into v_person from public.members where id=(n->>'ref_id')::uuid;
      v_action:='подарил ' || (-(n->>'coins')::int)::text || ' 🪙 участнику ' || v_person;
      v_url:='./#/family';
    elsif n->>'kind'='adjust' and (n->>'coins')::int<>0 and n->>'ref_type'<>'profile_gift' then
      select display_name into v_person from public.members where id=(n->>'member_id')::uuid;
      v_action:='скорректировал баланс участника ' || v_person || ' на ' || (n->>'coins') || ' 🪙';
      v_url:='./#/progress/history';
    elsif n->>'kind'='bonus' then
      v_actor:=coalesce(v_actor,(n->>'member_id')::uuid);
      v_action:='получил бонус ' || (n->>'coins') || ' 🪙'; v_url:='./#/progress/history';
    end if;
  when 'members' then
    if tg_op='UPDATE' and n->>'xp_total' is distinct from o->>'xp_total' then
      select max(idx) into v_level from public.levels where xp_threshold<=(n->>'xp_total')::int;
      select max(idx) into v_previous from public.levels where xp_threshold<=(o->>'xp_total')::int;
      if v_level>v_previous then
        v_actor:=(n->>'id')::uuid; v_action:='достиг ' || v_level::text || ' уровня'; v_url:='./#/levels';
      end if;
    end if;
  when 'rewards' then
    v_url:='./#/rewards';
    if tg_op='INSERT' then v_action:='добавил приз «' || v_title || '»';
    elsif (n->'title',n->'description',n->'price_coins',n->'active',n->'illustration',n->'period_type',n->'special',n->'audience_member')
      is distinct from (o->'title',o->'description',o->'price_coins',o->'active',o->'illustration',o->'period_type',o->'special',o->'audience_member')
    then v_action:='изменил приз «' || v_title || '»'; end if;
  when 'task_templates' then
    if tg_op='INSERT' then v_action:='добавил повторяющееся дело «' || v_title || '»';
    else v_action:='изменил расписание дела «' || v_title || '»'; end if;
    v_url:='./#/today';
  end case;
  if v_action is not null and v_actor is not null then
    case tg_table_name
    when 'assignments' then
      v_category:='task';
      if n->>'status'='submitted' and o->>'status' is distinct from n->>'status' then
        select member_id into v_owner from public.family_task_owners where family_id=v_family;
        v_targets:=array[v_owner];
      elsif n->>'assignee_id' is distinct from o->>'assignee_id'
        or n->>'status' in ('approved','rejected','cancelled')
        or n->>'due_at' is distinct from o->>'due_at' or n->>'due_date' is distinct from o->>'due_date'
      then
        v_targets:=array[(n->>'assignee_id')::uuid,(o->>'assignee_id')::uuid];
      end if;
    when 'task_participants','task_templates' then v_category:='task';
    when 'economy_help' then
      v_category:='help';
      if tg_op='INSERT' then v_targets:=null;
      else v_targets:=array[(n->>'requester_id')::uuid,(n->>'helper_id')::uuid]; end if;
    when 'redemptions','achievement_gifts','period_reward_proposals' then
      v_category:='reward';
      select member_id into v_owner from public.family_task_owners where family_id=v_family;
      v_targets:=array[v_owner,(n->>'member_id')::uuid,(n->>'recipient_id')::uuid,(n->>'proposer_id')::uuid];
    when 'rewards' then v_category:='reward';
    when 'ledger' then
      if n->>'ref_type'='profile_gift' then v_targets:=array[(n->>'ref_id')::uuid]; end if;
    else null;
    end case;
    perform public.queue_family_action(v_family,v_actor,v_key,v_action,v_url,v_category,v_targets);
  end if;
  return null;
end;
$$;
