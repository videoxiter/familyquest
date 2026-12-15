-- Квитанция и действие фиксируются в одной транзакции. Тексты и вложения здесь не хранятся.
create table if not exists public.sync_receipts(
 member uuid references public.members on delete cascade,
 request uuid not null, operation text not null, fingerprint text not null,
 result jsonb, created_at timestamptz not null default now(), primary key(member,request)
);
alter table public.sync_receipts enable row level security;
revoke all on public.sync_receipts from public,anon,authenticated;

create or replace function public.sync_action(p_member uuid,p_request uuid,p_method text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 me uuid:=public.current_member_id(); a jsonb:=p_args; prev public.sync_receipts; value jsonb;
 target_id uuid:=(a->>'p_id')::uuid; op text:=a->>'p_op'; task_key uuid:=(a->>'p_task')::uuid;
 item_key uuid:=(a->>'p_item')::uuid; v uuid; fingerprint_value text:=md5(a::text);
 entry bigint; prior uuid; step_id text:=a->>'p_value'; t public.assignments;
 h public.quest_home; seconds_left int; end_time timestamptz;
begin
 if me is null or me is distinct from p_member or p_request is null or p_method is null
   or jsonb_typeof(a) is distinct from 'object' or length(a::text)>1400000 then raise exception 'Проверь профиль и данные'; end if;
 insert into public.sync_receipts(member,request,operation,fingerprint) values(me,p_request,p_method,fingerprint_value)
 on conflict do nothing;
 if not found then
   select * into prev from public.sync_receipts where member=me and request=p_request;
   if prev.operation<>p_method or prev.fingerprint<>fingerprint_value then raise exception 'Номер действия уже использован'; end if;
   return prev.result;
 end if;
 -- Восстанавливаем серверную ссылку предыдущего действия того же участника.
 prior:=(a->>'localRef')::uuid;
 if prior is not null then
   select * into prev from public.sync_receipts where member=me and request=prior;
   if not found or prev.result is null then raise exception 'Сначала синхронизируй связанную запись'; end if;
   if p_method='shopping_media' and prev.operation='shopping_media' then v:=(prev.result->>'version')::uuid;
   elsif p_method in ('task_voice','hub_detail') and prev.operation=p_method then
     entry:=(prev.result->>'entry')::bigint; step_id:=entry::text;
   else raise exception 'Неверная связь действий'; end if;
 else
   v:=(a->>'p_version')::uuid; entry:=(a->>'p_entry')::bigint;
 end if;
 case p_method
 when 'hub_start','change_focus' then
   if p_method='hub_start' then
     perform public.claim_assignment(target_id);
     task_key:=target_id;
   end if;
   if not (a ? 'localClock') then
     value:=public.change_focus((a->>'p_revision')::bigint,task_key,
       case when p_method='hub_start' then 'start' else a->>'p_action' end,(a->>'p_seconds')::int);
   else
     insert into public.quest_home(member_id) values(me) on conflict do nothing;
     select * into h from public.quest_home where member_id=me for update;
     if h.revision is distinct from (a->>'p_revision')::bigint then raise exception 'Таймер изменился'; end if;
     if a->>'p_action'='stop' then
       value:=public.change_focus(h.revision,task_key,'stop',0);
     else
       if not exists(select from public.assignments where assignments.id=task_key and assignee_id=me
          and family_id=public.current_family_id() and status in ('pending','rejected') and personal_work_mode is distinct from 'together')
         then raise exception 'Дело недоступно'; end if;
       seconds_left:=(a#>>'{localClock,paused}')::int;
       if seconds_left is null then
         end_time:=to_timestamp((a#>>'{localClock,until}')::bigint/1000.0);
         if end_time is null or end_time>now()+interval '2 days' then raise exception 'Проверь время'; end if;
         end_time:=greatest(now(),end_time);
       elsif seconds_left not between 1 and 172800 then raise exception 'Проверь время'; end if;
       update public.quest_home set task=task_key,paused=seconds_left,until_at=end_time,revision=revision+1 where member_id=me;
       value:=public.focus_state();
     end if;
   end if;
 when 'life_change' then
   if op not in ('create','state','take','step','undo','join','edit','close','vote','advance','start') then raise exception 'Нужна связь'; end if;
   perform public.life_change(target_id,op,(a->>'p_rev')::integer,a->'p_data');
   if op='start' and a ? 'started' then
     update public.family_days set deadline=deadline-least(interval '1 day',greatest(interval '0 seconds',
       now()-to_timestamp((a->>'started')::bigint/1000.0))) where id=target_id and family_id=public.current_family_id();
   end if;
 when 'add_board_item' then
   perform public.add_board_item(target_id,a->>'p_kind',a->>'p_title',array(select jsonb_array_elements_text(a->'p_options')),(a->>'p_hours')::int);
 when 'change_board_item' then
   perform public.change_board_item(target_id,a->>'p_action',(a->>'p_choice')::int);
 when 'shopping_media' then
   if op not in ('save','remove') or op is null then raise exception 'Проверь действие'; end if;
   perform public.shopping_media((a->>'p_board')::boolean,item_key,op,v,a->>'p_data');
   select jsonb_build_object('version',version) into value from public.shopping_photos where
    case when (a->>'p_board')::boolean then board=item_key else shopping_photos.item=item_key end;
 when 'task_voice' then
   if op not in ('send','remove') or op is null then raise exception 'Проверь действие'; end if;
   perform public.task_voice(task_key,op,entry,(a->>'p_request')::uuid,a->>'p_data');
   if op='send' then
     select jsonb_build_object('entry',n.entry) into value from public.voice_notes n
       join public.task_journal j on j.id=n.entry where n.request=(a->>'p_request')::uuid and j.task=task_key and j.actor=me;
   else value:='"ok"'; end if;
 when 'hub_detail' then
   perform 1 from public.assignments where assignments.id=target_id and family_id=public.current_family_id()
     and (assignee_id=me or created_by=me or public.is_admin()) for update;
   if not found then raise exception 'Карточка недоступна'; end if;
   if op is null or op not in ('toggle','remove','Комментарий','Шаг','Спасибо','Фото','effect') then raise exception 'Проверь действие'; end if;
   if op='toggle' and a ? 'expected' and not exists(select from public.task_journal j where j.task=target_id and j.id=step_id::bigint and j.checked=(a->>'expected')::boolean for update)
     then raise exception 'Шаг уже изменился'; end if;
   perform public.hub_detail(target_id,op,step_id);
   if op in ('Комментарий','Шаг','Спасибо','Фото') then
     select jsonb_build_object('entry',j.id) into value from public.task_journal j where j.task=target_id and j.actor=me and j.kind=op order by j.id desc limit 1;
   end if;
 when 'create_timed_family_task' then
   value:=to_jsonb(public.create_timed_family_task(target_id,a->>'p_title',a->>'p_description',a->>'p_category',a->>'p_image',a->>'p_mode',
     (a->>'p_date')::date,(a->>'p_time')::time,(a->>'p_assignee')::uuid,(a->>'p_duration')::int));
 when 'hub_create' then
   value:=to_jsonb(public.hub_create(target_id,a->>'p_title',a->>'p_description',a->>'p_category',a->>'p_image',a->>'p_mode',
     (a->>'p_date')::date,(a->>'p_time')::time,(a->>'p_assignee')::uuid,(a->>'p_duration')::int,coalesce(a->>'p_effect','home')));
 when 'update_timed_task_details' then
   select * into t from public.assignments where assignments.id=(a->>'p_id')::uuid and family_id=public.current_family_id()
     and (created_by=me or public.is_admin()) for update;
   if not found or (a ? 'expected' and not to_jsonb(t) @> (a->'expected')) then raise exception 'Задание изменилось'; end if;
   perform public.update_timed_task_details(target_id,a->>'p_title',a->>'p_description',a->>'p_category',a->>'p_image',
     (a->>'p_date')::date,(a->>'p_time')::time,(a->>'p_assignee')::uuid,(a->>'p_duration')::int);
 when 'complete_assignment' then
   if a ? 'expected' and not exists(select from public.assignments z where z.id=target_id and z.assignee_id=me
       and z.family_id=public.current_family_id() and to_jsonb(z) @> (a->'expected') for update)
     then raise exception 'Дело изменилось или передано другому исполнителю'; end if;
   value:=public.complete_assignment(target_id);
 when 'claim_assignment' then value:=public.claim_assignment(target_id);
 when 'release_assignment' then value:=public.release_assignment(target_id);
 when 'change_team_participation' then value:=public.change_team_participation(target_id,a->>'p_action');
 else raise exception 'Это действие требует подключения';
 end case;
 update public.sync_receipts set result=value where member=me and request=p_request;
 return value;
end $$;
revoke all on function public.sync_action(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.sync_action(uuid,uuid,text,jsonb) to authenticated;
