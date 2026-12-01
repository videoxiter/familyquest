-- Уведомления формируются на сервере после фактического изменения игрового состояния.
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
begin
  if tg_op='DELETE' and tg_table_name not in ('task_participants','reactions','profile_likes')
  then return null; end if;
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
    perform public.queue_family_action(v_family,v_actor,v_key,v_action,v_url);
  end if;
  return null;
end;
$$;
revoke all on function public.notify_family_action() from public,anon,authenticated;

do $triggers$
declare entity text;
begin
  foreach entity in array array['assignments','task_participants','feed','economy_help','redemptions',
    'achievement_gifts','period_reward_proposals','reactions','profile_likes','profile_wishes',
    'ledger','members','rewards','task_templates']
  loop
    execute format('drop trigger if exists family_action_push on public.%I',entity);
    execute format('create trigger family_action_push after insert or update or delete on public.%I
      for each row execute function public.notify_family_action()',entity);
  end loop;
end;
$triggers$;
