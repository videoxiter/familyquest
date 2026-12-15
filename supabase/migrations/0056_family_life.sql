-- Семейная лента и доставка. Никаких текстов комментариев, фото и писем в push.
create table if not exists public.life_inbox(
 id bigint generated always as identity primary key,
 recipient uuid not null references public.members on delete cascade,
 event_key text not null, title text not null, body text not null, url text not null,
 stamp timestamptz not null default clock_timestamp(), unique(recipient,event_key)
);
create index if not exists life_recent on public.life_inbox(recipient,id desc);
create index if not exists life_event_key on public.life_inbox(event_key);
create index if not exists life_expiry on public.life_inbox(stamp);
create table if not exists public.life_options(
 member_id uuid primary key references public.members on delete cascade,
 quiet_from time, quiet_to time, own boolean not null default true,
 seen bigint not null default 0
);
alter table public.life_inbox enable row level security;
alter table public.life_options enable row level security;
revoke all on public.life_inbox,public.life_options from public,anon,authenticated;

create or replace function public.life_emit(fam uuid,actor uuid,ek text,msg text,path text,
 category text,important_for uuid[],audience uuid[] default null,include_actor boolean default false)
returns void language plpgsql security definer set search_path=public as $$
declare label text; zone text; local_now timestamp; k text:=ek||':'||txid_current(); queued int;
begin
 select 'FamilyQuest · '||m.display_name,f.timezone into label,zone
 from public.members m join public.families f on f.id=m.family_id
 where m.id=actor and m.deleted_at is null and m.family_id=fam;
 if not found or msg is null then return; end if;
 local_now:=now() at time zone zone;
 insert into public.life_inbox(recipient,event_key,title,body,url)
 select m.id,k,label,left(msg,240),path from public.members m
 left join public.life_options opt on opt.member_id=m.id
 where m.family_id=fam and m.deleted_at is null and (audience is null or m.id=any(audience))
 and (m.id<>actor or (include_actor and coalesce(opt.own,true)))
 on conflict do nothing;
 insert into public.family_push_digest_events(member_id,send_after,event_key,category)
 select i.recipient,public.family_push_digest_time(now(),zone),k,category
 from public.life_inbox i join public.member_family_push_preferences pref on pref.member_id=i.recipient
 where i.event_key=k and pref.mode='digest' on conflict do nothing;
 insert into public.family_push_outbox(subscription_id,member_id,dedupe_key,title,body,url,important,next_attempt_at)
 select s.id,i.recipient,k,i.title,i.body,path,important_for is null or coalesce(i.recipient=any(important_for),false),
 case when opt.quiet_from<>opt.quiet_to and
 (case when opt.quiet_from<opt.quiet_to then local_now::time>=opt.quiet_from and local_now::time<opt.quiet_to
 else local_now::time>=opt.quiet_from or local_now::time<opt.quiet_to end)
 then (local_now::date+opt.quiet_to+case when local_now::time>=opt.quiet_to then interval '1 day' else interval '0' end) at time zone zone
 else now() end
 from public.life_inbox i join public.push_subscriptions s on s.member_id=i.recipient
 left join public.life_options opt on opt.member_id=i.recipient
 left join public.member_family_push_preferences pref on pref.member_id=i.recipient
 where i.event_key=k and (coalesce(pref.mode,'all')='all' or
 (pref.mode='important' and (important_for is null or i.recipient=any(important_for))))
 on conflict(subscription_id,dedupe_key) do nothing;
 get diagnostics queued=row_count;
 if queued>0 then perform public.dispatch_family_push(); end if;
 delete from public.life_inbox where stamp<now()-interval '30 days';
end $$;

create or replace function public.queue_family_action(
 p_family uuid,p_actor uuid,p_key text,p_action text,p_url text,p_category text,p_important uuid[])
returns void language sql security definer set search_path=public as $$
 select public.life_emit(p_family,p_actor,p_key,p_action,p_url,p_category,p_important,null,true)
$$;

create or replace function public.life_notifications(p_seen bigint default null,p_options jsonb default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare me uuid:=public.current_member_id(); opt public.life_options;
begin
 if me is null then raise exception 'Войди в семью'; end if;
 if p_options is not null then
   insert into public.life_options(member_id,quiet_from,quiet_to,own)
   values(me,(p_options->>'start')::time,(p_options->>'end')::time,(p_options->>'own')::boolean)
   on conflict(member_id) do update set quiet_from=excluded.quiet_from,quiet_to=excluded.quiet_to,own=excluded.own;
 end if;
 if exists(select from public.life_inbox where recipient=me and id=p_seen) then
   insert into public.life_options(member_id,seen) values(me,p_seen)
   on conflict(member_id) do update set seen=greatest(life_options.seen,excluded.seen);
 end if;
 select * into opt from public.life_options where member_id=me;
 return jsonb_build_object('own',coalesce(opt.own,true),'start',opt.quiet_from,'end',opt.quiet_to,
 'seen',coalesce(opt.seen,0),'devices',(select count(*) from public.push_subscriptions where member_id=me),
 'events',coalesce((select jsonb_agg(to_jsonb(x) order by id desc) from
 (select id,title,body,url,stamp from public.life_inbox where recipient=me order by id desc limit 100)x),'[]'));
end $$;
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
        when 'pending' then 'вернул в работу'
        when 'skipped' then 'пропустил'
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
    elsif (n->'title',n->'description',n->'category',n->'task_image',n->'weight',n->'duration_minutes',n->'home_effect')
      is distinct from (o->'title',o->'description',o->'category',o->'task_image',o->'weight',o->'duration_minutes',o->'home_effect') then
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
      elsif n->>'kind'='task_thanks' then v_action:='поблагодарил за помощь';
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
    when 'feed' then v_targets:=array[(n->>'subject_id')::uuid];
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
    if tg_table_name in ('assignments','task_templates','economy_help') then
      if tg_table_name='economy_help' or n->>'assignee_id' is not null or o->>'assignee_id' is not null
        or n->'cycle' is not null and n->'cycle'<>'null'::jsonb then
        v_action:=replace(v_action,' «'||v_title||'»','');
      end if;
      v_url:=case when tg_table_name='task_templates' then './#/today?view=series'
        when tg_table_name='economy_help' then './#/today?view=help'
        when n->>'status'='submitted' then './#/today?view=review'
        when n->>'assignee_id' is null and n->>'status'='pending' then './#/today?view=pool'
        else './#/today?view=tasks' end;
    end if;
    perform public.queue_family_action(v_family,v_actor,v_key,v_action,v_url,v_category,v_targets);
  end if;
  return null;
end;
$$;

create or replace function public.life_watch() returns trigger language plpgsql security definer set search_path=public as $$
declare me uuid:=public.current_member_id(); fam uuid:=public.current_family_id();
 n jsonb; o jsonb; msg text; dest text; targets uuid[]:='{}'; audience uuid[];
 a public.assignments; k text; category text:='other';
begin
 if me is null or fam is null then return null; end if;
 if tg_op='DELETE' then n:=to_jsonb(old); else n:=to_jsonb(new); end if;
 if tg_op='UPDATE' then o:=to_jsonb(old); if o=n then return null; end if; end if;
 if (n->>'family_id')::uuid<>fam then return null; end if;
 k:=tg_table_name||':'||coalesce(n->>'id',n->>'item_id',n->>'member_id','');
 case tg_table_name
 when 'task_journal' then
   if n->>'kind' not in ('Шаг','Фото','Спасибо','Комментарий','Пауза','Продолжение','Запущен таймер','Остановлен таймер') then return null; end if;
   select * into a from public.assignments where id=(n->>'task')::uuid and family_id=fam;
   if not found then return null; end if;
   targets:=array[a.assignee_id,a.created_by]; category:='task'; dest:='today?view=tasks';
   if n->>'kind' in ('Шаг','Фото','Спасибо','Комментарий') then
     select array_agg(id) into audience from public.members where family_id=fam and (role='admin' or id=any(targets));
     msg:=case when tg_op='DELETE' then 'Удалена запись в карточке дела'
       when tg_op='UPDATE' then case when (n->>'checked')::boolean then 'Шаг выполнен' else 'Шаг снова открыт' end
       else case n->>'kind' when 'Шаг' then 'Добавлен шаг' when 'Комментарий' then 'Новый комментарий к делу'
         when 'Фото' then 'Добавлено фото результата' else 'Спасибо за помощь!' end end;
   else
     if n->>'kind'='Остановлен таймер' and (a.status not in ('pending','rejected') or a.assignee_id is distinct from me) then return null; end if;
     msg:=case n->>'kind' when 'Продолжение' then 'Работа над делом возобновлена' when 'Пауза' then 'Дело поставлено на паузу'
       when 'Запущен таймер' then 'Запущен таймер дела' else 'Таймер остановлен' end;
   end if;
 when 'family_board_items' then
   dest:='board'; msg:=case when tg_op='INSERT' then 'Новая запись на семейной доске' when tg_op='DELETE' then 'Запись удалена с доски' else 'Запись на доске обновлена' end;
 when 'family_board_votes' then dest:='board'; msg:='Изменилось голосование на доске';
 when 'family_goals' then dest:='goals'; msg:=case when tg_op='INSERT' then 'Новая семейная цель' when n->'saved' is distinct from o->'saved' then 'Изменился вклад в общую копилку' else 'Семейная цель обновлена' end;
 when 'family_homes' then
   if tg_op<>'UPDATE' and coalesce((n->>'revision')::int,0)=0 then return null; end if;
   dest:='den?view=house';
   msg:=case when n->'dinners' is distinct from o->'dinners' then 'Семья собралась за столом'
    when n->'dish' is distinct from o->'dish' then 'На кухне готово блюдо'
    when n->'harvest' is distinct from o->'harvest' then 'Собран урожай'
    when n->'picked' is distinct from o->'picked' then 'Собраны дары сада'
    when n->'seed' is distinct from o->'seed' then 'На грядке новая посадка' else 'Грядка полита' end;
 when 'family_letters' then
   if tg_op='DELETE' then return null; end if;
   dest:='mail'; audience:=array[(n->>'sender')::uuid,(n->>'recipient')::uuid]; targets:=audience;
   msg:=case when tg_op='INSERT' then 'Отправлена открытка' else 'Открытка прочитана' end;
 when 'family_anniversaries' then dest:='holidays'; msg:='Изменился семейный календарь';
 when 'family_route_votes','family_camp_votes' then dest:='expedition'; msg:='Новое решение в голосовании за маршрут';
 when 'camp_decor_placements' then dest:='expedition'; msg:='Изменилось оформление лагеря';
 when 'camp_decor_owned' then
   if tg_op<>'INSERT' or n->>'member_id'<>me::text then return null; end if;
   dest:='expedition';msg:='Получено новое украшение лагеря';
 when 'pet_bonds' then
   if tg_op='DELETE' or n->'hearts'=o->'hearts' then return null; end if;
   dest:='den?view=house';msg:='Питомцы укрепили дружбу';
 when 'camp_pet' then
   if tg_op<>'UPDATE' or n->'fed'=o->'fed' then return null; end if;
   dest:='den'; msg:='Искру покормили';
 when 'fox_room' then
   if tg_op='INSERT' and (n->>'revision')::int=0 then return null; end if;
   dest:='den'; msg:='В домике Искры переставили мебель';
 when 'winter_marks','winter_layout' then dest:='winter'; msg:='Новое событие у семейной ёлки';
 else return null;
 end case;
 perform public.life_emit(fam,me,k,msg,'./#/'||dest,category,targets,audience);
 return null;
end $$;
do $$
declare t text;
begin
 foreach t in array array['task_journal','family_board_items','family_board_votes','family_goals','family_homes',
 'family_letters','family_anniversaries','family_route_votes','family_camp_votes','camp_decor_placements','camp_decor_owned','pet_bonds','camp_pet','fox_room','winter_marks','winter_layout'] loop
   execute format('drop trigger if exists life_event on public.%I',t);
   execute format('create trigger life_event after insert or update or delete on public.%I for each row execute function public.life_watch()',t);
 end loop;
end $$;
revoke all on function public.life_emit(uuid,uuid,text,text,text,text,uuid[],uuid[],boolean),public.life_watch() from public,anon,authenticated;
revoke all on function public.life_notifications(bigint,jsonb) from public,anon;
grant execute on function public.life_notifications(bigint,jsonb) to authenticated;
