-- Очередь для каждого устройства. Ошибка доставки не отменяет игровое действие.
create table if not exists public.family_push_outbox (
  id bigint generated always as identity primary key,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  dedupe_key text not null,
  title text not null,
  body text not null,
  url text not null,
  created_at timestamptz not null default now(),
  requested_at timestamptz,
  request_id bigint,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  finished_at timestamptz,
  outcome text,
  unique(subscription_id,dedupe_key)
);
alter table public.family_push_outbox enable row level security;
revoke all on public.family_push_outbox from public,anon,authenticated;
create index if not exists family_push_outbox_pending on public.family_push_outbox(next_attempt_at)
where finished_at is null;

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
    where o.finished_at is null and o.request_id is null and o.next_attempt_at<=now()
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

create or replace function public.queue_family_action(
  p_family uuid,p_actor uuid,p_key text,p_action text,p_url text default './#/feed'
)
returns void language plpgsql security definer set search_path=public
as $$
declare v_name text;
begin
  select display_name into v_name from public.members
    where id=p_actor and family_id=p_family and deleted_at is null;
  if not found then return; end if;
  insert into public.family_push_outbox(subscription_id,member_id,dedupe_key,title,body,url)
  select s.id,m.id,p_key || ':' || txid_current()::text,
    'FamilyQuest · ' || v_name,left(p_action,240),p_url
  from public.push_subscriptions s join public.members m on m.id=s.member_id
  where m.family_id=p_family and m.deleted_at is null
  on conflict(subscription_id,dedupe_key) do nothing;
  perform public.dispatch_family_push();
end;
$$;
revoke all on function public.dispatch_family_push(),
  public.queue_family_action(uuid,uuid,text,text,text) from public,anon,authenticated;

do $schedule$
declare v_job bigint;
begin
  if exists(select from pg_extension where extname='pg_cron') then
    for v_job in select jobid from cron.job where jobname='fq-family-push'
    loop perform cron.unschedule(v_job); end loop;
    perform cron.schedule('fq-family-push','* * * * *','select public.dispatch_family_push();');
  end if;
exception when others then raise notice 'Настройте fq-family-push в pg_cron: %',sqlerrm;
end;
$schedule$;
