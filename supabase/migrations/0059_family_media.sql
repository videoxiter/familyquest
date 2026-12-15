-- Содержимое загружается отдельно от списков и журнала.
create table if not exists public.shopping_photos(
  version uuid primary key default gen_random_uuid(),
  item uuid unique references public.family_days on delete cascade,
  board uuid unique references public.family_board_items on delete cascade,
  jpeg bytea not null check(octet_length(jpeg) between 32 and 300000),
  check(num_nonnulls(item,board)=1)
);
create table if not exists public.voice_notes(
  entry bigint primary key references public.task_journal on delete cascade,
  request uuid not null unique,
  pcm bytea not null check(octet_length(pcm) between 6400 and 960000 and octet_length(pcm)%2=0)
);
alter table public.shopping_photos enable row level security;
alter table public.voice_notes enable row level security;
revoke all on public.shopping_photos,public.voice_notes from public,anon,authenticated;

create or replace function public.shopping_media(p_board boolean,p_item uuid default null,
 p_op text default 'index',p_version uuid default null,p_data text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare me uuid:=public.current_member_id(); fam uuid:=public.current_family_id();
 author_id uuid; buyer uuid; v uuid; data bytea; msg text;
begin
 if me is null or fam is null or p_board is null then raise exception 'Войди в семью'; end if;
 if p_op='index' then
   if p_board then
     return (select coalesce(jsonb_object_agg(b.id,s.version),'{}') from public.shopping_photos s
       join public.family_board_items b on b.id=s.board where b.family_id=fam and b.kind='shopping' and not b.archived);
   end if;
   return (select coalesce(jsonb_object_agg(d.id,s.version),'{}') from public.shopping_photos s
     join public.family_days d on d.id=s.item where d.family_id=fam and d.kind='list' and d.state<>'closed');
 end if;
 if p_board then
   select author into author_id from public.family_board_items where id=p_item and family_id=fam
     and kind='shopping' and not archived for update;
 else
   select author,target into author_id,buyer from public.family_days where id=p_item and family_id=fam
     and kind='list' and state<>'closed' for update;
 end if;
 if author_id is null then raise exception 'Товар недоступен'; end if;
 select version into v from public.shopping_photos where (p_board and board=p_item) or (not p_board and item=p_item);
 if v is distinct from p_version then raise exception 'Фото изменилось. Обнови список'; end if;
 if p_op='read' and v is not null then
   return (select to_jsonb(replace(encode(jpeg,'base64'),E'\n','')) from public.shopping_photos where version=v);
 end if;
 if p_board and me<>author_id and not public.is_admin() then raise exception 'Фото меняет автор или администратор'; end if;
 if p_op='save' then
   if p_data is null or length(p_data)>400000 then raise exception 'Слишком большое фото'; end if;
   data:=decode(p_data,'base64');
   if octet_length(data) not between 32 and 300000 or substring(data,1,3)<>decode('ffd8ff','hex')
     or substring(data,octet_length(data)-1,2)<>decode('ffd9','hex') then raise exception 'Нужен снимок JPEG'; end if;
   msg:=case when v is null then 'Добавлено фото товара' else 'Обновлено фото товара' end;
 elsif p_op='remove' and v is not null then msg:='Удалено фото товара';
 else raise exception 'Действие недоступно'; end if;
 delete from public.shopping_photos where version=v;
 if data is not null then
   insert into public.shopping_photos(item,board,jpeg)
   values(case when not p_board then p_item end,case when p_board then p_item end,data);
 end if;
 perform public.life_emit(fam,me,'shopping-photo:'||p_item,msg,
   case when p_board then './#/board' else './#/life?tab=list' end,'other',array[author_id,buyer]);
 return '{}'::jsonb;
end $$;

-- Только моно PCM 16 бит, 16000 Гц. Длительность вычисляется из количества отсчётов.
create or replace function public.task_voice(p_task uuid,p_op text,p_entry bigint default null,
 p_request uuid default null,p_data text default null)
returns text language plpgsql security definer set search_path=public as $$
declare me uuid:=public.current_member_id(); fam uuid:=public.current_family_id();
 a public.assignments; n bigint; data bytea; audience uuid[]; msg text;
begin
 select * into a from public.assignments where id=p_task and family_id=fam
   and (assignee_id=me or created_by=me or public.is_admin()) for update;
 if not found or me is null then raise exception 'Карточка недоступна'; end if;
 if p_op='send' then
   if p_request is null or p_data is null or length(p_data)>1280000 then raise exception 'Проверь запись'; end if;
   if exists(select from public.voice_notes v join public.task_journal j on j.id=v.entry
      where j.task=p_task and j.actor=me and v.request=p_request) then return 'ok'; end if;
   if (select count(*) from public.task_journal where task=p_task and kind='Голос')>=12
     then raise exception 'В деле уже 12 записей. Удали одну из своих'; end if;
   data:=decode(p_data,'base64');
   if octet_length(data) not between 6400 and 960000 or octet_length(data)%2<>0
     then raise exception 'Нужна запись до 30 секунд'; end if;
   insert into public.task_journal(task,actor,kind,body)
     values(p_task,me,'Голос',ceil(octet_length(data)/32000.0)::int::text) returning id into n;
   insert into public.voice_notes values(n,p_request,data);
   msg:='Новый голосовой комментарий к делу';
 elsif p_op='read' then
   select v.pcm into data from public.voice_notes v join public.task_journal j on j.id=v.entry
     where j.task=p_task and j.id=p_entry and j.kind='Голос';
   if not found then raise exception 'Запись недоступна'; end if;
   return replace(encode(data,'base64'),E'\n','');
 elsif p_op='remove' then
   delete from public.task_journal where id=p_entry and task=p_task and actor=me and kind='Голос' returning id into n;
   if not found then raise exception 'Можно удалить только свою запись'; end if;
   msg:='Удалён голосовой комментарий';
 else raise exception 'Действие недоступно'; end if;
 select array_agg(id) into audience from public.members where family_id=fam and deleted_at is null
   and (role='admin' or id in (a.assignee_id,a.created_by));
 perform public.life_emit(fam,me,'voice:'||n,msg,'./#/today?view=tasks','task',array[a.assignee_id,a.created_by],audience);
 return 'ok';
end $$;
revoke all on function public.shopping_media(boolean,uuid,text,uuid,text),public.task_voice(uuid,text,bigint,uuid,text) from public,anon;
grant execute on function public.shopping_media(boolean,uuid,text,uuid,text),public.task_voice(uuid,text,bigint,uuid,text) to authenticated;
