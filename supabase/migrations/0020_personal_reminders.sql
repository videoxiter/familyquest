create table if not exists public.personal_reminders (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  due_at timestamptz not null,
  done_at timestamptz,
  queued_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.personal_reminders enable row level security;
revoke all on public.personal_reminders from public,anon,authenticated;
create index if not exists personal_reminders_member on public.personal_reminders(member_id,due_at);
create index if not exists personal_reminders_due on public.personal_reminders(due_at)
  where done_at is null and queued_at is null;

create or replace function public.my_reminders()
returns jsonb language sql stable security definer set search_path=public
as $$
  select jsonb_build_object(
    'timezone', f.timezone,
    'push_ready', exists(select from public.app_settings where key='push_function'
      and length(value->>'url')>0 and length(value->>'secret')>0 and length(value->>'jwt')>0)
      and exists(select from pg_extension where extname='pg_net'),
    'items',coalesce((select jsonb_agg(to_jsonb(r) order by (r.done_at is not null),r.due_at) from (
      select id,title,due_at,done_at from public.personal_reminders where member_id=m.id
      order by (done_at is not null),case when done_at is null then due_at end,done_at desc limit 100
    ) r),'[]'::jsonb))
  from public.members m join public.families f on f.id=m.family_id
  where m.id=public.current_member_id();
$$;

create or replace function public.add_personal_reminder(p_title text,p_date date,p_time time)
returns uuid language plpgsql security definer set search_path=public
as $$
declare
  v_me uuid:=public.current_member_id();
  v_due timestamptz;
  v_id uuid;
begin
  if v_me is null then raise exception 'not_member'; end if;
  if coalesce(char_length(btrim(p_title)),0) not between 1 and 120 then raise exception 'invalid_reminder_title'; end if;
  select (p_date+p_time) at time zone timezone into v_due from public.families where id=public.current_family_id();
  if v_due is null or v_due <= now() or not isfinite(v_due) then raise exception 'invalid_reminder_time'; end if;
  perform id from public.members where id=v_me for update;
  if (select count(*) from public.personal_reminders where member_id=v_me and done_at is null)>=100
  then raise exception 'too_many_reminders'; end if;
  insert into public.personal_reminders(member_id,title,due_at)
  values(v_me,btrim(p_title),v_due) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.update_personal_reminder(p_id uuid,p_remove boolean)
returns void language plpgsql security definer set search_path=public
as $$
begin
  if p_remove then
    delete from public.personal_reminders where id=p_id and member_id=public.current_member_id();
  else
    update public.personal_reminders set done_at=coalesce(done_at,now())
    where id=p_id and member_id=public.current_member_id();
  end if;
  if not found then raise exception 'reminder_not_found'; end if;
end;
$$;

create or replace function public.push_test_device(p_endpoint text)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  v_me uuid:=public.current_member_id();
  v_url text;
  v_secret text;
  v_jwt text;
begin
  if v_me is null or not exists(select from public.push_subscriptions where member_id=v_me and endpoint=p_endpoint)
  then raise exception 'push_device_not_registered'; end if;
  select value->>'url',value->>'secret',value->>'jwt' into v_url,v_secret,v_jwt from public.app_settings where key='push_function';
  if coalesce(v_url,'')='' or coalesce(v_secret,'')='' or coalesce(v_jwt,'')='' then return jsonb_build_object('error','Отправка уведомлений на сервере не настроена'); end if;
  delete from public.push_log where member_id=v_me and dedupe_key='test:' || md5(p_endpoint)
    and created_at<now()-interval '30 seconds';
  insert into public.push_log(member_id,dedupe_key) values(v_me,'test:' || md5(p_endpoint)) on conflict do nothing;
  if not found then return jsonb_build_object('error','Повтори через 30 секунд'); end if;
  perform net.http_post(url:=v_url,body:=jsonb_build_object('items',jsonb_build_array(jsonb_build_object(
      'member_id',v_me,'endpoint',p_endpoint,'title','FamilyQuest','body','Проверка уведомлений','url','./#/reminders'
    ))),headers:=jsonb_build_object('Content-Type','application/json','x-push-secret',v_secret,'Authorization','Bearer ' || v_jwt),timeout_milliseconds:=15000);
  return jsonb_build_object('queued',true);
exception when undefined_function or invalid_schema_name then
  return jsonb_build_object('error','Отправка уведомлений на сервере не настроена');
end;
$$;

revoke all on function public.my_reminders(),public.add_personal_reminder(text,date,time),
  public.update_personal_reminder(uuid,boolean),public.push_test_device(text) from public,anon;
grant execute on function public.my_reminders(),public.add_personal_reminder(text,date,time),
  public.update_personal_reminder(uuid,boolean),public.push_test_device(text) to authenticated;

create or replace function public.push_tick()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
  v_jwt text;
  v_tz text;
  v_items jsonb := '[]'::jsonb;
  v_cleaned int := 0;
  v_reminders jsonb;
begin
  select value ->> 'url', value ->> 'secret', value ->> 'jwt'
    into v_url, v_secret, v_jwt
  from public.app_settings where key = 'push_function';

  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' or coalesce(v_jwt, '') = '' then
    return jsonb_build_object('skipped', true, 'reason', 'push_function не настроен');
  end if;

  select timezone into v_tz from public.families order by created_at limit 1;
  v_tz := coalesce(v_tz, 'Europe/Moscow');

  with candidates as (
    select a.id, a.assignee_id, a.title, a.due_at
    from public.assignments a
    where a.status = 'pending'
      and a.assignee_id is not null
      and a.due_at is not null
      and a.due_at between now() and now() + interval '60 minutes'
      and not exists (
        select 1 from public.push_log l
        where l.member_id = a.assignee_id
          and l.dedupe_key = 'due:' || a.id::text
      )
  ), logged as (
    insert into public.push_log (member_id, dedupe_key)
    select c.assignee_id, 'due:' || c.id::text from candidates c
    on conflict do nothing
    returning member_id, dedupe_key
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'member_id', c.assignee_id,
           'title', 'Скоро дедлайн',
           'body', c.title || ' — до ' || to_char(c.due_at at time zone v_tz, 'HH24:MI'),
           'url', './#/today'
         )), '[]'::jsonb)
    into v_items
  from candidates c
  join logged l on l.dedupe_key = 'due:' || c.id::text;

  with due as (
    select r.id from public.personal_reminders r join public.members m on m.id=r.member_id
    where r.done_at is null and r.queued_at is null
      and r.due_at <= now() and r.due_at > now()-interval '1 day'
      and m.deleted_at is null
      and exists(select from public.push_subscriptions where member_id=r.member_id)
    order by r.due_at limit 100 for update of r skip locked
  ), queued as (
    update public.personal_reminders r set queued_at=now() from due where r.id=due.id
    returning r.member_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('member_id',member_id,'title','FamilyQuest',
    'body','Пора посмотреть личное напоминание','url','./#/reminders')),'[]'::jsonb)
  into v_reminders from (select distinct member_id from queued) members;
  v_items := v_items || v_reminders;

  delete from public.push_log where created_at < now() - interval '14 days';
  get diagnostics v_cleaned = row_count;

  if v_items = '[]'::jsonb then
    return jsonb_build_object('sent', 0, 'cleaned', v_cleaned);
  end if;

  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('items', v_items),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-secret', v_secret,
      'Authorization', 'Bearer ' || v_jwt
    ),
    timeout_milliseconds := 15000
  );

  return jsonb_build_object('sent', jsonb_array_length(v_items), 'cleaned', v_cleaned);
exception
  when undefined_function then
    return jsonb_build_object('error', 'pg_net не включён');
  when others then
    return jsonb_build_object('error', sqlerrm);
end;
$$;
