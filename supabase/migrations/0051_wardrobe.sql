create table if not exists public.member_wardrobes (
  member_id uuid primary key references public.members(id) on delete cascade,
  outfits jsonb not null default '{}',
  worn jsonb not null default '{}',
  winter boolean not null default false,
  revision int not null default 0
);
alter table public.member_wardrobes enable row level security;
revoke all on public.member_wardrobes from public,anon,authenticated;

create or replace function public.my_wardrobe(
  p_species text default null, p_slot int default null,
  p_look jsonb default null, p_revision int default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := public.current_member_id();
  fam uuid := public.current_family_id();
  w public.member_wardrobes%rowtype;
  december boolean;
  n int;
  allowed jsonb;
  new_outfits jsonb;
begin
  select extract(month from now() at time zone f.timezone)=12 into december
    from public.members m join public.families f on f.id=m.family_id
    where m.id=me and m.family_id=fam and m.deleted_at is null;
  if december is null then raise exception 'forbidden'; end if;
  if p_species is not null then
    if p_species not in ('rabbit','owl','squirrel','cat','penguin') or
       p_slot is null or p_slot not between 1 and 3 or p_revision is null or
       jsonb_typeof(p_look) is distinct from 'object' then
      raise exception 'Проверь комплект';
    end if;
    insert into public.member_wardrobes(member_id) values(me) on conflict do nothing;
    select * into w from public.member_wardrobes where member_id=me for update;
    if w.revision<>p_revision then raise exception 'Гардероб изменился. Обнови примерочную'; end if;
    select count(*) into n from public.assignments
      where family_id=fam and assignee_id=me and status='approved';
    allowed:='{"hat":["none","beret","wizard","winter","crown"],"eyes":["none","round","sun"],
      "scarf":["none","mint","red","blue"],"badge":["none","bow","star"],
      "coat":["none","sweater","cape"],"back":["none","bag","wings"],
      "sky":["none","forest","space","aurora"],"spark":["none","snow","lights"]}';
    if exists(select from jsonb_each(p_look) e where not (allowed ? e.key)
       or jsonb_typeof(e.value)<>'string' or not ((allowed->e.key) @> jsonb_build_array(e.value))) then
      raise exception 'Неизвестный предмет';
    end if;
    if (p_look->>'hat'='winter' and not (december or w.winter))
      or (n<5 and p_look->>'scarf'<>'none')
      or (n<15 and p_look->>'badge'='star')
      or (n<30 and (p_look->>'coat'='cape' or p_look->>'hat'='crown'))
      or (n<50 and p_look->>'sky'='aurora') then
      raise exception 'Предмет ещё не открыт';
    end if;
    new_outfits:=jsonb_set(w.outfits,array[p_species],
      coalesce(w.outfits->p_species,'{}') || jsonb_build_object(p_slot::text,p_look));
    update public.member_wardrobes as mw set outfits=new_outfits,
      worn=mw.worn || jsonb_build_object(p_species,p_slot),
      winter=mw.winter or coalesce(p_look->>'hat'='winter',false), revision=mw.revision+1
      where member_id=me returning * into w;
  else
    select * into w from public.member_wardrobes where member_id=me;
  end if;
  return jsonb_build_object('outfits',coalesce(w.outfits,'{}'),'worn',coalesce(w.worn,'{}'),
    'revision',coalesce(w.revision,0),'winter',coalesce(w.winter,false),'december',december);
end;
$$;
revoke all on function public.my_wardrobe(text,int,jsonb,int) from public,anon;
grant execute on function public.my_wardrobe(text,int,jsonb,int) to authenticated;
