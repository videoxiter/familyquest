create table if not exists public.family_homes(
  family_id uuid primary key references public.families(id) on delete cascade,
  revision integer not null default 0,
  dish text, dinners integer not null default 0,
  seed text, ripe_at timestamptz, harvest integer not null default 0,
  pick_day date, picked text[] not null default '{}'
);
alter table public.family_homes enable row level security;
revoke all on public.family_homes from public,anon,authenticated;

create or replace function public.family_home(p_action text default 'read',p_value text default null,
  p_revision integer default null,p_parts text[] default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  fam uuid:=public.current_family_id();
  d date;
  h public.family_homes%rowtype;
  needed text[];
  done int;
  effects jsonb;
  viewer uuid:=public.current_member_id();
  admin_view boolean:=coalesce(public.is_admin(),false);
  tz text;
begin
  select (now() at time zone f.timezone)::date,f.timezone into d,tz
    from public.members m join public.families f on m.family_id=f.id
    where m.id=public.current_member_id() and m.family_id=fam and m.deleted_at is null;
  if d is null then raise exception 'forbidden'; end if;
  select count(*) into done from public.assignments where family_id=fam and status='approved';
  if p_action='read' then
    select * into h from public.family_homes where family_id=fam;
  else
    insert into public.family_homes(family_id) values(fam) on conflict do nothing;
    select * into h from public.family_homes where family_id=fam for update;
    if p_revision is distinct from h.revision then raise exception 'Дом уже изменился'; end if;
    case p_action
      when 'cook' then
        if h.dish is not null then raise exception 'Сначала поужинайте'; end if;
        needed:=case p_value
          when 'cookie' then array['flour','honey','milk']
          when 'soup' then array['carrot','potato']
          when 'pie' then array['apple','flour']
          when 'porridge' then array['honey','milk']
          when 'fish' then array['fish','potato']
          when 'salad' then array['apple','carrot']
          when 'garden' then array['crop','honey'] end;
        if needed is null or (select array_agg(v order by v) from unnest(p_parts) v) is distinct from needed
          then raise exception 'Проверь рецепт'; end if;
        if p_value='garden' then
          if h.harvest<1 then raise exception 'Нужен урожай'; end if;
          h.harvest:=h.harvest-1;
        end if;
        h.dish:=p_value;
      when 'dine' then
        if h.dish is null then raise exception 'Ужин ещё не готов'; end if;
        h.dish:=null;h.dinners:=h.dinners+1;
      when 'sow' then
        if h.seed is not null or coalesce(p_value,'') not in ('carrot','berry','pumpkin')
          then raise exception 'Проверь грядку'; end if;
        h.seed:=p_value;
      when 'water' then
        if h.seed is null or h.ripe_at is not null then raise exception 'Проверь грядку'; end if;
        h.ripe_at:=now()+interval '60 seconds';
      when 'collect' then
        if h.ripe_at is null or h.ripe_at>now() then raise exception 'Ещё растёт'; end if;
        h.seed:=null;h.ripe_at:=null;h.harvest:=h.harvest+1;
      when 'pick' then
        if extract(month from d) not between 9 and 11 or coalesce(p_value,'') not in ('apple','mushroom')
          then raise exception 'Дождись осени'; end if;
        if h.pick_day is distinct from d then h.picked:='{}';h.pick_day:=d;end if;
        if p_value=any(h.picked) then raise exception 'Уже собрано'; end if;
        h.picked:=array_append(h.picked,p_value);h.harvest:=h.harvest+1;
      else raise exception 'Неизвестное действие';
    end case;
    update public.family_homes set dish=h.dish,dinners=h.dinners,seed=h.seed,ripe_at=h.ripe_at,
      harvest=h.harvest,pick_day=h.pick_day,picked=h.picked,revision=revision+1
      where family_id=fam returning * into h;
  end if;
  -- Match the privacy boundary of family_week. No assignment titles or IDs leave this function.
  with visible as (
    select status,case
      when not (assignee_id is null or assignee_id=viewer or coalesce(created_by=viewer,false)
        or admin_view or coalesce(personal_work_mode='together',false)) then 'home'
      when lower(title) ~ 'посуд|тарелк|чашк|сковород|кастрюл|столовы[ех] прибор' then 'dishes'
      when lower(title) ~ 'втор(ой|ого|ом) этаж|2[- ]?(й|го|м)? ?этаж' then 'upstairs'
      when lower(title) ~ 'перв(ый|ого|ом) этаж|1[- ]?(й|го|м)? ?этаж' then 'cleaning'
      when lower(title) ~ 'кроват|постел' then 'bed'
      when lower(title) ~ 'стирк|стирать|бель[еёя]|постира|развесить одежд' then 'laundry'
      when lower(title) ~ 'мусор|отход|помойк' then 'trash'
      when lower(title) ~ 'полить|полив|цвет(ы|ок|ов)|растени|грядк' then 'garden'
      when lower(title) ~ 'пылесос|протереть|пыль|помыть пол|вымыть пол|прибр|уборк|подмести' then 'cleaning'
      when lower(title) ~ 'завтрак|обед|ужин|готов(к|ить)|испечь' then 'cooking'
      when lower(title) ~ 'собак|выгул|кошк| кот[ау]|питомц' then 'pet'
      when lower(title) ~ 'урок|книг|читать|домашн(ее|юю) задан' then 'book'
      when lower(title) ~ 'игрушк' then 'toys'
      when task_image in ('dishes','cooking','cleaning','laundry','trash','pet','book','garden','family','paper','yard','shop') then task_image
      else case category when 'кухня' then 'cooking' when 'уборка' then 'cleaning' when 'мусор' then 'trash'
        when 'питомцы' then 'pet' when 'развитие' then 'book' when 'семья' then 'family'
        when 'бюрократия' then 'paper' when 'участок' then 'yard' when 'магазин' then 'shop'
        else 'home' end end as effect
    from public.assignments
    where family_id=fam and status not in ('skipped','cancelled') and
      (due_date=d or (due_date is null and coalesce((due_at at time zone tz)::date,d)=d and status in ('pending','rejected','submitted'))
       or (status='approved' and decided_at>=d::timestamp at time zone tz and decided_at<(d+1)::timestamp at time zone tz)
       or (status='submitted' and submitted_at>=d::timestamp at time zone tz and submitted_at<(d+1)::timestamp at time zone tz))
  ), summary as (
    select effect,count(*) filter(where status not in ('approved','submitted')) as todo,
      count(*) filter(where status='submitted') as review,count(*) filter(where status='approved') as finished
    from visible group by effect
  )
  select coalesce(jsonb_object_agg(effect,jsonb_build_object('todo',todo,'review',review,'finished',finished)),'{}')
    into effects from summary;
  return jsonb_build_object('effects',effects,'revision',coalesce(h.revision,0),'day',d,'dish',h.dish,
    'dinners',coalesce(h.dinners,0),'seed',h.seed,'harvest',coalesce(h.harvest,0),
    'seconds',case when h.ripe_at is not null then greatest(0,ceil(extract(epoch from h.ripe_at-now()))) end,
    'picked',case when h.pick_day=d then h.picked else '{}'::text[] end,
    'done',done,'lights',done>=3,'piano',done>=8,'greenhouse',done>=15);
end;
$$;
revoke all on function public.family_home(text,text,integer,text[]) from public,anon;
grant execute on function public.family_home(text,text,integer,text[]) to authenticated;
