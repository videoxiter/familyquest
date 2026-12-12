create table if not exists public.quest_home (
  member_id uuid primary key references public.members(id) on delete cascade,
  backdrop text not null default 'default',
  blocks text[] not null default '{}',
  revision bigint not null default 0,
  task uuid,
  until_at timestamptz,
  paused int
);
alter table public.quest_home enable row level security;
revoke all on public.quest_home from public,anon,authenticated;

create or replace function public.home_view()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('backdrop',coalesce(h.backdrop,'default'),'blocks',coalesce(h.blocks,'{}'))
  from public.members m left join public.quest_home h on m.id=h.member_id
  where m.id=public.current_member_id();
$$;

create or replace function public.save_home_view(p_backdrop text,p_blocks text[])
returns void language plpgsql security definer set search_path=public as $$
declare me uuid := public.current_member_id();
begin
  if me is null then raise exception 'forbidden'; end if;
  if coalesce(p_backdrop,'') not in ('default','winter','forest','space','sea','city','dawn')
    or p_blocks is null or not (p_blocks <@ array['scene','priority','tasks','summary','pet','bank'])
    or cardinality(p_blocks)<>(select count(distinct x) from unnest(p_blocks) x)
    or (cardinality(p_blocks)>0 and not p_blocks @> array['priority','tasks'])
    then raise exception 'Проверь вид главной'; end if;
  insert into public.quest_home(member_id,backdrop,blocks) values(me,p_backdrop,p_blocks)
    on conflict(member_id) do update set backdrop=excluded.backdrop,blocks=excluded.blocks;
end;
$$;

create or replace function public.focus_state()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('revision',coalesce(h.revision,0),'now',floor(extract(epoch from clock_timestamp())*1000),
    'timer',case when a.id is not null then jsonb_build_object('id',a.id,
      'until',coalesce(floor(extract(epoch from h.until_at)*1000),0),'paused',h.paused) end)
  from public.members m left join public.quest_home h on m.id=h.member_id
  left join public.assignments a on a.id=h.task and a.assignee_id=m.id and a.family_id=m.family_id
    and a.status in ('pending','rejected') and a.personal_work_mode is distinct from 'together'
  where m.id=public.current_member_id();
$$;

create or replace function public.change_focus(p_revision bigint,p_task uuid,p_action text,p_seconds int)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  me uuid := public.current_member_id();
  h public.quest_home%rowtype;
  stamp timestamptz;
begin
  if me is null then raise exception 'forbidden'; end if;
  insert into public.quest_home(member_id) values(me) on conflict do nothing;
  select * into h from public.quest_home where member_id=me for update;
  if h.revision is distinct from p_revision then raise exception 'Таймер изменился. Проверь текущее время.'; end if;
  stamp := clock_timestamp();
  if p_action='stop' and h.task=p_task then
    h.task:=null; h.until_at:=null; h.paused:=null;
  else
    if not exists(select 1 from public.assignments where id=p_task and assignee_id=me
      and family_id=public.current_family_id() and status in ('pending','rejected')
      and personal_work_mode is distinct from 'together') then raise exception 'Дело недоступно'; end if;
    if p_action in ('start','import_paused') and p_seconds between 1 and 86400 then
      if p_action='import_paused' and h.revision<>0 then raise exception 'Таймер уже синхронизирован'; end if;
      h.task:=p_task;
      h.paused:=case when p_action='import_paused' then p_seconds end;
      h.until_at:=case when p_action='start' then stamp+make_interval(secs=>p_seconds) end;
    elsif h.task is distinct from p_task then raise exception 'Другое дело в таймере';
    elsif p_action='pause' and h.until_at>stamp then
      h.paused:=ceil(extract(epoch from h.until_at-stamp))::int;
      h.until_at:=null;
    elsif p_action='resume' and h.paused>0 then
      h.until_at:=stamp+make_interval(secs=>h.paused); h.paused:=null;
    elsif p_action='extend' and p_seconds in (300,600,900) then
      if h.paused is not null then h.paused:=h.paused+p_seconds;
      else h.until_at:=greatest(stamp,h.until_at)+make_interval(secs=>p_seconds); end if;
    else raise exception 'Команда таймера недоступна'; end if;
  end if;
  update public.quest_home set task=h.task,until_at=h.until_at,paused=h.paused,revision=revision+1 where member_id=me;
  return public.focus_state();
end;
$$;
revoke execute on function public.home_view(),public.save_home_view(text,text[]),public.focus_state(),
  public.change_focus(bigint,uuid,text,integer) from public,anon;
grant execute on function public.home_view(),public.save_home_view(text,text[]),public.focus_state(),
  public.change_focus(bigint,uuid,text,integer) to authenticated;

-- Сброс при смене исполнителя и выходе из работы, в том числе вне окна таймера.
create or replace function public.clear_assignment_focus()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  update public.quest_home set task=null,until_at=null,paused=null,revision=revision+1
    where member_id=old.assignee_id and task=old.id;
  return new;
end;
$$;
revoke execute on function public.clear_assignment_focus() from public,anon,authenticated;
drop trigger if exists clear_assignment_focus on public.assignments;
create trigger clear_assignment_focus after update of status,assignee_id on public.assignments
  for each row when (old.assignee_id is not null and
    (new.assignee_id is distinct from old.assignee_id or new.status not in ('pending','rejected')))
  execute function public.clear_assignment_focus();
