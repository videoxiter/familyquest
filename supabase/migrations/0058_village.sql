-- Звёзды посёлка и опыт профессий не меняют ledger.
create table if not exists public.village_awards(
 mission uuid primary key references public.family_days on delete cascade,
 family_id uuid not null references public.families on delete cascade,
 earned timestamptz not null default now(), helpers int not null check(helpers>0)
);
create index if not exists village_awards_family on public.village_awards(family_id,earned);
create table if not exists public.village_jobs(
 member_id uuid primary key references public.members on delete cascade,
 job int not null check(job between 0 and 7), revision int not null default 1
);
create table if not exists public.village_practice(
 source uuid not null, kind text not null check(kind in ('mission','task')),
 member_id uuid not null references public.members on delete cascade, job int not null check(job between 0 and 7),
 primary key(source,kind,member_id)
);
create index if not exists practice_member on public.village_practice(member_id,job);
alter table public.village_awards enable row level security;
alter table public.village_jobs enable row level security;
alter table public.village_practice enable row level security;
revoke all on public.village_awards,public.village_jobs,public.village_practice from public,anon,authenticated;

-- Ранее закрытые полностью пройденные сценарии получают звезду без повторных объявлений.
insert into public.village_awards(mission,family_id,earned,helpers)
 select d.id,d.family_id,d.stamp,count(distinct s->>'who')
 from public.family_days d cross join lateral jsonb_array_elements(d.details->'steps') s
 where d.kind in ('mission','project') and d.state in ('done','closed')
 group by d.id having bool_and(coalesce((s->>'done')::boolean,false)) and count(distinct s->>'who')>0
 on conflict do nothing;

create or replace function public.village_earn() returns trigger
language plpgsql security definer set search_path=public as $$
declare people uuid[];
begin
 if tg_table_name='assignments' then
   if tg_op='DELETE' then
     delete from public.village_practice where kind='task' and source=old.id;
     return null;
   end if;
   if old.status='approved' and new.status<>'approved' then
     delete from public.village_practice where kind='task' and source=new.id;
   elsif old.status<>'approved' and new.status='approved' then
     insert into public.village_practice(source,kind,member_id,job)
     select new.id,'task',j.member_id,j.job from public.village_jobs j join public.members m on m.id=j.member_id
     where m.family_id=new.family_id and m.deleted_at is null and
       (m.id=new.assignee_id or exists(select from public.task_participants p where p.assignment_id=new.id and p.member_id=m.id and p.finished_at is not null))
     on conflict do nothing;
   end if;
   return null;
 end if;
 if new.kind not in ('mission','project') or new.state<>'done' or old.state='done' then return null; end if;
 select array_agg(distinct m.id) into people from jsonb_array_elements(new.details->'steps') s
 join public.members m on m.id=(s->>'who')::uuid and m.family_id=new.family_id
 where s->>'done'='true';
 if people is null then return null; end if;
 insert into public.village_awards(mission,family_id,helpers) values(new.id,new.family_id,cardinality(people))
 on conflict do nothing;
 if not found then return null; end if;
 insert into public.village_practice(source,kind,member_id,job)
 select new.id,'mission',member_id,job from public.village_jobs where member_id=any(people) on conflict do nothing;
 perform public.life_emit(new.family_id,public.current_member_id(),'star:'||new.id,
   'Семья получила звезду для посёлка!','./#/life?tab=story','reward',people);
 return null;
end $$;
drop trigger if exists village_mission on public.family_days;
create trigger village_mission after update of state on public.family_days for each row execute function public.village_earn();
drop trigger if exists village_task on public.assignments;
create trigger village_task after update of status or delete on public.assignments for each row execute function public.village_earn();
revoke all on function public.village_earn() from public,anon,authenticated;

create or replace function public.my_village(p_job int default null,p_revision int default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare me uuid:=public.current_member_id(); fam uuid:=public.current_family_id(); j public.village_jobs;
begin
 if me is null or fam is null then raise exception 'Войди в семью'; end if;
 if p_job is not null then
   if p_job not between 0 and 7 then raise exception 'Неизвестная профессия'; end if;
   perform 1 from public.members where id=me for update;
 end if;
 select * into j from public.village_jobs where member_id=me;
 if p_job is not null then
   if coalesce(j.revision,0) is distinct from p_revision then raise exception 'Профессия изменилась на другом устройстве'; end if;
   if j.job is distinct from p_job then
     insert into public.village_jobs(member_id,job) values(me,p_job)
     on conflict(member_id) do update set job=p_job,revision=village_jobs.revision+1 returning * into j;
   end if;
 end if;
 return jsonb_build_object('job',j.job,'revision',coalesce(j.revision,0),
 'species',coalesce((select species from public.member_familiars where member_id=me and species<>'none'),'fox'),
 'points',(select jsonb_agg((select count(*) from public.village_practice where member_id=me and job=i) order by i)
    from generate_series(0,7) i),
 'stars',(select count(*) from public.village_awards where family_id=fam),
 'recent',coalesce((select jsonb_agg(to_jsonb(x) order by earned desc) from (
 select d.title,a.earned,a.helpers from public.village_awards a join public.family_days d on d.id=a.mission
 where a.family_id=fam order by a.earned desc limit 6)x),'[]'));
end $$;
revoke all on function public.my_village(int,int) from public,anon;
grant execute on function public.my_village(int,int) to authenticated;
