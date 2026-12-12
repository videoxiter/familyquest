create table if not exists public.family_letters (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  sender uuid not null references public.members(id),
  recipient uuid not null references public.members(id),
  style text not null check (style in ('sun','bloom','night')),
  message text not null check (length(message) between 1 and 600),
  sent_at timestamptz not null default now(),
  opens date not null,
  opened timestamptz,
  check (sender<>recipient)
);
create index if not exists letters_out on public.family_letters(sender,sent_at desc);
create index if not exists letters_in on public.family_letters(recipient,sent_at desc);
create table if not exists public.quest_preferences (
  member_id uuid primary key references public.members(id) on delete cascade,
  home text check(home in ('clear','fox','forest')),
  tint text not null default 'blue' check(tint in ('blue','mint','gold','lilac')),
  presets text[] not null default '{}',
  stars jsonb not null default '{}'
);
alter table public.family_letters enable row level security;
alter table public.quest_preferences enable row level security;
revoke all on public.family_letters,public.quest_preferences from public,anon,authenticated;

create or replace function public.send_letter(p_id uuid,p_to uuid,p_style text,p_message text,p_opens date)
returns void language plpgsql security definer set search_path=public as $$
declare
  me uuid := public.current_member_id();
  fam uuid := public.current_family_id();
  today date;
begin
  select (now() at time zone timezone)::date into today from public.families where id=fam;
  if me is null or p_to=me or not exists(select 1 from public.members where id=p_to and family_id=fam
      and deleted_at is null and user_id is not null) then raise exception 'Недоступный получатель'; end if;
  if coalesce(length(trim(p_message)),0) not between 1 and 600 or coalesce(p_style,'') not in ('sun','bloom','night')
      or coalesce(p_opens,today) not between today and today+365 then raise exception 'Проверь открытку и дату открытия'; end if;
  insert into public.family_letters(id,family_id,sender,recipient,style,message,opens)
    values(p_id,fam,me,p_to,p_style,trim(p_message),coalesce(p_opens,today))
    on conflict do nothing;
  if not found and not exists(select 1 from public.family_letters where id=p_id and sender=me and family_id=fam
    and recipient=p_to and message=trim(p_message) and style=p_style and opens=coalesce(p_opens,today))
    then raise exception 'Письмо изменилось. Повтори отправку'; end if;
end;
$$;

create or replace function public.open_letter(p_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  update public.family_letters l set opened=coalesce(l.opened,now())
    from public.families f where l.id=p_id and l.family_id=f.id and f.id=public.current_family_id()
      and l.recipient=public.current_member_id() and l.opens<=(now() at time zone f.timezone)::date;
  if not found then raise exception 'Открытка пока недоступна'; end if;
end;
$$;

create or replace function public.my_mail()
returns jsonb language sql stable security definer set search_path=public as $$
  with ctx as (select id,public.current_member_id() as me,(now() at time zone timezone)::date as today
    from public.families where id=public.current_family_id())
  select jsonb_build_object('today',c.today,'people',coalesce((select jsonb_agg(jsonb_build_object(
    'id',m.id,'name',m.display_name) order by m.display_name) from public.members m where m.family_id=c.id
      and m.id<>c.me and m.deleted_at is null and m.user_id is not null),'[]'::jsonb),
    'letters',coalesce((select jsonb_agg(jsonb_build_object(
      'id',l.id,'outgoing',l.sender=c.me,'name',m.display_name,'style',l.style,
      'opens',l.opens,'sent',l.sent_at,'opened',l.opened,'ready',l.opens<=c.today,
      'message',case when l.sender=c.me or (l.opened is not null and l.opens<=c.today) then l.message end)
      order by l.sent_at desc)
      from public.family_letters l join public.members m on m.id=case when l.sender=c.me then l.recipient else l.sender end
      where l.family_id=c.id and c.me in (l.sender,l.recipient)),'[]'::jsonb))
  from ctx c;
$$;

create or replace function public.my_preferences()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('home',p.home,'tint',coalesce(p.tint,'blue'),'presets',coalesce(p.presets,'{}'),
    'stars',coalesce(p.stars,'{}'::jsonb),'mail',(select count(*) from public.family_letters l
       where l.family_id=f.id and l.recipient=m.id and l.opened is null and l.opens<=(now() at time zone f.timezone)::date))
  from public.members m join public.families f on m.family_id=f.id
  left join public.quest_preferences p on p.member_id=m.id
  where m.id=public.current_member_id();
$$;

create or replace function public.save_preference(p_field text,p_value text)
returns void language plpgsql security definer set search_path=public as $$
declare
  me uuid := public.current_member_id();
  part text;
begin
  if me is null then raise exception 'forbidden'; end if;
  insert into public.quest_preferences(member_id) values(me) on conflict do nothing;
  if p_field='home' and p_value in ('clear','fox','forest') then
    update public.quest_preferences set home=p_value where member_id=me;
  elsif p_field='tint' and p_value in ('blue','mint','gold','lilac') then
    update public.quest_preferences set tint=p_value where member_id=me;
  elsif p_field='preset' and length(trim(p_value)) between 1 and 350 then
    update public.quest_preferences set presets=(array_prepend(trim(p_value),array_remove(presets,trim(p_value))))[1:6] where member_id=me;
  elsif p_field ~ '^stars:[0-9]{4}-(0[1-9]|1[0-2])-01:(winter|forest|space)$' and p_value ~ '^[1-7]$' then
    part := substr(p_field,7);
    if not exists(select 1 from public.families where id=public.current_family_id()
      and part like to_char(now() at time zone timezone,'YYYY-MM-01')||':%') then raise exception 'Месяц сменился'; end if;
    update public.quest_preferences set stars=jsonb_set(stars,array[part],to_jsonb(coalesce((stars->>part)::int,0) | p_value::int))
      where member_id=me;
  else raise exception 'Проверь настройку'; end if;
end;
$$;
revoke execute on function public.send_letter(uuid,uuid,text,text,date),public.open_letter(uuid),public.my_mail(),
 public.my_preferences(),public.save_preference(text,text) from public,anon;
grant execute on function public.send_letter(uuid,uuid,text,text,date),public.open_letter(uuid),public.my_mail(),
 public.my_preferences(),public.save_preference(text,text) to authenticated;
