-- FamilyQuest: единый файл миграций (сгенерирован, не редактировать вручную).
-- Источник: supabase/migrations/*.sql
-- Применение: Supabase → SQL Editor → вставить целиком → Run.
-- Файл можно применять повторно.

-- ═══════════════════════════════════════════════════════════════
-- 0001_schema.sql
-- ═══════════════════════════════════════════════════════════════

-- FamilyQuest · 0001 — базовая схема
-- Порядок применения: 0001 → 0002 → 0003 → 0004 → 0005.
-- Все файлы можно применять повторно (idempotent).

create extension if not exists pgcrypto;

-- ─────────────────────────────── семьи и участники ───────────────────────────

create table if not exists public.families (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default 'Наша семья',
  timezone    text not null default 'Europe/Moscow',
  coin_name   text not null default 'монеты',
  xp_name     text not null default 'опыт',
  settings    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create table if not exists public.members (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  user_id     uuid unique references auth.users(id) on delete set null,
  login       text not null unique,
  role        text not null default 'child' check (role in ('admin', 'child')),
  display_name text not null,
  emoji       text not null default '🙂',
  color       text not null default '#6aa8ff',
  avatar_url  text,
  birth_date  date,
  xp_total    integer not null default 0 check (xp_total >= 0),
  coins       integer not null default 0 check (coins >= 0),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

create index if not exists members_family_idx on public.members (family_id) where deleted_at is null;

-- Миграция для уже установленных баз
alter table public.members add column if not exists avatar_url text;

-- ─────────────────────────────── задачи ─────────────────────────────────────

create table if not exists public.task_templates (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  assignee_id uuid references public.members(id) on delete cascade,
  title       text not null,
  description text,
  category    text not null default 'дом',
  kind        text not null default 'quest' check (kind in ('duty', 'quest')),
  base_weight integer not null default 10 check (base_weight between 0 and 1000),
  recurrence  text not null default 'none' check (recurrence in ('none', 'daily', 'weekly', 'monthly')),
  weekdays    smallint[],
  due_time    time,
  approval    text not null default 'auto' check (approval in ('auto', 'review')),
  active      boolean not null default true,
  created_by  uuid references public.members(id) on delete set null,
  created_at  timestamptz not null default now()
);

create index if not exists templates_family_idx on public.task_templates (family_id) where active;

create table if not exists public.assignments (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  template_id uuid references public.task_templates(id) on delete set null,
  title       text not null,
  category    text not null default 'дом',
  -- assignee_id = NULL означает «лежит в общей очереди»: возьмёт тот, кто первый.
  assignee_id uuid references public.members(id) on delete cascade,
  created_by  uuid references public.members(id) on delete set null,
  kind        text not null default 'quest' check (kind in ('duty', 'quest')),
  weight      integer not null default 10 check (weight >= 0),
  approval    text not null default 'auto' check (approval in ('auto', 'review')),
  due_date    date,
  due_at      timestamptz,
  status      text not null default 'pending'
              check (status in ('pending', 'submitted', 'approved', 'rejected', 'missed', 'skipped')),
  source      text not null default 'template' check (source in ('template', 'manual', 'exchange', 'boss')),
  submitted_at timestamptz,
  decided_at   timestamptz,
  decided_by   uuid references public.members(id) on delete set null,
  coins_awarded integer not null default 0,
  xp_awarded    integer not null default 0,
  note        text,
  created_at  timestamptz not null default now()
);

-- Миграция для уже установленных баз: снимаем NOT NULL, если таблица создана раньше.
alter table public.assignments alter column assignee_id drop not null;

-- один экземпляр шаблона в день (защита от дублей при материализации) —
-- без привязки к человеку: шаблон рождает одну задачу в общую очередь
drop index if exists public.assignments_template_day_uniq;
create unique index if not exists assignments_template_day_uniq
  on public.assignments (template_id, due_date)
  where template_id is not null;

create index if not exists assignments_pool_idx
  on public.assignments (family_id, status) where assignee_id is null;

create index if not exists assignments_open_idx
  on public.assignments (family_id, due_at) where status in ('pending', 'submitted');
create index if not exists assignments_member_idx
  on public.assignments (assignee_id, status, due_date desc);

-- ─────────────────────────────── журнал баллов ───────────────────────────────

create table if not exists public.ledger (
  id          bigserial primary key,
  family_id   uuid not null references public.families(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  coins       integer not null default 0,
  xp          integer not null default 0,
  kind        text not null check (kind in ('award', 'penalty', 'reward', 'exchange', 'bank', 'adjust', 'bonus')),
  ref_type    text,
  ref_id      uuid,
  note        text,
  rule_version text not null default 'v1',
  idempotency_key text unique,
  created_by  uuid references public.members(id) on delete set null,
  created_at  timestamptz not null default now()
);

create index if not exists ledger_member_idx on public.ledger (member_id, created_at desc);
create index if not exists ledger_family_idx on public.ledger (family_id, created_at desc);

-- журнал неизменяем: исправление — только обратной транзакцией
create or replace function public.ledger_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'ledger is append-only';
end;
$$;

drop trigger if exists ledger_no_write on public.ledger;
create trigger ledger_no_write
  before update or delete on public.ledger
  for each row execute function public.ledger_immutable();

-- ─────────────────────────────── прогресс ────────────────────────────────────

create table if not exists public.levels (
  idx          integer primary key,
  name         text not null,
  xp_threshold integer not null
);

create table if not exists public.streaks (
  member_id  uuid primary key references public.members(id) on delete cascade,
  current    integer not null default 0,
  best       integer not null default 0,
  last_day   date,
  freezes    integer not null default 2,
  updated_at timestamptz not null default now()
);

create table if not exists public.achievements (
  code        text primary key,
  title       text not null,
  description text,
  hidden      boolean not null default false,
  icon        text not null default '🏅',
  rule        jsonb not null default '{}'::jsonb
);

create table if not exists public.member_achievements (
  member_id   uuid not null references public.members(id) on delete cascade,
  code        text not null references public.achievements(code) on delete cascade,
  progress    integer not null default 0,
  unlocked_at timestamptz,
  primary key (member_id, code)
);

-- ─────────────────────────────── призы ──────────────────────────────────────

create table if not exists public.rewards (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  title       text not null,
  description text,
  tier        text not null default 'micro' check (tier in ('micro', 'medium', 'global')),
  price_coins integer not null default 50 check (price_coins >= 0),
  stock       integer,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.redemptions (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid not null references public.members(id) on delete cascade,
  reward_id   uuid not null references public.rewards(id) on delete cascade,
  coins_spent integer not null,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'delivered')),
  decided_by  uuid references public.members(id) on delete set null,
  created_at  timestamptz not null default now(),
  decided_at  timestamptz
);

-- ─────────────────────────────── лента ──────────────────────────────────────

create table if not exists public.feed (
  id         bigserial primary key,
  family_id  uuid not null references public.families(id) on delete cascade,
  kind       text not null,
  actor_id   uuid references public.members(id) on delete set null,
  subject_id uuid references public.members(id) on delete set null,
  payload    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists feed_family_idx on public.feed (family_id, created_at desc);

create table if not exists public.reactions (
  feed_id   bigint not null references public.feed(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  emoji     text not null,
  created_at timestamptz not null default now(),
  primary key (feed_id, member_id, emoji)
);

-- ─────────────────────────────── приглашения и настройки ─────────────────────

create table if not exists public.invites (
  code       text primary key,
  family_id  uuid not null references public.families(id) on delete cascade,
  member_id  uuid references public.members(id) on delete cascade,
  role       text not null default 'child' check (role in ('admin', 'child')),
  expires_at timestamptz,
  used_at    timestamptz,
  used_by    uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- приватные настройки (токен Telegram и т.п.). RLS включён, политик нет:
-- доступ только через security definer функции.
create table if not exists public.app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);


-- ═══════════════════════════════════════════════════════════════
-- 0002_rls.sql
-- ═══════════════════════════════════════════════════════════════

-- FamilyQuest · 0002 — RLS, права, помощники доступа
-- Принцип: чтение — по своей семье; запись в домен — только через RPC
-- (security definer), чтобы нельзя было подкрутить баллы из браузера.

-- ───────────────────────────── помощники (обходят RLS) ──────────────────────

create or replace function public.current_member_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.id
  from public.members m
  where m.user_id = auth.uid() and m.deleted_at is null
  limit 1;
$$;

create or replace function public.current_family_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.family_id
  from public.members m
  where m.user_id = auth.uid() and m.deleted_at is null
  limit 1;
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members m
    where m.user_id = auth.uid() and m.role = 'admin' and m.deleted_at is null
  );
$$;

-- ───────────────────────────── включение RLS ────────────────────────────────

alter table public.families            enable row level security;
alter table public.members             enable row level security;
alter table public.task_templates      enable row level security;
alter table public.assignments         enable row level security;
alter table public.ledger              enable row level security;
alter table public.levels              enable row level security;
alter table public.streaks             enable row level security;
alter table public.achievements        enable row level security;
alter table public.member_achievements enable row level security;
alter table public.rewards             enable row level security;
alter table public.redemptions         enable row level security;
alter table public.feed                enable row level security;
alter table public.reactions           enable row level security;
alter table public.invites             enable row level security;
alter table public.app_settings        enable row level security;

-- ───────────────────────────── политики ─────────────────────────────────────

-- families
drop policy if exists families_select on public.families;
create policy families_select on public.families
  for select to authenticated using (id = public.current_family_id());

drop policy if exists families_admin_update on public.families;
create policy families_admin_update on public.families
  for update to authenticated
  using (public.is_admin() and id = public.current_family_id())
  with check (public.is_admin() and id = public.current_family_id());

-- members: читают все свои, меняет только админ (профиль ребёнка — тоже админ)
drop policy if exists members_select on public.members;
create policy members_select on public.members
  for select to authenticated
  using (family_id = public.current_family_id() and deleted_at is null);

drop policy if exists members_admin_insert on public.members;
create policy members_admin_insert on public.members
  for insert to authenticated
  with check (public.is_admin() and family_id = public.current_family_id());

drop policy if exists members_admin_update on public.members;
create policy members_admin_update on public.members
  for update to authenticated
  using (public.is_admin() and family_id = public.current_family_id())
  with check (public.is_admin() and family_id = public.current_family_id());

-- templates
drop policy if exists templates_select on public.task_templates;
create policy templates_select on public.task_templates
  for select to authenticated using (family_id = public.current_family_id());

drop policy if exists templates_admin_insert on public.task_templates;
create policy templates_admin_insert on public.task_templates
  for insert to authenticated
  with check (public.is_admin() and family_id = public.current_family_id());

drop policy if exists templates_admin_update on public.task_templates;
create policy templates_admin_update on public.task_templates
  for update to authenticated
  using (public.is_admin() and family_id = public.current_family_id())
  with check (public.is_admin() and family_id = public.current_family_id());

drop policy if exists templates_admin_delete on public.task_templates;
create policy templates_admin_delete on public.task_templates
  for delete to authenticated
  using (public.is_admin() and family_id = public.current_family_id());

-- assignments: свои задачи + общая очередь видны всем; запись — только через RPC
drop policy if exists assignments_select on public.assignments;
create policy assignments_select on public.assignments
  for select to authenticated
  using (
    family_id = public.current_family_id()
    and (
      assignee_id = public.current_member_id()
      or assignee_id is null
      or public.is_admin()
    )
  );

-- ledger: свои операции или все админу
drop policy if exists ledger_select on public.ledger;
create policy ledger_select on public.ledger
  for select to authenticated
  using (
    family_id = public.current_family_id()
    and (member_id = public.current_member_id() or public.is_admin())
  );

-- справочники
drop policy if exists levels_select on public.levels;
create policy levels_select on public.levels for select to authenticated using (true);

drop policy if exists achievements_select on public.achievements;
create policy achievements_select on public.achievements for select to authenticated using (true);

drop policy if exists member_achievements_select on public.member_achievements;
create policy member_achievements_select on public.member_achievements
  for select to authenticated
  using (exists (
    select 1 from public.members m
    where m.id = member_achievements.member_id
      and m.family_id = public.current_family_id()
      and m.deleted_at is null
  ));

-- streaks
drop policy if exists streaks_select on public.streaks;
create policy streaks_select on public.streaks
  for select to authenticated
  using (exists (
    select 1 from public.members m
    where m.id = streaks.member_id
      and m.family_id = public.current_family_id()
  ));

-- rewards / redemptions
drop policy if exists rewards_select on public.rewards;
create policy rewards_select on public.rewards
  for select to authenticated using (family_id = public.current_family_id());

drop policy if exists rewards_admin_all on public.rewards;
create policy rewards_admin_all on public.rewards
  for all to authenticated
  using (public.is_admin() and family_id = public.current_family_id())
  with check (public.is_admin() and family_id = public.current_family_id());

drop policy if exists redemptions_select on public.redemptions;
create policy redemptions_select on public.redemptions
  for select to authenticated
  using (
    member_id = public.current_member_id()
    or (public.is_admin() and exists (
      select 1 from public.members m
      where m.id = redemptions.member_id and m.family_id = public.current_family_id()
    ))
  );

-- лента
drop policy if exists feed_select on public.feed;
create policy feed_select on public.feed
  for select to authenticated using (family_id = public.current_family_id());

-- реакции: ставит только свою
drop policy if exists reactions_select on public.reactions;
create policy reactions_select on public.reactions
  for select to authenticated
  using (exists (
    select 1 from public.feed f
    where f.id = reactions.feed_id and f.family_id = public.current_family_id()
  ));

drop policy if exists reactions_insert on public.reactions;
create policy reactions_insert on public.reactions
  for insert to authenticated
  with check (member_id = public.current_member_id());

drop policy if exists reactions_delete on public.reactions;
create policy reactions_delete on public.reactions
  for delete to authenticated using (member_id = public.current_member_id());

-- приглашения — только админ
drop policy if exists invites_admin_select on public.invites;
create policy invites_admin_select on public.invites
  for select to authenticated
  using (public.is_admin() and family_id = public.current_family_id());

-- app_settings: политик нет — доступ только из security definer функций

-- ───────────────────────────── права ────────────────────────────────────────

grant usage on schema public to anon, authenticated;

grant select on public.families, public.members, public.task_templates,
  public.assignments, public.ledger, public.levels, public.streaks,
  public.achievements, public.member_achievements, public.rewards,
  public.redemptions, public.feed, public.reactions, public.invites
  to authenticated;

grant insert, update, delete on public.reactions to authenticated;
grant insert, update, delete on public.task_templates to authenticated;
grant insert, update, delete on public.rewards to authenticated;
grant insert, update on public.members to authenticated;
grant update on public.families to authenticated;
grant insert on public.members to authenticated;

-- запись в домен — только через функции
revoke insert, update, delete on public.assignments from anon, authenticated;
revoke insert, update, delete on public.ledger from anon, authenticated;
revoke insert, update, delete on public.redemptions from anon, authenticated;
revoke all on public.app_settings from anon, authenticated;
revoke all on public.invites from anon;


-- ═══════════════════════════════════════════════════════════════
-- 0003_engine.sql
-- ═══════════════════════════════════════════════════════════════

-- FamilyQuest · 0003 — движок: начисление, одобрение, материализация, прогресс
-- Вся бизнес-логика в SQL: браузер не может подкрутить баллы напрямую.

-- ───────────────────────────── формулы ──────────────────────────────────────

-- Гандикап по возрасту: младшим сложнее даётся та же работа,
-- поэтому коэффициент применяется только к опыту (уровню), не к монетам.
create or replace function public.age_coeff(p_birth date)
returns numeric
language sql
stable
as $$
  select case
    when p_birth is null then 1.0
    when extract(year from age(p_birth)) < 8  then 1.8
    when extract(year from age(p_birth)) < 11 then 1.6
    when extract(year from age(p_birth)) < 14 then 1.4
    when extract(year from age(p_birth)) < 18 then 1.2
    else 1.0
  end::numeric;
$$;

-- Комбо: +0.1 за каждые 3 дня серии, максимум ×2.0 на 30 днях.
create or replace function public.combo_mult(p_streak integer)
returns numeric
language sql
immutable
as $$
  select 1.0 + 0.1 * (least(greatest(coalesce(p_streak, 0), 0), 30) / 3);
$$;

-- ───────────────────────────── лента ────────────────────────────────────────

create or replace function public.push_feed(
  p_family uuid,
  p_kind text,
  p_actor uuid,
  p_subject uuid,
  p_payload jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.feed (family_id, kind, actor_id, subject_id, payload)
  values (p_family, p_kind, p_actor, p_subject, coalesce(p_payload, '{}'::jsonb));
$$;

-- ───────────────────────────── достижения ───────────────────────────────────

create or replace function public.check_achievements(p_member uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_family uuid;
  v_tz text;
  v_total int := 0;
  v_trash int := 0;
  v_kitchen int := 0;
  v_clean int := 0;
  v_night int := 0;
  v_streak int := 0;
  v_before text[] := '{}';
  r record;
begin
  select m.family_id, f.timezone into v_family, v_tz
  from public.members m join public.families f on f.id = m.family_id
  where m.id = p_member;
  if v_family is null then return; end if;

  select count(*),
         count(*) filter (where a.category = 'мусор'),
         count(*) filter (where a.category = 'кухня'),
         count(*) filter (where a.category = 'уборка'),
         count(*) filter (where a.decided_at is not null
                            and extract(hour from (a.decided_at at time zone v_tz)) >= 23)
    into v_total, v_trash, v_kitchen, v_clean, v_night
  from public.assignments a
  where a.assignee_id = p_member and a.status = 'approved';

  select coalesce(s.current, 0) into v_streak from public.streaks s where s.member_id = p_member;
  v_streak := coalesce(v_streak, 0);

  select coalesce(array_agg(ma.code), '{}')
    into v_before
  from public.member_achievements ma
  where ma.member_id = p_member and ma.unlocked_at is not null;

  insert into public.member_achievements (member_id, code, progress, unlocked_at)
  values
    (p_member, 'first_task',  v_total,   case when v_total   >= 1  then now() end),
    (p_member, 'trash_lord',  v_trash,   case when v_trash   >= 25 then now() end),
    (p_member, 'iron_belly',  v_kitchen, case when v_kitchen >= 10 then now() end),
    (p_member, 'clean_hands', v_clean,   case when v_clean   >= 30 then now() end),
    (p_member, 'night_watch', v_night,   case when v_night   >= 1  then now() end),
    (p_member, 'streak_7',    v_streak,  case when v_streak  >= 7  then now() end),
    (p_member, 'streak_30',   v_streak,  case when v_streak  >= 30 then now() end)
  on conflict (member_id, code) do update
    set progress = greatest(public.member_achievements.progress, excluded.progress),
        unlocked_at = coalesce(public.member_achievements.unlocked_at, excluded.unlocked_at);

  for r in
    select ach.code, ach.title, ach.icon
    from public.member_achievements ma
    join public.achievements ach on ach.code = ma.code
    where ma.member_id = p_member
      and ma.unlocked_at is not null
      and not (ach.code = any (v_before))
  loop
    perform public.push_feed(v_family, 'achievement', p_member, p_member,
      jsonb_build_object('code', r.code, 'title', r.title, 'icon', r.icon));
  end loop;
end;
$$;

-- ───────────────────────────── начисление ───────────────────────────────────

create or replace function public.award_internal(
  p_assignment uuid,
  p_by uuid,
  p_late boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  m record;
  f record;
  s record;
  v_coins int := 0;
  v_xp int := 0;
  v_mult numeric := 1.0;
  v_age numeric := 1.0;
  v_streak int := 0;
  v_today date;
  v_inserted int := 0;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status = 'approved' then return; end if;

  select * into m from public.members where id = a.assignee_id;
  if not found then raise exception 'member_not_found'; end if;
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;

  -- Долг (duty) и опоздание оплачиваются нулём баллов — по правилам игры.
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    v_mult := coalesce((f.settings ->> 'event_multiplier')::numeric, 1.0);
    if v_mult <= 0 then v_mult := 1.0; end if;

    select * into s from public.streaks where member_id = a.assignee_id;
    if found and s.last_day = v_today then
      v_streak := greatest(s.current, 1);
    elsif found and s.last_day = v_today - 1 then
      v_streak := s.current + 1;
    else
      v_streak := 1;
    end if;

    v_age := public.age_coeff(m.birth_date);
    v_coins := round(a.weight * v_mult);
    v_xp := round(v_coins * v_age * public.combo_mult(v_streak));

    insert into public.streaks (member_id, current, best, last_day, updated_at)
    values (a.assignee_id, v_streak, v_streak, v_today, now())
    on conflict (member_id) do update
      set current = v_streak,
          best = greatest(public.streaks.best, v_streak),
          last_day = v_today,
          updated_at = now();
  end if;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (a.family_id, a.assignee_id, v_coins, v_xp, 'award', 'assignment', a.id,
          a.title, 'assign:' || a.id::text, p_by)
  on conflict (idempotency_key) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 and (v_coins <> 0 or v_xp <> 0) then
    update public.members
      set coins = coins + v_coins, xp_total = xp_total + v_xp
    where id = a.assignee_id;
  end if;

  update public.assignments
    set status = 'approved',
        decided_at = now(),
        decided_by = p_by,
        coins_awarded = v_coins,
        xp_awarded = v_xp
  where id = a.id;

  perform public.push_feed(
    a.family_id,
    case when p_late then 'task_late' else 'task_done' end,
    a.assignee_id, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category,
                       'coins', v_coins, 'xp', v_xp, 'late', p_late));

  perform public.check_achievements(a.assignee_id);
end;
$$;

-- ───────────────────────────── действия участника ───────────────────────────

create or replace function public.complete_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_admin boolean := public.is_admin();
  v_late boolean;
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;

  -- задача из общей очереди: кто первый выполнил, тот её и забрал
  if a.assignee_id is null then
    update public.assignments set assignee_id = v_me where id = p_id;
    perform public.push_feed(a.family_id, 'task_claimed', v_me, v_me,
      jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category));
    a.assignee_id := v_me;
  end if;

  if a.assignee_id <> v_me and not v_admin then raise exception 'forbidden'; end if;

  v_late := a.due_at is not null and now() > a.due_at;

  if a.approval = 'auto' or v_admin then
    perform public.award_internal(p_id, v_me, v_late);
  else
    update public.assignments
      set status = 'submitted', submitted_at = now()
    where id = p_id;
    perform public.push_feed(a.family_id, 'task_submitted', v_me, a.assignee_id,
      jsonb_build_object('assignment', p_id, 'title', a.title, 'category', a.category));
  end if;

  return (
    select jsonb_build_object('id', x.id, 'status', x.status,
                              'coins', x.coins_awarded, 'xp', x.xp_awarded)
    from public.assignments x where x.id = p_id
  );
end;
$$;

-- ── общая очередь: взять задачу себе / вернуть обратно ──────────────────────

create or replace function public.claim_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if a.assignee_id = v_me then
    return jsonb_build_object('id', p_id, 'status', a.status, 'mine', true);
  end if;
  if a.assignee_id is not null then raise exception 'already_taken'; end if;

  update public.assignments set assignee_id = v_me where id = p_id;

  perform public.push_feed(a.family_id, 'task_claimed', v_me, v_me,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category));

  return jsonb_build_object('id', p_id, 'status', a.status, 'mine', true);
end;
$$;

create or replace function public.release_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_admin boolean := public.is_admin();
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.assignee_id is null then
    return jsonb_build_object('id', p_id, 'status', a.status, 'pool', true);
  end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if a.assignee_id <> v_me and not v_admin then raise exception 'forbidden'; end if;

  update public.assignments set assignee_id = null where id = p_id;

  perform public.push_feed(a.family_id, 'task_released', v_me, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title));

  return jsonb_build_object('id', p_id, 'status', a.status, 'pool', true);
end;
$$;

create or replace function public.approve_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_late boolean;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.status not in ('submitted', 'pending') then raise exception 'not_awaiting'; end if;

  v_late := a.due_at is not null and coalesce(a.submitted_at, now()) > a.due_at;
  perform public.award_internal(p_id, v_me, v_late);

  return (select jsonb_build_object('id', x.id, 'status', x.status,
                                    'coins', x.coins_awarded, 'xp', x.xp_awarded)
          from public.assignments x where x.id = p_id);
end;
$$;

create or replace function public.reject_assignment(p_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.status <> 'submitted' then raise exception 'not_submitted'; end if;

  update public.assignments
    set status = 'rejected', decided_at = now(), decided_by = public.current_member_id(),
        note = coalesce(p_reason, note)
  where id = p_id;

  perform public.push_feed(a.family_id, 'task_rejected', public.current_member_id(), a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'reason', coalesce(p_reason, '')));

  return jsonb_build_object('id', p_id, 'status', 'rejected');
end;
$$;

-- «Простить»: задача закрывается без баллов, комбо не ломается.
create or replace function public.waive_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.status in ('approved', 'skipped') then raise exception 'already_closed'; end if;

  update public.assignments
    set status = 'skipped', decided_at = now(), decided_by = public.current_member_id()
  where id = p_id;

  perform public.push_feed(a.family_id, 'task_waived', public.current_member_id(), a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title));

  return jsonb_build_object('id', p_id, 'status', 'skipped');
end;
$$;

-- ───────────────────────────── фоновые операции ─────────────────────────────

create or replace function public.materialize_daily(
  p_family uuid default null,
  p_date date default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int := 0;
begin
  insert into public.assignments (family_id, template_id, title, category, assignee_id,
                                  created_by, kind, weight, approval, due_date, due_at, source)
  select t.family_id, t.id, t.title, t.category, t.assignee_id,
         t.created_by, t.kind, t.base_weight, t.approval, d.day,
         -- Если день сегодняшний, а время дедлайна уже прошло (например, задачи
         -- создаются в 21:00, а «завтрак» был в 08:30) — создаём задачу БЕЗ дедлайна,
         -- иначе она родится сразу просроченной.
         case
           when d.day = (now() at time zone f.timezone)::date
                and ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone) < now()
             then null
           else ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone)
         end,
         'template'
  from public.task_templates t
  join public.families f on f.id = t.family_id
  cross join lateral (
    select coalesce(p_date, (now() at time zone f.timezone)::date) as day
  ) d
  where t.active
    and (p_family is null or t.family_id = p_family)
    and (
      t.recurrence = 'daily'
      or (t.recurrence = 'weekly'
          and extract(isodow from d.day)::int = any (coalesce(t.weekdays,
                array[extract(isodow from d.day)::int])))
      or (t.recurrence = 'monthly' and extract(day from d.day)::int = 1)
    )
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Закрыть просроченные. Штрафы по умолчанию выключены
-- (families.settings->>'fines_enabled' = 'true' включает мягкий штраф 20%).
create or replace function public.close_overdue()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_count int := 0;
  v_penalty int;
  v_coins int;
  v_inserted int;
begin
  for r in
    select a.id, a.family_id, a.assignee_id, a.title, a.weight, a.kind,
           coalesce((f.settings ->> 'fines_enabled')::boolean, false) as fines
    from public.assignments a
    join public.families f on f.id = a.family_id
    where a.status = 'pending' and a.due_at is not null and a.due_at < now()
    for update of a skip locked
  loop
    -- Никто не взял задачу из общей очереди — убираем молча, виноватых нет.
    if r.assignee_id is null then
      update public.assignments
        set status = 'skipped', decided_at = now()
      where id = r.id;
      v_count := v_count + 1;
      continue;
    end if;

    -- Долг не «просрочивается»: закрываем молча, без штрафа и без записи в ленте.
    if r.kind = 'duty' or r.weight = 0 then
      update public.assignments
        set status = 'skipped', decided_at = now()
      where id = r.id;
      v_count := v_count + 1;
      continue;
    end if;

    update public.assignments
      set status = 'missed', decided_at = now()
    where id = r.id;

    perform public.push_feed(r.family_id, 'task_missed', r.assignee_id, r.assignee_id,
      jsonb_build_object('assignment', r.id, 'title', r.title));

    if r.fines and r.weight > 0 then
      v_penalty := round(r.weight * 0.2)::int;
      select coins into v_coins from public.members where id = r.assignee_id;
      v_penalty := least(v_penalty, coalesce(v_coins, 0));

      if v_penalty > 0 then
        insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                                   note, idempotency_key)
        values (r.family_id, r.assignee_id, -v_penalty, 0, 'penalty', 'assignment', r.id,
                r.title, 'penalty:' || r.id::text)
        on conflict (idempotency_key) do nothing;
        get diagnostics v_inserted = row_count;
        if v_inserted > 0 then
          update public.members set coins = coins - v_penalty where id = r.assignee_id;
        end if;
      end if;
    end if;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- ───────────────────────────── чтение для клиента ───────────────────────────

-- Список для экрана входа: доступен без авторизации, только имя/аватар.
-- Состав возвращаемых колонок меняется, а PostgreSQL не позволяет изменить его
-- через create or replace — поэтому удаляем функцию перед созданием.
drop function if exists public.login_members();

create or replace function public.login_members()
returns table (login text, display_name text, emoji text, color text, avatar_url text, role text)
language sql
stable
security definer
set search_path = public
as $$
  select m.login, m.display_name, m.emoji, m.color, m.avatar_url, m.role
  from public.members m
  where m.user_id is not null and m.deleted_at is null
  order by case when m.role = 'admin' then 0 else 1 end, m.created_at;
$$;

create or replace function public.my_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  f record;
  v_level record;
  v_next record;
  s record;
  v_today date;
  v_badges int := 0;
  v_open int := 0;
  v_streak int := 0;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1;
  if not found then return null; end if;

  select * into f from public.families where id = m.family_id;
  v_today := (now() at time zone f.timezone)::date;

  select * into v_level from public.levels where xp_threshold <= m.xp_total
    order by xp_threshold desc limit 1;
  select * into v_next from public.levels where xp_threshold > m.xp_total
    order by xp_threshold asc limit 1;

  select * into s from public.streaks where member_id = m.id;
  if found and s.last_day >= v_today - 1 then
    v_streak := s.current;
  end if;

  select count(*) into v_badges from public.member_achievements
    where member_id = m.id and unlocked_at is not null;

  select count(*) into v_open from public.assignments
    where (assignee_id = m.id or assignee_id is null)
      and status in ('pending', 'submitted')
      and (due_date = v_today or due_date is null or due_date < v_today);

  return jsonb_build_object(
    'id', m.id,
    'display_name', m.display_name,
    'emoji', m.emoji,
    'color', m.color,
    'avatar_url', m.avatar_url,
    'role', m.role,
    'login', m.login,
    'birth_date', m.birth_date,
    'age', case when m.birth_date is null then null
                else extract(year from age(m.birth_date))::int end,
    'coins', m.coins,
    'xp_total', m.xp_total,
    'level', jsonb_build_object(
      'idx', coalesce(v_level.idx, 0),
      'name', coalesce(v_level.name, 'Новичок'),
      'threshold', coalesce(v_level.xp_threshold, 0)),
    'next_level', case when v_next.idx is null then null
                       else jsonb_build_object('idx', v_next.idx, 'name', v_next.name,
                                               'threshold', v_next.xp_threshold) end,
    'streak', v_streak,
    'streak_best', coalesce(s.best, 0),
    'streak_freezes', coalesce(s.freezes, 0),
    'badges', v_badges,
    'open_tasks', v_open,
    'today', v_today,
    'family', jsonb_build_object('id', f.id, 'name', f.name, 'timezone', f.timezone,
                                 'coin_name', f.coin_name)
  );
end;
$$;

create or replace function public.my_today(p_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  f record;
  v_day date;
  v_result jsonb;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1;
  if not found then return '[]'::jsonb; end if;

  select * into f from public.families where id = m.family_id;
  v_day := coalesce(p_date, (now() at time zone f.timezone)::date);

  select coalesce(
           jsonb_agg(to_jsonb(x) - 'sort_due'
                     order by x.sort_due nulls last, x.weight desc),
           '[]'::jsonb)
    into v_result
  from (
    select a.id, a.title, a.category, a.kind, a.weight, a.approval, a.status,
           a.due_at, a.due_date, a.coins_awarded, a.xp_awarded, a.source,
           a.submitted_at, a.decided_at,
           (a.assignee_id is null) as in_pool,
           (a.assignee_id = m.id) as mine,
           case when a.due_at is not null and now() > a.due_at and a.status = 'pending'
                then true else false end as overdue,
           coalesce(a.due_at, a.created_at) as sort_due
    from public.assignments a
    where (a.assignee_id = m.id or a.assignee_id is null)
      and a.status <> 'skipped'
      and (a.due_date = v_day
           or a.due_date is null
           or (a.due_date < v_day and a.status = 'pending'))
  ) x;

  return v_result;
end;
$$;

create or replace function public.family_feed(p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_result jsonb;
begin
  if v_family is null then return '[]'::jsonb; end if;

  select coalesce(
           jsonb_agg(to_jsonb(x) order by x.created_at desc),
           '[]'::jsonb)
    into v_result
  from (
    select fe.id, fe.kind, fe.payload, fe.created_at,
           actor.display_name as actor_name,
           actor.emoji as actor_emoji,
           actor.color as actor_color,
           actor.avatar_url as actor_avatar_url,
           subject.display_name as subject_name,
           coalesce((
             select jsonb_agg(jsonb_build_object('emoji', r.emoji, 'member', r.member_id))
             from public.reactions r where r.feed_id = fe.id
           ), '[]'::jsonb) as reactions
    from public.feed fe
    left join public.members actor on actor.id = fe.actor_id
    left join public.members subject on subject.id = fe.subject_id
    where fe.family_id = v_family
    order by fe.created_at desc
    limit greatest(1, least(coalesce(p_limit, 30), 100))
  ) x;

  return v_result;
end;
$$;

-- Очередь на одобрение + картина дня для админа.
create or replace function public.admin_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_today date;
  v_submitted jsonb;
  v_today_tasks jsonb;
  v_members jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select (now() at time zone f.timezone)::date into v_today
  from public.families f where f.id = v_family;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.submitted_at), '[]'::jsonb)
    into v_submitted
  from (
    select a.id, a.title, a.category, a.weight, a.status, a.due_at, a.submitted_at,
           m.display_name as assignee_name, m.emoji as assignee_emoji, m.color as assignee_color,
           false as in_pool
    from public.assignments a
    join public.members m on m.id = a.assignee_id
    where a.family_id = v_family and a.status = 'submitted'
  ) x;

  select coalesce(jsonb_agg(to_jsonb(y) order by y.in_pool desc, y.due_at nulls last), '[]'::jsonb)
    into v_today_tasks
  from (
    select a.id, a.title, a.category, a.weight, a.status, a.due_at, a.approval,
           m.display_name as assignee_name, coalesce(m.emoji, '📥') as assignee_emoji,
           (a.assignee_id is null) as in_pool
    from public.assignments a
    left join public.members m on m.id = a.assignee_id
    where a.family_id = v_family and a.due_date = v_today
  ) y;

  select coalesce(jsonb_agg(to_jsonb(z) order by z.display_name), '[]'::jsonb)
    into v_members
  from (
    select m.id, m.login, m.display_name, m.emoji, m.color, m.avatar_url, m.role, m.birth_date,
           m.coins, m.xp_total, m.user_id is not null as has_account,
           case when m.birth_date is null then null
                else extract(year from age(m.birth_date))::int end as age
    from public.members m
    where m.family_id = v_family and m.deleted_at is null
  ) z;

  return jsonb_build_object(
    'date', v_today,
    'submitted', v_submitted,
    'today', v_today_tasks,
    'members', v_members
  );
end;
$$;

create or replace function public.my_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_me uuid := public.current_member_id();
  v_result jsonb;
begin
  if v_family is null then return '{"rewards": [], "redemptions": []}'::jsonb; end if;

  select jsonb_build_object(
    'rewards', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.price_coins)
      from (
        select rw.id, rw.title, rw.description, rw.tier, rw.price_coins, rw.stock
        from public.rewards rw
        where rw.family_id = v_family and rw.active
          and (rw.stock is null or rw.stock > 0)
      ) r), '[]'::jsonb),
    'redemptions', coalesce((
      select jsonb_agg(to_jsonb(rd) order by rd.created_at desc)
      from (
        select rp.id, rp.status, rp.coins_spent, rp.created_at,
               rw.title
        from public.redemptions rp
        join public.rewards rw on rw.id = rp.reward_id
        where rp.member_id = v_me
      ) rd), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- ───────────────────────────── управление семьёй ────────────────────────────

create or replace function public.create_member(
  p_display_name text,
  p_role text,
  p_login text,
  p_birth_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_member uuid;
  v_code text;
  v_login text := lower(regexp_replace(coalesce(p_login, ''), '[^a-zA-Z0-9_]', '', 'g'));
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if v_login = '' then raise exception 'login_required'; end if;
  if p_role not in ('admin', 'child') then raise exception 'bad_role'; end if;

  insert into public.members (family_id, login, role, display_name, birth_date)
  values (v_family, v_login, p_role, p_display_name, p_birth_date)
  returning id into v_member;

  insert into public.streaks (member_id) values (v_member) on conflict do nothing;

  v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
  insert into public.invites (code, family_id, member_id, role)
  values (v_code, v_family, v_member, p_role);

  return jsonb_build_object('member_id', v_member, 'login', v_login, 'code', v_code);
end;
$$;

create or replace function public.create_invite(p_member uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_role text;
  v_code text;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select role into v_role from public.members
  where id = p_member and family_id = v_family;
  if not found then raise exception 'member_not_found'; end if;

  v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
  insert into public.invites (code, family_id, member_id, role)
  values (v_code, v_family, p_member, v_role);

  return v_code;
end;
$$;

create or replace function public.redeem_reward(p_reward_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  m record;
  v_redemption uuid;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1;
  if not found then raise exception 'not_member'; end if;

  select * into r from public.rewards where id = p_reward_id and active for update;
  if not found then raise exception 'reward_not_found'; end if;
  if r.family_id <> m.family_id then raise exception 'forbidden'; end if;
  if r.price_coins > m.coins then raise exception 'not_enough_coins'; end if;
  if r.stock is not null and r.stock <= 0 then raise exception 'out_of_stock'; end if;

  insert into public.redemptions (member_id, reward_id, coins_spent)
  values (m.id, r.id, r.price_coins)
  returning id into v_redemption;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (r.family_id, m.id, -r.price_coins, 0, 'reward', 'redemption', v_redemption,
          r.title, 'redeem:' || v_redemption::text, m.id);

  update public.members set coins = coins - r.price_coins where id = m.id;
  if r.stock is not null then
    update public.rewards set stock = stock - 1 where id = r.id;
  end if;

  perform public.push_feed(r.family_id, 'reward_redeemed', m.id, m.id,
    jsonb_build_object('reward', r.title, 'coins', r.price_coins, 'redemption', v_redemption));

  return jsonb_build_object('redemption_id', v_redemption, 'coins_spent', r.price_coins);
end;
$$;

-- ───────────────────────────── регистрация участника ────────────────────────

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'invite', '')), ''));
  v_login text := lower(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'login', '')), ''));
  v_name text := coalesce(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), ''),
                          split_part(new.email, '@', 1));
  v_inv public.invites;
  v_member public.members;
begin
  if v_code is null then
    return new;  -- регистрация без инвайта: доступа к данным не будет
  end if;

  select * into v_inv from public.invites where code = v_code for update;
  if not found then raise exception 'invite_not_found'; end if;
  if v_inv.used_at is not null then raise exception 'invite_used'; end if;
  if v_inv.expires_at is not null and v_inv.expires_at < now() then
    raise exception 'invite_expired';
  end if;

  if v_inv.member_id is not null then
    update public.members
      set user_id = new.id,
          login = coalesce(public.members.login, v_login, split_part(new.email, '@', 1))
    where id = v_inv.member_id
    returning * into v_member;
  else
    insert into public.members (family_id, user_id, login, role, display_name)
    values (v_inv.family_id, new.id,
            coalesce(v_login, split_part(new.email, '@', 1)),
            v_inv.role, v_name)
    returning * into v_member;
  end if;

  update public.invites set used_at = now(), used_by = new.id where code = v_inv.code;

  insert into public.streaks (member_id) values (v_member.id) on conflict do nothing;

  perform public.push_feed(v_member.family_id, 'member_joined', v_member.id, v_member.id,
    jsonb_build_object('name', v_member.display_name));

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────────── права на функции ─────────────────────────────

do $$
declare
  s text;
begin
  foreach s in array array[
    'public.current_member_id()',
    'public.current_family_id()',
    'public.is_admin()',
    'public.age_coeff(date)',
    'public.combo_mult(integer)',
    'public.push_feed(uuid, text, uuid, uuid, jsonb)',
    'public.check_achievements(uuid)',
    'public.award_internal(uuid, uuid, boolean)',
    'public.complete_assignment(uuid)',
    'public.claim_assignment(uuid)',
    'public.release_assignment(uuid)',
    'public.approve_assignment(uuid)',
    'public.reject_assignment(uuid, text)',
    'public.waive_assignment(uuid)',
    'public.materialize_daily(uuid, date)',
    'public.close_overdue()',
    'public.my_profile()',
    'public.my_today(date)',
    'public.family_feed(integer)',
    'public.admin_queue()',
    'public.my_rewards()',
    'public.create_member(text, text, text, date)',
    'public.create_invite(uuid)',
    'public.redeem_reward(uuid)'
  ]
  loop
    execute format('revoke all on function %s from public, anon', s);
    execute format('grant execute on function %s to authenticated', s);
  end loop;

  -- экран входа работает без авторизации
  execute 'revoke all on function public.login_members() from public';
  execute 'grant execute on function public.login_members() to anon, authenticated';
  execute 'grant execute on function public.handle_new_user() to supabase_auth_admin, postgres, service_role';
end;
$$;

-- ───────────────────────────── разовая задача (админ) ───────────────────────

create or replace function public.create_oneoff_assignment(
  p_title text,
  p_assignee uuid,
  p_weight integer,
  p_category text,
  p_due_at timestamptz,
  p_approval text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_tz text;
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select timezone into v_tz from public.families where id = v_family;

  insert into public.assignments (family_id, title, category, assignee_id, created_by,
                                  kind, weight, approval, due_date, due_at, source)
  values (
    v_family,
    coalesce(nullif(btrim(p_title), ''), 'Задача'),
    coalesce(nullif(btrim(p_category), ''), 'дом'),
    p_assignee,
    public.current_member_id(),
    case when coalesce(p_weight, 0) <= 0 then 'duty' else 'quest' end,
    greatest(coalesce(p_weight, 0), 0),
    case when p_approval = 'review' then 'review' else 'auto' end,
    case when p_due_at is null then null
         else (p_due_at at time zone v_tz)::date end,
    p_due_at,
    'manual'
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.create_oneoff_assignment(text, uuid, integer, text, timestamptz, text)
  from public, anon;
grant execute on function public.create_oneoff_assignment(text, uuid, integer, text, timestamptz, text)
  to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0004_cron.sql
-- ═══════════════════════════════════════════════════════════════

-- FamilyQuest · 0004 — расписание (pg_cron)
-- Supabase free tier: pg_cron есть в списке расширений, включается этим файлом.
-- Время в UTC. Москва = UTC+3, поэтому «00:05 по Москве» = 21:05 UTC.

create extension if not exists pg_cron;

do $$
declare
  j bigint;
begin
  -- снимаем прошлые задания, чтобы файл можно было применять повторно
  for j in select jobid from cron.job where jobname like 'fq-%'
  loop
    perform cron.unschedule(j);
  end loop;

  -- создать экземпляры ежедневных/еженедельных задач на новый день
  perform cron.schedule(
    'fq-materialize',
    '5 21 * * *',
    $cron$ select public.materialize_daily(); $cron$
  );

  -- заняться просрочками и напомнить о дедлайнах
  perform cron.schedule(
    'fq-close-overdue',
    '*/5 * * * *',
    $cron$ select public.close_overdue(); $cron$
  );
exception
  when others then
    raise notice 'pg_cron не настроен (%): %', sqlstate, sqlerrm;
end;
$$;

-- Полезное для проверки:
--   select jobid, jobname, schedule, active from cron.job order by jobid;
--   select * from cron.job_run_details order by start_time desc limit 20;


-- ═══════════════════════════════════════════════════════════════
-- 0005_seed.sql
-- ═══════════════════════════════════════════════════════════════

-- FamilyQuest · 0005 — стартовые данные (семья, уровни, задачи, призы)
-- Файл идемпотентен: повторное применение ничего не дублирует.
--
-- ВАЖНО: даты рождения ниже — заглушки (год посчитан по возрасту 38/35/10 на 2026-й).
-- Поставь точные: админка → Участники, или SQL:
--   update public.members set birth_date = '1988-04-12' where login = 'papa';

-- ───────────────────────────── семья ────────────────────────────────────────

insert into public.families (id, name, timezone, coin_name, xp_name, settings)
values ('11111111-1111-1111-1111-111111111111', 'Наша семья', 'Europe/Moscow', 'монеты', 'опыт',
        jsonb_build_object('fines_enabled', false, 'event_multiplier', 1))
on conflict (id) do nothing;

-- ───────────────────────────── участники ────────────────────────────────────

insert into public.members (id, family_id, login, role, display_name, emoji, color, birth_date)
values
  ('22222222-2222-2222-2222-222222222201', '11111111-1111-1111-1111-111111111111',
   'papa',    'admin', 'Папа',   '🧔', '#6aa8ff', '1988-03-15'),
  ('22222222-2222-2222-2222-222222222202', '11111111-1111-1111-1111-111111111111',
   'mama',    'admin', 'Мама',   '👩', '#e07a9b', '1991-06-20'),
  ('22222222-2222-2222-2222-222222222203', '11111111-1111-1111-1111-111111111111',
   'alyosha', 'child', 'Алёша',  '🧒', '#7ecb8f', '2016-02-10')
on conflict (id) do nothing;

insert into public.streaks (member_id)
select id from public.members where family_id = '11111111-1111-1111-1111-111111111111'
on conflict (member_id) do nothing;

-- Портреты из public/art (см. ART.md). Путь относительный — работает и в корне домена,
-- и в подпапке GitHub Pages.
update public.members set avatar_url = './art/avatar-papa.webp'    where login = 'papa';
update public.members set avatar_url = './art/avatar-mama.webp'    where login = 'mama';
update public.members set avatar_url = './art/avatar-alyosha.webp' where login = 'alyosha';

-- ───────────────────────────── уровни ───────────────────────────────────────
-- Прогресс монотонный: опыт не снимается, поэтому понизить уровень нельзя.

insert into public.levels (idx, name, xp_threshold) values
  (1,  'Новичок',          0),
  (2,  'Ученик',         100),
  (3,  'Подмастерье',    250),
  (4,  'Хозяин',         450),
  (5,  'Мастер',         700),
  (6,  'Магистр',       1000),
  (7,  'Хранитель Очага', 1400),
  (8,  'Сенешаль',      1900),
  (9,  'Властелин Пыли', 2500),
  (10, 'Сэр Чистые Руки', 3200),
  (11, 'Легенда очага',  4000),
  (12, 'Легенда семьи',  5000)
on conflict (idx) do update set name = excluded.name, xp_threshold = excluded.xp_threshold;

-- ───────────────────────────── достижения ───────────────────────────────────

insert into public.achievements (code, title, description, hidden, icon, rule) values
  ('first_task',  'Первый шаг',          'Первая закрытая задача',                      false, '🎯', '{"type":"count","n":1}'),
  ('trash_lord',  'Повелитель мусора',   '25 раз вынести мусор',                        false, '🗑️', '{"type":"count","category":"мусор","n":25}'),
  ('iron_belly',  'Железный желудок',    '10 задач на кухне',                           false, '🍳', '{"type":"count","category":"кухня","n":10}'),
  ('clean_hands', 'Сэр Чистые Руки',     '30 задач по уборке',                          false, '🧼', '{"type":"count","category":"уборка","n":30}'),
  ('night_watch', 'Ночной дозор',        'Закрыть задачу после 23:00',                  true,  '🌙', '{"type":"night"}'),
  ('streak_7',    'Неделя без пропусков','7 дней подряд с выполненной задачей',          false, '🔥', '{"type":"streak","n":7}'),
  ('streak_30',   'Месяц в ритме',       '30 дней подряд с выполненной задачей',         true,  '🏆', '{"type":"streak","n":30}')
on conflict (code) do update set
  title = excluded.title, description = excluded.description,
  hidden = excluded.hidden, icon = excluded.icon, rule = excluded.rule;

-- ───────────────────────────── шаблоны задач ────────────────────────────────

insert into public.task_templates
  (id, family_id, assignee_id, title, category, kind, base_weight, recurrence, weekdays,
   due_time, approval, active)
values
  -- Папа
  ('33333333-3333-3333-3333-333333333301', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222201', 'Оплатить квитанции', 'бюрократия', 'quest', 20,
   'monthly', null, '20:00', 'review', true),
  ('33333333-3333-3333-3333-333333333302', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222201', 'Сходить в магазин', 'дом', 'quest', 25,
   'weekly', array[6], '18:00', 'review', true),
  ('33333333-3333-3333-3333-333333333303', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222201', 'Своя посуда', 'кухня', 'duty', 0,
   'daily', null, '21:00', 'auto', true),

  -- Мама
  ('33333333-3333-3333-3333-333333333304', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222202', 'Приготовить ужин', 'кухня', 'quest', 30,
   'daily', null, '19:00', 'review', true),
  ('33333333-3333-3333-3333-333333333305', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222202', 'Помыть полы', 'уборка', 'quest', 20,
   'weekly', array[6], '12:00', 'review', true),
  ('33333333-3333-3333-3333-333333333306', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222202', 'Постирать и развесить бельё', 'дом', 'quest', 25,
   'weekly', array[3], '11:00', 'auto', true),

  -- Алёша
  ('33333333-3333-3333-3333-333333333307', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222203', 'Своя комната', 'дом', 'duty', 0,
   'daily', null, '20:30', 'auto', true),
  ('33333333-3333-3333-3333-333333333308', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222203', 'Своя посуда', 'кухня', 'duty', 0,
   'daily', null, '21:00', 'auto', true),
  ('33333333-3333-3333-3333-333333333309', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222203', 'Вынести мусор', 'мусор', 'quest', 10,
   'daily', null, '19:30', 'auto', true),
  ('33333333-3333-3333-3333-333333333310', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222203', 'Погулять с собакой', 'питомцы', 'quest', 12,
   'daily', null, '18:00', 'auto', true),
  ('33333333-3333-3333-3333-333333333311', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222203', 'Зарядка 15 минут', 'развитие', 'quest', 8,
   'daily', null, '08:30', 'auto', true),
  ('33333333-3333-3333-3333-333333333312', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222203', 'Прочитать 30 страниц', 'развитие', 'quest', 15,
   'daily', null, '21:30', 'review', true),
  ('33333333-3333-3333-3333-333333333313', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222203', 'Помыть посуду за всех', 'кухня', 'quest', 15,
   'daily', null, '20:00', 'auto', true),
  ('33333333-3333-3333-3333-333333333314', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222203', 'Пропылесосить', 'уборка', 'quest', 25,
   'weekly', array[6], '11:00', 'review', true),
  ('33333333-3333-3333-3333-333333333315', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222203', 'Полить цветы', 'дом', 'quest', 8,
   'weekly', array[2], '17:00', 'auto', true),

  -- ещё несколько ежедневных дел родителям, чтобы доска не пустовала
  ('33333333-3333-3333-3333-333333333316', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222201', 'Приготовить завтрак', 'кухня', 'quest', 20,
   'daily', null, '08:30', 'review', true),
  ('33333333-3333-3333-3333-333333333317', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222201', 'Вынести мусор вечером', 'мусор', 'quest', 10,
   'daily', null, '19:30', 'auto', true),
  ('33333333-3333-3333-3333-333333333318', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222201', 'Помыть посуду после ужина', 'кухня', 'quest', 15,
   'daily', null, '20:45', 'auto', true),
  ('33333333-3333-3333-3333-333333333319', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222202', 'Помыть посуду после завтрака', 'кухня', 'quest', 12,
   'daily', null, '09:30', 'auto', true),
  ('33333333-3333-3333-3333-333333333320', '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-222222222202', 'Разобрать холодильник', 'кухня', 'quest', 25,
   'monthly', null, '12:00', 'review', true)
on conflict (id) do nothing;

-- «Квесты» больше не закреплены за человеком: они попадают в общий котёл, и взять
-- их может кто угодно. «Долг» (своя комната, своя посуда) остаётся личным.
  update public.task_templates set assignee_id = null where kind = 'quest'
    and id between '33333333-3333-3333-3333-333333333301'::uuid
               and '33333333-3333-3333-3333-333333333320'::uuid;

-- уже созданные на сегодня задачи переводим в общую очередь
update public.assignments a
   set assignee_id = null
 where a.status = 'pending'
   and a.template_id is not null
   and exists (
     select 1 from public.task_templates t
     where t.id = a.template_id and t.assignee_id is null
   );

-- ───────────────────────────── призы ────────────────────────────────────────

insert into public.rewards (id, family_id, title, description, tier, price_coins, stock)
values
  ('44444444-4444-4444-4444-444444444401', '11111111-1111-1111-1111-111111111111',
   'Выбор фильма на вечер', 'Какой фильм смотрим — решаешь ты', 'micro', 40, null),
  ('44444444-4444-4444-4444-444444444402', '11111111-1111-1111-1111-111111111111',
   'Час игр сверх лимита', 'Плюс один час экранного времени', 'micro', 60, null),
  ('44444444-4444-4444-4444-444444444403', '11111111-1111-1111-1111-111111111111',
   'Не мыть посуду один раз', 'Разовая индульгенция', 'micro', 50, null),
  ('44444444-4444-4444-4444-444444444404', '11111111-1111-1111-1111-111111111111',
   'Новая книга', 'Любая книга в пределах разумного', 'medium', 200, null),
  ('44444444-4444-4444-4444-444444444405', '11111111-1111-1111-1111-111111111111',
   'Поход в кино', 'Всем составом, с попкорном', 'medium', 250, null),
  ('44444444-4444-4444-4444-444444444406', '11111111-1111-1111-1111-111111111111',
   'Настольная игра', 'Выбираешь ты, играем вместе', 'global', 400, null)
on conflict (id) do nothing;

-- ───────────────────────────── стартовое приглашение ────────────────────────
-- Код генерируется случайно (в репозитории его нет). Посмотреть:
--   select code from public.invites where used_at is null;

insert into public.invites (code, family_id, member_id, role)
select upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8)),
       '11111111-1111-1111-1111-111111111111',
       '22222222-2222-2222-2222-222222222201',
       'admin'
where not exists (
  select 1 from public.invites
  where family_id = '11111111-1111-1111-1111-111111111111' and used_at is null
);

-- ───────────────────────────── заготовки на сегодня ─────────────────────────
-- Материализуем задачи на сегодня, чтобы после установки не было пустого экрана.

-- Разовая уборка: «долг» больше не помечается как просроченный (см. close_overdue),
-- поэтому старые записи переводим в нейтральное «пропущено».
update public.assignments
   set status = 'skipped'
 where status = 'missed' and (kind = 'duty' or weight = 0);

select public.materialize_daily('11111111-1111-1111-1111-111111111111', null);


-- ═══════════════════════════════════════════════════════════════
-- 0006_push.sql
-- ═══════════════════════════════════════════════════════════════

-- FamilyQuest · 0006 — web push: подписки устройств, журнал отправок, рассылка
--
-- Как работает:
--   1. клиент подписывается на push и сохраняет endpoint через RPC push_subscribe();
--   2. pg_cron каждые 5 минут вызывает push_tick();
--   3. push_tick находит задачи с дедлайном в ближайший час, помечает их в push_log
--      (чтобы не повторяться) и отдаёт список в Edge Function через pg_net;
--   4. функция-отправитель (supabase/functions/push) рассылает уведомления.

create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid not null references public.members(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists push_subs_member_idx on public.push_subscriptions (member_id);

-- Что уже отправляли: защита от повторов при каждом запуске cron.
create table if not exists public.push_log (
  id          bigserial primary key,
  member_id   uuid not null references public.members(id) on delete cascade,
  dedupe_key  text not null,
  created_at  timestamptz not null default now(),
  unique (member_id, dedupe_key)
);

alter table public.push_subscriptions enable row level security;
alter table public.push_log enable row level security;

-- Клиент не читает таблицы напрямую: только через функции ниже.
revoke all on public.push_subscriptions from anon, authenticated;
revoke all on public.push_log from anon, authenticated;

-- ───────────────────────────── подписка устройства ──────────────────────────

create or replace function public.push_subscribe(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
begin
  if v_me is null then raise exception 'not_member'; end if;
  if coalesce(btrim(p_endpoint), '') = '' then raise exception 'bad_endpoint'; end if;

  insert into public.push_subscriptions (member_id, endpoint, p256dh, auth, user_agent)
  values (v_me, p_endpoint, p_p256dh, p_auth, p_agent)
  on conflict (endpoint) do update
    set member_id = v_me,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        updated_at = now();

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.push_unsubscribe(p_endpoint text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
begin
  if v_me is null then raise exception 'not_member'; end if;

  delete from public.push_subscriptions
   where endpoint = p_endpoint and member_id = v_me;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.my_push_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
  v_count int := 0;
begin
  if v_me is null then return jsonb_build_object('count', 0); end if;

  select count(*) into v_count
  from public.push_subscriptions where member_id = v_me;

  return jsonb_build_object('count', v_count);
end;
$$;

-- ───────────────────────────── рассылка ─────────────────────────────────────

-- Адрес функции и общий секрет лежат в приватной app_settings:
--   insert into public.app_settings (key, value)
--   values ('push_function', jsonb_build_object('url', '...', 'secret', '...'));
create or replace function public.push_tick()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
  v_tz text;
  v_items jsonb := '[]'::jsonb;
  v_cleaned int := 0;
begin
  select value ->> 'url', value ->> 'secret'
    into v_url, v_secret
  from public.app_settings where key = 'push_function';

  if coalesce(v_url, '') = '' then
    return jsonb_build_object('skipped', true, 'reason', 'push_function не настроен');
  end if;

  select timezone into v_tz from public.families order by created_at limit 1;
  v_tz := coalesce(v_tz, 'Europe/Moscow');

  with candidates as (
    select a.id, a.assignee_id, a.title, a.due_at
    from public.assignments a
    where a.status = 'pending'
      and a.assignee_id is not null
      and a.due_at is not null
      and a.due_at between now() and now() + interval '60 minutes'
      and not exists (
        select 1 from public.push_log l
        where l.member_id = a.assignee_id
          and l.dedupe_key = 'due:' || a.id::text
      )
  ), logged as (
    insert into public.push_log (member_id, dedupe_key)
    select c.assignee_id, 'due:' || c.id::text from candidates c
    on conflict do nothing
    returning member_id, dedupe_key
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'member_id', c.assignee_id,
           'title', 'Скоро дедлайн',
           'body', c.title || ' — до ' || to_char(c.due_at at time zone v_tz, 'HH24:MI'),
           'url', './#/today'
         )), '[]'::jsonb)
    into v_items
  from candidates c
  join logged l on l.dedupe_key = 'due:' || c.id::text;

  delete from public.push_log where created_at < now() - interval '14 days';
  get diagnostics v_cleaned = row_count;

  if v_items = '[]'::jsonb then
    return jsonb_build_object('sent', 0, 'cleaned', v_cleaned);
  end if;

  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('items', v_items),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-secret', v_secret
    ),
    timeout_milliseconds := 15000
  );

  return jsonb_build_object('sent', jsonb_array_length(v_items), 'cleaned', v_cleaned);
exception
  when undefined_function then
    return jsonb_build_object('error', 'pg_net не включён');
  when others then
    return jsonb_build_object('error', sqlerrm);
end;
$$;

-- Ручной тест: отправить уведомление себе (или всем, если null).
create or replace function public.push_test(p_member uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
  v_items jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select value ->> 'url', value ->> 'secret'
    into v_url, v_secret
  from public.app_settings where key = 'push_function';

  if coalesce(v_url, '') = '' then
    return jsonb_build_object('error', 'push_function не настроен');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'member_id', m.id,
           'title', 'FamilyQuest',
           'body', 'Проверка уведомлений — всё работает.',
           'url', './#/today'
         )), '[]'::jsonb)
    into v_items
  from public.members m
  where m.deleted_at is null
    and (p_member is null or m.id = p_member);

  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('items', v_items),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 15000
  );

  return jsonb_build_object('sent', jsonb_array_length(v_items));
end;
$$;

-- ───────────────────────────── права ────────────────────────────────────────

do $$
begin
  execute 'revoke all on function public.push_subscribe(text, text, text, text) from public, anon';
  execute 'grant execute on function public.push_subscribe(text, text, text, text) to authenticated';
  execute 'revoke all on function public.push_unsubscribe(text) from public, anon';
  execute 'grant execute on function public.push_unsubscribe(text) to authenticated';
  execute 'revoke all on function public.my_push_state() from public, anon';
  execute 'grant execute on function public.my_push_state() to authenticated';
  execute 'revoke all on function public.push_test(uuid) from public, anon';
  execute 'grant execute on function public.push_test(uuid) to authenticated';
  -- push_tick вызывает только планировщик
  execute 'revoke all on function public.push_tick() from public, anon, authenticated';
end;
$$;

-- ───────────────────────────── расписание ───────────────────────────────────

do $$
declare
  j bigint;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    for j in select jobid from cron.job where jobname = 'fq-push-tick'
    loop
      perform cron.unschedule(j);
    end loop;

    perform cron.schedule('fq-push-tick', '*/5 * * * *', $cron$ select public.push_tick(); $cron$);
  else
    raise notice 'pg_cron не установлен — push_tick придётся вызывать вручную или извне';
  end if;
exception
  when others then
    raise notice 'расписание push не создано: %', sqlerrm;
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0007_expedition_cancellations.sql
-- ═══════════════════════════════════════════════════════════════

-- FamilyQuest · право владельца и журнал отмены задач.
create table if not exists public.family_task_owners (
  family_id uuid primary key references public.families(id),
  member_id uuid not null unique references public.members(id)
);

-- Привязка к существующему профилю Папы, а не к изменяемому отображаемому имени.
insert into public.family_task_owners (family_id, member_id)
select family_id, id from public.members
where id = '22222222-2222-2222-2222-222222222201'
on conflict (family_id) do nothing;

alter table public.family_task_owners enable row level security;
revoke all on public.family_task_owners from public, anon, authenticated;

create or replace function public.can_cancel_tasks()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.family_task_owners o
    join public.members m on m.id = o.member_id and m.family_id = o.family_id
    where m.user_id = auth.uid() and m.deleted_at is null and m.role = 'admin'
  );
$$;

alter table public.assignments drop constraint if exists assignments_status_check;
alter table public.assignments add constraint assignments_status_check
  check (status in ('pending', 'submitted', 'approved', 'rejected', 'missed', 'skipped', 'cancelled'));

create table if not exists public.assignment_cancellations (
  assignment_id uuid primary key references public.assignments(id),
  family_id uuid not null references public.families(id),
  member_id uuid references public.members(id),
  cancelled_by uuid not null references public.members(id),
  title text not null,
  reason text not null,
  award_entry_id bigint references public.ledger(id),
  coins_awarded integer not null check (coins_awarded >= 0),
  coins_reversed integer not null check (coins_reversed between 0 and coins_awarded),
  balance_after integer check (balance_after >= 0),
  created_at timestamptz not null default now()
);

create index if not exists assignment_cancellations_family_date
  on public.assignment_cancellations (family_id, created_at desc);

alter table public.assignment_cancellations enable row level security;
revoke all on public.assignment_cancellations from public, anon, authenticated;
grant select on public.assignment_cancellations to authenticated;
drop policy if exists assignment_cancellations_select on public.assignment_cancellations;
create policy assignment_cancellations_select on public.assignment_cancellations
  for select to authenticated using (
    family_id = public.current_family_id()
    and (member_id = public.current_member_id() or public.can_cancel_tasks())
  );

create or replace function public.cancel_assignment(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.assignments;
  original public.ledger;
  cancellation public.assignment_cancellations;
  v_actor uuid := public.current_member_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_balance integer;
  v_before integer := 0;
  v_reversed integer := 0;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;

  select * into a from public.assignments
  where id = p_id and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;

  select * into cancellation from public.assignment_cancellations where assignment_id = p_id;
  if found then return to_jsonb(cancellation); end if;

  if char_length(v_reason) not between 1 and 500 then raise exception 'cancellation_reason_required'; end if;

  select * into original from public.ledger
  where idempotency_key = 'assign:' || a.id::text and kind = 'award'
    and family_id = a.family_id and member_id = a.assignee_id;
  v_before := greatest(coalesce(original.coins, 0), 0);
  if a.assignee_id is not null then
    select coins into v_balance from public.members where id = a.assignee_id for update;
    v_reversed := least(v_before, v_balance);
    if v_reversed > 0 then
      insert into public.ledger (
        family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by
      )
      values (
        a.family_id, a.assignee_id, -v_reversed, 0, 'adjust', 'assignment', a.id,
        'Отмена задачи: ' || a.title, 'cancel:' || a.id::text, v_actor
      );

      update public.members set coins = coins - v_reversed
      where id = a.assignee_id returning coins into v_balance;
    end if;
  end if;

  update public.assignments set status = 'cancelled', decided_at = now(), decided_by = v_actor
  where id = a.id;
  insert into public.assignment_cancellations (
    assignment_id, family_id, member_id, cancelled_by, title, reason,
    award_entry_id, coins_awarded, coins_reversed, balance_after
  )
  values (
    a.id, a.family_id, a.assignee_id, v_actor, a.title, v_reason,
    original.id, v_before, v_reversed, v_balance
  )
  returning * into cancellation;

  return to_jsonb(cancellation);
end;
$$;

-- Совместимость со старым интерфейсом в момент обновления Pages.
create or replace function public.waive_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.cancel_assignment(p_id, 'Отменено через прежнюю версию приложения');
  return jsonb_build_object('id', p_id, 'status', 'skipped');
end;
$$;

revoke all on function public.can_cancel_tasks() from public, anon;
revoke all on function public.cancel_assignment(uuid, text) from public, anon;
grant execute on function public.can_cancel_tasks() to authenticated;
grant execute on function public.cancel_assignment(uuid, text) to authenticated;

-- Серверные помощники вызывают только RPC-обёртки и планировщик.
revoke execute on function public.award_internal(uuid, uuid, boolean) from public, anon, authenticated;
revoke execute on function public.close_overdue() from public, anon, authenticated;
revoke execute on function public.push_feed(uuid, text, uuid, uuid, jsonb) from public, anon, authenticated;

-- Из интерфейса напрямую редактируется только дата рождения.
revoke insert, update on public.members from public, anon, authenticated;
grant update (birth_date) on public.members to authenticated;

create or replace function public.admin_tasks_on(p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_today date;
  v_tasks jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select (now() at time zone timezone)::date into v_today
  from public.families where id = v_family;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.due_at nulls last, t.title, t.id), '[]'::jsonb)
    into v_tasks
  from (
    select a.id, a.title, a.category, a.weight, a.status, a.due_at, a.approval,
           m.display_name as assignee_name, coalesce(m.emoji, '📥') as assignee_emoji,
           a.assignee_id is null as in_pool, a.coins_awarded
    from public.assignments a
    left join public.members m on m.id = a.assignee_id
    where a.family_id = v_family
      and (a.due_date = coalesce(p_date, v_today) or (a.due_date is null and coalesce(p_date, v_today) = v_today))
  ) t;
  return v_tasks;
end;
$$;

revoke all on function public.admin_tasks_on(date) from public, anon;
grant execute on function public.admin_tasks_on(date) to authenticated;

-- Display cancellations without returning them to the shared queue.
create or replace function public.my_today(p_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  f record;
  v_day date;
  v_result jsonb;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1;
  if not found then return '[]'::jsonb; end if;

  select * into f from public.families where id = m.family_id;
  v_day := coalesce(p_date, (now() at time zone f.timezone)::date);

  select coalesce(
           jsonb_agg(to_jsonb(x) - 'sort_due'
                     order by x.sort_due nulls last, x.weight desc),
           '[]'::jsonb)
    into v_result
  from (
    select a.id, a.title, a.category, a.kind, a.weight, a.approval, a.status,
           a.due_at, a.due_date, a.coins_awarded, a.xp_awarded, a.source,
           a.submitted_at, a.decided_at, c.reason as cancellation_reason,
           (a.assignee_id is null) as in_pool,
           (a.assignee_id = m.id) as mine,
           case when a.due_at is not null and now() > a.due_at and a.status = 'pending'
                then true else false end as overdue,
           coalesce(a.due_at, a.created_at) as sort_due
    from public.assignments a
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = m.family_id
      and (a.assignee_id = m.id or (a.assignee_id is null and a.status = 'pending'))
      and a.status <> 'skipped'
      and (a.due_date = v_day
           or a.due_date is null
           or (a.due_date < v_day and a.status = 'pending'))
  ) x;

  return v_result;
end;
$$;

-- Serialize reward spending with cancellation on the member row.
create or replace function public.redeem_reward(p_reward_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  m record;
  v_redemption uuid;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1 for update;
  if not found then raise exception 'not_member'; end if;

  select * into r from public.rewards where id = p_reward_id and active for update;
  if not found then raise exception 'reward_not_found'; end if;
  if r.family_id <> m.family_id then raise exception 'forbidden'; end if;
  if r.price_coins > m.coins then raise exception 'not_enough_coins'; end if;
  if r.stock is not null and r.stock <= 0 then raise exception 'out_of_stock'; end if;

  insert into public.redemptions (member_id, reward_id, coins_spent)
  values (m.id, r.id, r.price_coins)
  returning id into v_redemption;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (r.family_id, m.id, -r.price_coins, 0, 'reward', 'redemption', v_redemption,
          r.title, 'redeem:' || v_redemption::text, m.id);

  update public.members set coins = coins - r.price_coins where id = m.id;
  if r.stock is not null then
    update public.rewards set stock = stock - 1 where id = r.id;
  end if;

  perform public.push_feed(r.family_id, 'reward_redeemed', m.id, m.id,
    jsonb_build_object('reward', r.title, 'coins', r.price_coins, 'redemption', v_redemption));

  return jsonb_build_object('redemption_id', v_redemption, 'coins_spent', r.price_coins);
end;
$$;

-- An invitation is only for initial activation of its assigned account.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'invite', '')), ''));
  v_login text := lower(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'login', '')), ''));
  v_name text := coalesce(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), ''),
                          split_part(new.email, '@', 1));
  v_inv public.invites;
  v_member public.members;
begin
  if v_code is null then
    return new;  -- регистрация без инвайта: доступа к данным не будет
  end if;

  select * into v_inv from public.invites where code = v_code for update;
  if not found then raise exception 'invite_not_found'; end if;
  if v_inv.used_at is not null then raise exception 'invite_used'; end if;
  if v_inv.expires_at is not null and v_inv.expires_at < now() then
    raise exception 'invite_expired';
  end if;

  if v_inv.member_id is not null then
    update public.members
      set user_id = new.id,
          login = coalesce(public.members.login, v_login, split_part(new.email, '@', 1))
    where id = v_inv.member_id
      and family_id = v_inv.family_id and deleted_at is null and user_id is null
      and login = coalesce(v_login, split_part(lower(new.email), '@', 1))
      and lower(new.email) = login || '@family.local'
    returning * into v_member;
    if not found then raise exception 'invite_account_mismatch'; end if;
  else
    insert into public.members (family_id, user_id, login, role, display_name)
    values (v_inv.family_id, new.id,
            coalesce(v_login, split_part(new.email, '@', 1)),
            v_inv.role, v_name)
    returning * into v_member;
  end if;

  update public.invites set used_at = now(), used_by = new.id where code = v_inv.code;

  insert into public.streaks (member_id) values (v_member.id) on conflict do nothing;

  perform public.push_feed(v_member.family_id, 'member_joined', v_member.id, v_member.id,
    jsonb_build_object('name', v_member.display_name));

  return new;
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0008_expedition_review.sql
-- ═══════════════════════════════════════════════════════════════

-- FamilyQuest: returned tasks can be submitted again.
create or replace function public.complete_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_admin boolean := public.is_admin();
  v_late boolean;
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.status not in ('pending', 'rejected') then raise exception 'not_pending'; end if;

  -- задача из общей очереди: кто первый выполнил, тот её и забрал
  if a.assignee_id is null then
    update public.assignments set assignee_id = v_me where id = p_id;
    perform public.push_feed(a.family_id, 'task_claimed', v_me, v_me,
      jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category));
    a.assignee_id := v_me;
  end if;

  if a.assignee_id <> v_me and not v_admin then raise exception 'forbidden'; end if;

  v_late := a.due_at is not null and now() > a.due_at;

  if a.approval = 'auto' or v_admin then
    perform public.award_internal(p_id, v_me, v_late);
  else
    update public.assignments
      set status = 'submitted', submitted_at = now()
    where id = p_id;
    perform public.push_feed(a.family_id, 'task_submitted', v_me, a.assignee_id,
      jsonb_build_object('assignment', p_id, 'title', a.title, 'category', a.category));
  end if;

  return (
    select jsonb_build_object('id', x.id, 'status', x.status,
                              'coins', x.coins_awarded, 'xp', x.xp_awarded)
    from public.assignments x where x.id = p_id
  );
end;
$$;

create or replace function public.my_today(p_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  f record;
  v_day date;
  v_result jsonb;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1;
  if not found then return '[]'::jsonb; end if;

  select * into f from public.families where id = m.family_id;
  v_day := coalesce(p_date, (now() at time zone f.timezone)::date);

  select coalesce(
           jsonb_agg(to_jsonb(x) - 'sort_due'
                     order by x.sort_due nulls last, x.weight desc),
           '[]'::jsonb)
    into v_result
  from (
    select a.id, a.title, a.category, a.kind, a.weight, a.approval, a.status,
           a.due_at, a.due_date, a.coins_awarded, a.xp_awarded, a.source,
           a.submitted_at, a.decided_at, c.reason as cancellation_reason,
           case when a.status = 'rejected' then a.note end as review_reason,
           (a.assignee_id is null) as in_pool,
           (a.assignee_id = m.id) as mine,
           case when a.due_at is not null and now() > a.due_at and a.status = 'pending'
                then true else false end as overdue,
           coalesce(a.due_at, a.created_at) as sort_due
    from public.assignments a
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = m.family_id
      and (a.assignee_id = m.id or (a.assignee_id is null and a.status = 'pending'))
      and a.status <> 'skipped'
      and (a.due_date = v_day
           or a.due_date is null
           or (a.due_date < v_day and a.status in ('pending', 'rejected', 'submitted')))
  ) x;

  return v_result;
end;
$$;

create or replace function public.reject_assignment(p_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.status <> 'submitted' then raise exception 'not_submitted'; end if;
  if char_length(p_reason) > 500 then raise exception 'review_reason_too_long'; end if;

  update public.assignments
    set status = 'rejected', decided_at = now(), decided_by = public.current_member_id(),
        note = coalesce(p_reason, note)
  where id = p_id;

  perform public.push_feed(a.family_id, 'task_rejected', public.current_member_id(), a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'reason', coalesce(p_reason, '')));

  return jsonb_build_object('id', p_id, 'status', 'rejected');
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0009_expedition_rewards.sql
-- ═══════════════════════════════════════════════════════════════

-- FamilyQuest · каталог призов и подарки за достижения.
alter table public.rewards add column if not exists illustration text;

update public.rewards set illustration = case id
  when '44444444-4444-4444-4444-444444444401' then 'film'
  when '44444444-4444-4444-4444-444444444402' then 'gamepad'
  when '44444444-4444-4444-4444-444444444403' then 'plate'
  when '44444444-4444-4444-4444-444444444404' then 'book'
  when '44444444-4444-4444-4444-444444444405' then 'ticket'
  when '44444444-4444-4444-4444-444444444406' then 'board'
  else 'chest' end
where illustration is null;

alter table public.rewards alter column illustration set default 'chest';
alter table public.rewards alter column illustration set not null;
alter table public.rewards drop constraint if exists rewards_illustration_check;
alter table public.rewards add constraint rewards_illustration_check
  check (illustration in ('chest', 'film', 'gamepad', 'plate', 'book', 'ticket', 'board',
    'day_off','pc_evening','task_waiver','helping','meal','treat','school_day','barbecue',
    'restaurant','toy','spa','adult_drink','kazan','water_park'));

alter table public.redemptions add column if not exists reward_title text;
alter table public.redemptions add column if not exists reward_illustration text;
update public.redemptions d set reward_title = r.title, reward_illustration = r.illustration
from public.rewards r where r.id = d.reward_id and d.reward_title is null;

revoke insert, update, delete on public.rewards from public, anon, authenticated;

create or replace function public.save_reward(
  p_id uuid, p_title text, p_description text, p_tier text, p_price integer,
  p_stock integer, p_active boolean, p_illustration text, p_update_stock boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_id uuid;
  v_title text := btrim(coalesce(p_title, ''));
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if char_length(v_title) not between 1 and 100 or char_length(p_description) > 500
     or p_price is null or p_price not between 0 and 100000
     or p_stock < 0 or p_active is null
     or p_tier is null or p_tier not in ('micro', 'medium', 'global')
     or p_illustration is null or p_illustration not in ('chest', 'film', 'gamepad', 'plate', 'book', 'ticket', 'board')
  then raise exception 'bad_reward_details'; end if;

  if p_id is null then
    insert into public.rewards (family_id, title, description, tier, price_coins, stock, active, illustration)
    values (v_family, v_title, nullif(btrim(p_description), ''), p_tier, p_price, p_stock, p_active, p_illustration)
    returning id into v_id;
  else
    update public.rewards set title = v_title, description = nullif(btrim(p_description), ''),
      tier = p_tier, price_coins = p_price, stock = case when p_update_stock then p_stock else stock end,
      active = p_active, illustration = p_illustration
    where id = p_id and family_id = v_family returning id into v_id;
    if not found then raise exception 'reward_not_found'; end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.admin_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'catalog', coalesce((select jsonb_agg(to_jsonb(r) order by r.title, r.id)
      from public.rewards r where r.family_id = v_family), '[]'::jsonb),
    'pending', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at)
      from (
        select d.id, d.created_at, d.coins_spent, coalesce(d.reward_title, r.title) as title, m.display_name
        from public.redemptions d
        join public.rewards r on r.id = d.reward_id
        join public.members m on m.id = d.member_id and m.family_id = r.family_id
        where r.family_id = v_family and d.status in ('pending', 'approved')
      ) x), '[]'::jsonb)
  );
end;
$$;

create or replace function public.deliver_redemption(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_redemption public.redemptions;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select d.* into v_redemption from public.redemptions d
    join public.rewards r on r.id = d.reward_id
    where d.id = p_id and r.family_id = public.current_family_id()
    for update of d;
  if not found then raise exception 'reward_not_found'; end if;
  if v_redemption.status = 'delivered' then return; end if;
  if v_redemption.status not in ('pending', 'approved') then raise exception 'bad_gift_state'; end if;
  update public.redemptions set status = 'delivered', decided_by = public.current_member_id(),
    decided_at = now() where id = p_id;
end;
$$;

create table if not exists public.achievement_gifts (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id),
  proposer_id uuid not null references public.members(id),
  recipient_id uuid not null references public.members(id),
  title text not null check (char_length(title) between 1 and 100),
  description text check (char_length(description) <= 500),
  illustration text not null check (illustration in ('chest', 'film', 'gamepad', 'plate', 'book', 'ticket', 'board')),
  goal text not null check (goal in ('level', 'perfect_month', 'perfect_year')),
  level_idx integer references public.levels(idx),
  period_start date,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'claimed', 'delivered')),
  created_at timestamptz not null default now(),
  decided_by uuid references public.members(id),
  decided_at timestamptz,
  claimed_at timestamptz,
  delivered_at timestamptz,
  check (proposer_id <> recipient_id),
  check (
    (goal = 'level' and level_idx is not null and period_start is null)
    or (goal = 'perfect_month' and level_idx is null and period_start is not null and extract(day from period_start) = 1)
    or (goal = 'perfect_year' and level_idx is null and period_start is not null
      and extract(day from period_start) = 1 and extract(month from period_start) = 1)
  )
);

create index if not exists achievement_gifts_family_idx on public.achievement_gifts (family_id, created_at desc);
alter table public.achievement_gifts enable row level security;
revoke all on public.achievement_gifts from public, anon, authenticated;

create or replace function public.perfect_gift_month(p_family uuid, p_member uuid, p_start date)
returns boolean
language sql
stable
set search_path = public
as $$
  select count(*) > 0 and coalesce(bool_and(
    a.status = 'approved'
    and coalesce(a.submitted_at, a.decided_at) is not null
    and coalesce(a.submitted_at, a.decided_at) <= coalesce(
      a.due_at, (a.due_date + time '23:59:59.999999') at time zone f.timezone
    )
  ), false)
  from public.assignments a
  join public.families f on f.id = a.family_id
  where a.family_id = p_family and a.assignee_id = p_member and a.kind = 'duty'
    and a.source = 'template' and a.status <> 'cancelled'
    and a.due_date >= p_start and a.due_date < p_start + interval '1 month';
$$;

create or replace function public.achievement_gift_ready(g public.achievement_gifts)
returns boolean
language plpgsql
stable
set search_path = public
as $$
declare v_today date;
begin
  if g.goal = 'level' then
    return exists (
      select 1 from public.members m join public.levels l on l.idx = g.level_idx
      where m.id = g.recipient_id and m.family_id = g.family_id and m.deleted_at is null
        and m.xp_total >= l.xp_threshold
    );
  end if;

  select (now() at time zone f.timezone)::date into v_today from public.families f where id = g.family_id;
  if g.goal = 'perfect_month' then
    return v_today >= (g.period_start + interval '1 month')::date
      and public.perfect_gift_month(g.family_id, g.recipient_id, g.period_start);
  end if;
  return v_today >= (g.period_start + interval '1 year')::date and not exists (
    select 1 from generate_series(0, 11) as i(month_offset)
    where not public.perfect_gift_month(
      g.family_id, g.recipient_id, (g.period_start + make_interval(months => i.month_offset))::date
    )
  );
end;
$$;

create or replace function public.propose_achievement_gift(
  p_recipient uuid, p_title text, p_description text, p_illustration text,
  p_goal text, p_level integer, p_period date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_title text := btrim(coalesce(p_title, ''));
  v_id uuid;
begin
  if v_me is null then raise exception 'not_member'; end if;
  if p_recipient is null or p_recipient = v_me or not exists (
    select 1 from public.members where id = p_recipient and family_id = v_family and deleted_at is null
  ) then raise exception 'bad_gift_recipient'; end if;
  if char_length(v_title) not between 1 and 100 or char_length(p_description) > 500
     or p_illustration is null or p_illustration not in ('chest', 'film', 'gamepad', 'plate', 'book', 'ticket', 'board')
  then raise exception 'bad_reward_details'; end if;
  if p_goal is null or (p_period is not null and p_period not between date '2000-01-01' and date '9999-12-31') or not (
    (p_goal = 'level' and p_level is not null and p_period is null
      and exists (select 1 from public.levels where idx = p_level))
    or (p_goal = 'perfect_month' and p_level is null and p_period is not null
      and extract(day from p_period) = 1)
    or (p_goal = 'perfect_year' and p_level is null and p_period is not null
      and extract(day from p_period) = 1 and extract(month from p_period) = 1)
  ) then raise exception 'bad_gift_goal'; end if;

  insert into public.achievement_gifts (family_id, proposer_id, recipient_id, title, description,
    illustration, goal, level_idx, period_start)
  values (v_family, v_me, p_recipient, v_title, nullif(btrim(p_description), ''), p_illustration,
    p_goal, p_level, p_period)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.achievement_gift_board()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_admin boolean := public.is_admin();
begin
  return jsonb_build_object(
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'display_name', m.display_name)
      order by m.display_name) from public.members m
      where m.family_id = v_family and m.deleted_at is null and m.id <> v_me), '[]'::jsonb),
    'gifts', coalesce((select jsonb_agg(to_jsonb(g) || jsonb_build_object(
      'proposer_name', author.display_name, 'recipient_name', recipient.display_name,
      'ready', case when g.status = 'approved' then public.achievement_gift_ready(g) else false end
    ) order by g.created_at desc, g.id)
    from public.achievement_gifts g
    join public.members author on author.id = g.proposer_id
    join public.members recipient on recipient.id = g.recipient_id
    where g.family_id = v_family and (
      v_admin or g.proposer_id = v_me
      or (g.recipient_id = v_me and g.status in ('approved', 'claimed', 'delivered'))
    )), '[]'::jsonb)
  );
end;
$$;

create or replace function public.act_on_achievement_gift(p_id uuid, p_action text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.achievement_gifts;
  v_me uuid := public.current_member_id();
begin
  if v_me is null then raise exception 'not_member'; end if;
  select * into g from public.achievement_gifts
  where id = p_id and family_id = public.current_family_id() for update;
  if not found then raise exception 'reward_not_found'; end if;

  if p_action = 'claim' then
    if v_me <> g.recipient_id then raise exception 'forbidden'; end if;
    if g.status in ('claimed', 'delivered') then return g.status; end if;
    if g.status <> 'approved' or not public.achievement_gift_ready(g) then raise exception 'gift_not_ready'; end if;
    update public.achievement_gifts set status = 'claimed', claimed_at = now() where id = p_id;
    return 'claimed';
  end if;

  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_action in ('approved', 'rejected') then
    if g.status = p_action then return g.status; end if;
    if g.status <> 'pending' then raise exception 'bad_gift_state'; end if;
    update public.achievement_gifts set status = p_action, decided_by = v_me,
      decided_at = now() where id = p_id;
    return p_action;
  end if;
  if p_action = 'deliver' then
    if g.status = 'delivered' then return g.status; end if;
    if g.status <> 'claimed' then raise exception 'bad_gift_state'; end if;
    update public.achievement_gifts set status = 'delivered', delivered_at = now() where id = p_id;
    return 'delivered';
  end if;
  raise exception 'bad_gift_state';
end;
$$;

revoke execute on function public.perfect_gift_month(uuid, uuid, date),
  public.achievement_gift_ready(public.achievement_gifts) from public, anon, authenticated;
revoke execute on function public.save_reward(uuid, text, text, text, integer, integer, boolean, text, boolean),
  public.admin_rewards(), public.deliver_redemption(uuid),
  public.propose_achievement_gift(uuid, text, text, text, text, integer, date),
  public.achievement_gift_board(), public.act_on_achievement_gift(uuid, text) from public, anon;
grant execute on function public.save_reward(uuid, text, text, text, integer, integer, boolean, text, boolean),
  public.admin_rewards(), public.deliver_redemption(uuid),
  public.propose_achievement_gift(uuid, text, text, text, text, integer, date),
  public.achievement_gift_board(), public.act_on_achievement_gift(uuid, text) to authenticated;


create or replace function public.my_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_me uuid := public.current_member_id();
  v_result jsonb;
begin
  if v_family is null then return '{"rewards": [], "redemptions": []}'::jsonb; end if;

  select jsonb_build_object(
    'rewards', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.price_coins)
      from (
        select rw.id, rw.title, rw.description, rw.tier, rw.price_coins, rw.stock, rw.illustration
        from public.rewards rw
        where rw.family_id = v_family and rw.active
          and (rw.stock is null or rw.stock > 0)
      ) r), '[]'::jsonb),
    'redemptions', coalesce((
      select jsonb_agg(to_jsonb(rd) order by rd.created_at desc)
      from (
        select rp.id, rp.status, rp.coins_spent, rp.created_at,
               coalesce(rp.reward_title, rw.title) as title,
               coalesce(rp.reward_illustration, rw.illustration) as illustration
        from public.redemptions rp
        join public.rewards rw on rw.id = rp.reward_id
        where rp.member_id = v_me
      ) rd), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;


create or replace function public.redeem_reward(p_reward_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  m record;
  v_redemption uuid;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1 for update;
  if not found then raise exception 'not_member'; end if;

  select * into r from public.rewards where id = p_reward_id and active for update;
  if not found then raise exception 'reward_not_found'; end if;
  if r.family_id <> m.family_id then raise exception 'forbidden'; end if;
  if r.price_coins > m.coins then raise exception 'not_enough_coins'; end if;
  if r.stock is not null and r.stock <= 0 then raise exception 'out_of_stock'; end if;

  insert into public.redemptions (member_id, reward_id, coins_spent, reward_title, reward_illustration)
  values (m.id, r.id, r.price_coins, r.title, r.illustration)
  returning id into v_redemption;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (r.family_id, m.id, -r.price_coins, 0, 'reward', 'redemption', v_redemption,
          r.title, 'redeem:' || v_redemption::text, m.id);

  update public.members set coins = coins - r.price_coins where id = m.id;
  if r.stock is not null then
    update public.rewards set stock = stock - 1 where id = r.id;
  end if;

  perform public.push_feed(r.family_id, 'reward_redeemed', m.id, m.id,
    jsonb_build_object('reward', r.title, 'coins', r.price_coins, 'redemption', v_redemption));

  return jsonb_build_object('redemption_id', v_redemption, 'coins_spent', r.price_coins);
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0010_period_economy.sql
-- ═══════════════════════════════════════════════════════════════

-- FamilyQuest · расписание и один кошелёк периодической экономики.
create table if not exists public.family_economy (
  family_id uuid primary key references public.families(id) on delete cascade,
  starts_on date not null
);
alter table public.family_economy enable row level security;
revoke all on public.family_economy from public, anon, authenticated;

insert into public.family_economy (family_id, starts_on)
select id, greatest(date '2026-11-29', (now() at time zone timezone)::date)
from public.families where id = '11111111-1111-1111-1111-111111111111'
on conflict do nothing;

alter table public.task_templates add column if not exists economy_daily boolean not null default false;
alter table public.assignments add column if not exists economy_daily boolean not null default false;
create index if not exists assignments_economy_day
  on public.assignments (family_id, due_date) where economy_daily;

insert into public.task_templates (
  id, family_id, title, category, kind, base_weight, recurrence, due_time, approval, economy_daily
)
select ('91000000-0000-4000-8000-' || lpad(d.slot::text, 12, '0'))::uuid,
  f.family_id, d.title, d.category, 'quest', d.coins, 'daily', d.until::time, d.approval, true
from public.family_economy f
cross join (values
  (1, 'Помыть посуду после завтрака', 'кухня', 4, '10:30', 'auto'),
  (2, 'Помыть посуду после обеда', 'кухня', 4, '16:00', 'auto'),
  (3, 'Помыть посуду после ужина', 'кухня', 4, '21:30', 'auto'),
  (4, 'Приготовить завтрак', 'кухня', 8, '09:30', 'review'),
  (5, 'Приготовить обед', 'кухня', 8, '14:30', 'review'),
  (6, 'Приготовить ужин', 'кухня', 8, '20:00', 'review'),
  (7, 'Прибрать первый этаж', 'уборка', 8, '20:00', 'review'),
  (8, 'Прибрать второй этаж', 'уборка', 8, '20:00', 'review'),
  (9, 'Постирать', 'дом', 6, '19:00', 'review'),
  (10, 'Вынести мусор', 'мусор', 4, '21:00', 'auto')
) d(slot, title, category, coins, until, approval)
on conflict (id) do nothing;

-- Закрываем лишь ещё не взятые экземпляры старого общего набора, созданные до переключения.
update public.assignments a set status = 'skipped', decided_at = now()
from public.family_economy e
where a.family_id = e.family_id and a.due_date >= e.starts_on
  and a.status = 'pending' and a.assignee_id is null
  and a.template_id between '33333333-3333-3333-3333-333333333301'::uuid
                        and '33333333-3333-3333-3333-333333333320'::uuid;

-- Одно подтверждение помощи на задачу. Финансовые события отдельно отражаются в ledger.
create table if not exists public.economy_help (
  assignment_id uuid primary key references public.assignments(id),
  family_id uuid not null references public.families(id),
  requester_id uuid not null references public.members(id),
  helper_id uuid references public.members(id),
  reason text not null,
  status text not null default 'open' check (status in ('open','accepted','closed','refunded')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  refunded_at timestamptz,
  refunded_by uuid references public.members(id),
  charged integer not null default 0 check (charged >= 0),
  balance_before integer,
  balance_after integer,
  voucher_id uuid references public.redemptions(id)
);
create index if not exists economy_help_family_idx on public.economy_help (family_id, created_at desc);
alter table public.economy_help enable row level security;
revoke all on public.economy_help from public, anon, authenticated;

create or replace function public.economy_task_due(p_day date, p_due timestamptz, p_zone text)
returns timestamptz
language sql stable set search_path = public
as $$
  select coalesce(p_due, (p_day + time '23:59:59.999999') at time zone p_zone);
$$;

-- Денежный бонус за прошедший день. Отправленное вовремя дело сначала ждёт проверки.
create or replace function public.settle_member_economy_bonus(p_member uuid)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  m record;
  v_day record;
  v_bonus integer;
  v_inserted integer;
  v_total integer := 0;
begin
  select member.family_id, e.starts_on, f.timezone into m
  from public.members member
  join public.family_economy e on e.family_id = member.family_id
  join public.families f on f.id = member.family_id
  where member.id = p_member and member.deleted_at is null
  for update of member;
  if not found then return 0; end if;

  for v_day in
    select a.due_date,
      count(*) as planned,
      count(*) filter (where a.status = 'approved' and
        coalesce(a.submitted_at, a.decided_at) <= public.economy_task_due(a.due_date, a.due_at, m.timezone)) as done
    from public.assignments a
    left join public.economy_help h on h.assignment_id = a.id and h.status = 'accepted'
    where a.family_id = m.family_id and a.economy_daily and a.due_date >= m.starts_on
      and a.due_date < (now() at time zone m.timezone)::date and a.status <> 'cancelled'
      and not exists (select 1 from public.ledger l
        where l.idempotency_key = 'day-bonus:' || p_member::text || ':' || a.due_date::text)
    group by a.due_date
    having bool_or(a.status = 'approved'
      and coalesce(a.submitted_at, a.decided_at) <= public.economy_task_due(a.due_date, a.due_at, m.timezone)
      and (a.assignee_id = p_member or h.helper_id = p_member))
      and count(*) filter (where a.status = 'submitted'
        and a.submitted_at <= public.economy_task_due(a.due_date, a.due_at, m.timezone)) = 0
    order by a.due_date
  loop
    v_bonus := case when v_day.done = v_day.planned then 6
                    when v_day.done * 100 >= v_day.planned * 80 then 4
                    when v_day.done * 100 >= v_day.planned * 50 then 2 else 0 end;
    if v_bonus = 0 then continue; end if;
    insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, note, idempotency_key)
    values (m.family_id, p_member, v_bonus, 0, 'bonus', 'day',
      'Бонус за ежедневные дела · ' || v_day.due_date::text,
      'day-bonus:' || p_member::text || ':' || v_day.due_date::text)
    on conflict (idempotency_key) do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted = 1 then v_total := v_total + v_bonus; end if;
  end loop;

  if v_total > 0 then update public.members set coins = coins + v_total where id = p_member; end if;
  return v_total;
end;
$$;

create or replace function public.settle_my_economy_bonus()
returns integer language sql security definer set search_path = public
as $$ select public.settle_member_economy_bonus(public.current_member_id()); $$;

create or replace function public.settle_all_economy_bonuses()
returns integer language plpgsql security definer set search_path = public
as $$
declare v_member uuid; v_count integer := 0;
begin
  for v_member in select m.id from public.members m
    join public.family_economy e on e.family_id = m.family_id
    where m.deleted_at is null order by m.id
  loop
    v_count := v_count + public.settle_member_economy_bonus(v_member);
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.settle_member_economy_bonus(uuid), public.settle_all_economy_bonuses()
  from public, anon, authenticated;
revoke execute on function public.settle_my_economy_bonus() from public, anon;
grant execute on function public.settle_my_economy_bonus() to authenticated;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('fq-economy-bonuses', '15,45 * * * *', 'select public.settle_all_economy_bonuses()');
  end if;
end;
$$;

create or replace function public.admin_daily_economy()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object('starts_on',
    (select starts_on from public.family_economy where family_id = v_family),
    'rules', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.due_time, x.title, x.id)
      from (
        select id, title, due_time, base_weight, approval, assignee_id, active
        from public.task_templates where family_id = v_family and economy_daily
      ) x
    ), '[]'::jsonb));
end;
$$;

create or replace function public.save_economy_daily_rule(
  p_id uuid, p_title text, p_due time, p_weight integer, p_approval text,
  p_assignee uuid, p_active boolean
)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if coalesce(char_length(btrim(p_title)), 0) not between 1 and 100
    or p_due is null or p_weight is null or p_weight not between 1 and 50
    or p_approval is null or p_approval not in ('auto','review') or p_active is null
    or (p_assignee is not null and not exists (
      select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
    )) then raise exception 'bad_daily_rule'; end if;
  update public.task_templates set title = btrim(p_title), due_time = p_due, base_weight = p_weight,
    approval = p_approval, assignee_id = p_assignee, active = p_active
  where id = p_id and family_id = v_family and economy_daily;
  if not found then raise exception 'assignment_not_found'; end if;
end;
$$;

revoke execute on function public.admin_daily_economy(),
  public.save_economy_daily_rule(uuid,text,time,integer,text,uuid,boolean) from public, anon;
grant execute on function public.admin_daily_economy(),
  public.save_economy_daily_rule(uuid,text,time,integer,text,uuid,boolean) to authenticated;


create or replace function public.materialize_daily(
  p_family uuid default null,
  p_date date default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int := 0;
  v_family uuid := p_family;
begin
  if auth.uid() is not null then
    if not public.is_admin() or (p_family is not null and p_family <> public.current_family_id())
    then raise exception 'forbidden'; end if;
    v_family := public.current_family_id();
  end if;
  insert into public.assignments (family_id, template_id, title, category, assignee_id,
                                  created_by, kind, weight, approval, due_date, due_at, source, economy_daily)
  select t.family_id, t.id, t.title, t.category, t.assignee_id,
         t.created_by, t.kind, t.base_weight, t.approval, d.day,
         -- Если день сегодняшний, а время дедлайна уже прошло (например, задачи
         -- создаются в 21:00, а «завтрак» был в 08:30) — создаём задачу БЕЗ дедлайна,
         -- иначе она родится сразу просроченной.
         case
           when t.economy_daily then ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone)
           when d.day = (now() at time zone f.timezone)::date
                and ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone) < now()
             then null
           else ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone)
         end,
         'template', t.economy_daily
  from public.task_templates t
  join public.families f on f.id = t.family_id
  left join public.family_economy e on e.family_id = t.family_id
  cross join lateral (
    select coalesce(p_date, (now() at time zone f.timezone)::date) as day
  ) d
  where t.active
    and (v_family is null or t.family_id = v_family)
    and (not t.economy_daily or d.day >= e.starts_on)
    and (e.starts_on is null or d.day < e.starts_on or t.id not between
      '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid)
    and (
      t.recurrence = 'daily'
      or (t.recurrence = 'weekly'
          and extract(isodow from d.day)::int = any (coalesce(t.weekdays,
                array[extract(isodow from d.day)::int])))
      or (t.recurrence = 'monthly' and extract(day from d.day)::int = 1)
    )
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.award_internal(
  p_assignment uuid,
  p_by uuid,
  p_late boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  m record;
  f record;
  s record;
  v_coins int := 0;
  v_xp int := 0;
  v_mult numeric := 1.0;
  v_age numeric := 1.0;
  v_streak int := 0;
  v_today date;
  v_inserted int := 0;
  v_start date;
  v_extra_used int := 0;
  v_helper_extra_used int := 0;
  v_helper uuid;
  v_helper_coins int := 0;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status = 'approved' then return; end if;

  select helper_id into v_helper from public.economy_help
    where assignment_id = a.id and status = 'accepted';
  perform id from public.members where id = a.assignee_id or id = v_helper order by id for update;
  select * into m from public.members where id = a.assignee_id;
  if not found then raise exception 'member_not_found'; end if;
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  select starts_on into v_start from public.family_economy where family_id = a.family_id;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;

  -- Долг (duty) и опоздание оплачиваются нулём баллов — по правилам игры.
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    v_mult := coalesce((f.settings ->> 'event_multiplier')::numeric, 1.0);
    if v_mult <= 0 then v_mult := 1.0; end if;

    select * into s from public.streaks where member_id = a.assignee_id;
    if found and s.last_day = v_today then
      v_streak := greatest(s.current, 1);
    elsif found and s.last_day = v_today - 1 then
      v_streak := s.current + 1;
    else
      v_streak := 1;
    end if;

    v_age := public.age_coeff(m.birth_date);
    if a.economy_daily then
      v_coins := a.weight;
    elsif v_today >= v_start then
      select coalesce(sum(l.coins), 0)::int into v_extra_used
      from public.ledger l join public.assignments x on x.id = l.ref_id
      where l.member_id = a.assignee_id and l.kind = 'award' and l.ref_type in ('assignment','task_help')
        and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start, v_today - 6);
      v_coins := greatest(0, least(greatest(2, a.weight), 8, 12 - v_extra_used));
    else
      v_coins := round(a.weight * v_mult);
    end if;
    if v_helper is not null then
      v_helper_coins := floor(v_coins * 0.4)::int;
      if not a.economy_daily and v_today >= v_start then
        select coalesce(sum(l.coins),0)::int into v_helper_extra_used
        from public.ledger l join public.assignments x on x.id = l.ref_id
        where l.member_id = v_helper and l.kind = 'award' and l.ref_type in ('assignment','task_help')
          and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start,v_today-6);
        v_helper_coins := greatest(0,least(v_helper_coins,12-v_helper_extra_used));
      end if;
      v_coins := v_coins - v_helper_coins;
    end if;
    v_xp := round(v_coins * v_age * public.combo_mult(v_streak));

    insert into public.streaks (member_id, current, best, last_day, updated_at)
    values (a.assignee_id, v_streak, v_streak, v_today, now())
    on conflict (member_id) do update
      set current = v_streak,
          best = greatest(public.streaks.best, v_streak),
          last_day = v_today,
          updated_at = now();
  end if;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (a.family_id, a.assignee_id, v_coins, v_xp, 'award', 'assignment', a.id,
          a.title, 'assign:' || a.id::text, p_by)
  on conflict (idempotency_key) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 and (v_coins <> 0 or v_xp <> 0) then
    update public.members
      set coins = coins + v_coins, xp_total = xp_total + v_xp
    where id = a.assignee_id;
  end if;

  if v_inserted > 0 and v_helper_coins > 0 then
    insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
    values (a.family_id, v_helper, v_helper_coins, 0, 'award', 'task_help', a.id,
      'Помощь: ' || a.title, 'help-award:' || a.id::text, p_by);
    update public.members set coins = coins + v_helper_coins where id = v_helper;
  end if;

  update public.assignments
    set status = 'approved',
        decided_at = now(),
        decided_by = p_by,
        coins_awarded = v_coins,
        xp_awarded = v_xp
  where id = a.id;

  perform public.push_feed(
    a.family_id,
    case when p_late then 'task_late' else 'task_done' end,
    a.assignee_id, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category,
                       'coins', v_coins, 'xp', v_xp, 'late', p_late));

  perform public.check_achievements(a.assignee_id);
end;
$$;

create or replace function public.complete_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_admin boolean := public.is_admin();
  v_late boolean;
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.status not in ('pending', 'rejected') then raise exception 'not_pending'; end if;
  if a.economy_daily and a.due_date > (select (now() at time zone timezone)::date
    from public.families where id = a.family_id) then raise exception 'task_future'; end if;

  -- задача из общей очереди: кто первый выполнил, тот её и забрал
  if a.assignee_id is null then
    update public.assignments set assignee_id = v_me where id = p_id;
    perform public.push_feed(a.family_id, 'task_claimed', v_me, v_me,
      jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category));
    a.assignee_id := v_me;
  end if;

  if a.assignee_id <> v_me and not v_admin then raise exception 'forbidden'; end if;

  v_late := a.due_at is not null and now() > a.due_at;

  if a.approval = 'auto' or v_admin then
    perform public.award_internal(p_id, v_me, v_late);
  else
    update public.assignments
      set status = 'submitted', submitted_at = now()
    where id = p_id;
    perform public.push_feed(a.family_id, 'task_submitted', v_me, a.assignee_id,
      jsonb_build_object('assignment', p_id, 'title', a.title, 'category', a.category));
  end if;

  return (
    select jsonb_build_object('id', x.id, 'status', x.status,
                              'coins', x.coins_awarded, 'xp', x.xp_awarded)
    from public.assignments x where x.id = p_id
  );
end;
$$;

create or replace function public.release_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_admin boolean := public.is_admin();
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if exists (select 1 from public.economy_help where assignment_id = p_id and status in ('open','accepted'))
  then raise exception 'help_already_open'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.assignee_id is null then
    return jsonb_build_object('id', p_id, 'status', a.status, 'pool', true);
  end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if a.assignee_id <> v_me and not v_admin then raise exception 'forbidden'; end if;

  update public.assignments set assignee_id = null where id = p_id;

  perform public.push_feed(a.family_id, 'task_released', v_me, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title));

  return jsonb_build_object('id', p_id, 'status', a.status, 'pool', true);
end;
$$;

select public.materialize_daily();


-- ═══════════════════════════════════════════════════════════════
-- 0011_period_prizes.sql
-- ═══════════════════════════════════════════════════════════════

-- FamilyQuest · призы по календарным периодам.
alter table public.rewards add column if not exists period_type text
  check (period_type in ('week','month','quarter','year'));
alter table public.rewards add column if not exists special text
  check (special in ('waiver','help','adult','school'));
alter table public.rewards add column if not exists audience_member uuid references public.members(id);

alter table public.rewards drop constraint if exists rewards_illustration_check;
alter table public.rewards add constraint rewards_illustration_check
  check (illustration in ('chest','film','gamepad','plate','book','ticket','board',
    'day_off','pc_evening','task_waiver','helping','meal','treat','school_day','barbecue',
    'restaurant','toy','spa','adult_drink','kazan','water_park'));

alter table public.redemptions add column if not exists period_type text
  check (period_type in ('week','month','quarter','year'));
alter table public.redemptions add column if not exists period_start date;
alter table public.redemptions add column if not exists reward_special text;
alter table public.redemptions add column if not exists used_at timestamptz;
create unique index if not exists redemptions_one_per_period
  on public.redemptions (member_id, period_type, period_start) where period_start is not null;

insert into public.rewards (id, family_id, title, tier, price_coins, illustration, period_type, special, audience_member)
select ('92000000-0000-4000-8000-' || lpad(d.slot::text,12,'0'))::uuid, e.family_id, d.title,
  case when d.period = 'week' then 'micro' when d.period = 'month' then 'medium' else 'global' end,
  d.price, d.illustration, d.period, d.special,
  case when d.special = 'school' then '22222222-2222-2222-2222-222222222203'::uuid end
from public.family_economy e
cross join (values
  (1,'Выбор настольной игры',65,'board','week',null),
  (2,'Фильм или мультфильм на выходные',65,'film','week',null),
  (3,'Целый день делаю что хочу',65,'day_off','week',null),
  (4,'Поиграть за ПК целый вечер',180,'pc_evening','month',null),
  (5,'Освобождение от задачи',0,'task_waiver','month','waiver'),
  (6,'Сделай заказ за меня или помоги с задачей',180,'helping','month','help'),
  (7,'Блюдо по желанию',180,'meal','month',null),
  (8,'Вкусняшка на выходные',180,'treat','month',null),
  (9,'Свободный день от школы без отработки',180,'school_day','month','school'),
  (10,'Шашлык Day',180,'barbecue','month',null),
  (11,'Ресторан или кафе',430,'restaurant','quarter',null),
  (12,'Игрушка или подарок',430,'toy','quarter',null),
  (13,'Спа-салон на день',430,'spa','quarter',null),
  (14,'Выбор напитка для взрослых',430,'adult_drink','quarter','adult'),
  (15,'Поездка в Казань',430,'kazan','quarter',null),
  (16,'Аквапарк и парк развлечений на целый день',950,'water_park','year',null)
) d(slot,title,price,illustration,period,special)
on conflict (id) do nothing;

create or replace function public.reward_period_progress(p_member uuid, p_period text)
returns jsonb
language plpgsql stable set search_path = public
as $$
declare
  m record;
  v_today date;
  v_from date;
  v_to date;
  v_ratio int;
  v_min int;
  v_slot boolean;
  v_stats record;
  v_consumed boolean;
begin
  select member.family_id, f.timezone, e.starts_on into m
  from public.members member join public.families f on f.id = member.family_id
  left join public.family_economy e on e.family_id = member.family_id
  where member.id = p_member and member.deleted_at is null;
  if not found or m.starts_on is null then return null; end if;

  v_today := (now() at time zone m.timezone)::date;
  case p_period
    when 'week' then
      v_to := date_trunc('week', v_today::timestamp)::date;
      v_from := v_to - 7; v_ratio := 80; v_min := 4;
    when 'month' then
      v_to := date_trunc('month', v_today::timestamp)::date;
      v_from := (v_to - interval '1 month')::date; v_ratio := 85; v_min := 12;
    when 'quarter' then
      v_to := date_trunc('quarter', v_today::timestamp)::date;
      v_from := (v_to - interval '3 months')::date; v_ratio := 90; v_min := 36;
    when 'year' then
      v_to := date_trunc('year', v_today::timestamp)::date;
      v_from := (v_to - interval '1 year')::date; v_ratio := 95; v_min := 120;
    else return null;
  end case;

  v_slot := v_from >= m.starts_on;
  select coalesce(sum(s.planned),0)::int as planned, coalesce(sum(s.done),0)::int as done,
    count(*) filter (where s.took_part)::int as personal_days,
    count(*) filter (where s.done * 2 >= s.planned)::int as half_days,
    coalesce(sum(s.waiting),0)::int as waiting
  into v_stats
  from (
    select a.due_date, count(*) as planned,
      count(*) filter (where result.done) as done,
      bool_or(result.done and (a.assignee_id = p_member or h.helper_id = p_member)) as took_part,
      count(*) filter (where a.status = 'submitted' and a.submitted_at <= result.deadline) as waiting
    from public.assignments a
    left join public.economy_help h on h.assignment_id = a.id and h.status = 'accepted'
    cross join lateral (
      select public.economy_task_due(a.due_date,a.due_at,m.timezone) as deadline,
        a.status = 'approved' and coalesce(a.submitted_at,a.decided_at) <=
          public.economy_task_due(a.due_date,a.due_at,m.timezone) as done
    ) result
    where v_slot and a.family_id = m.family_id and a.economy_daily and a.status <> 'cancelled'
      and a.due_date >= v_from and a.due_date < v_to
    group by a.due_date
  ) s;

  select exists (select 1 from public.redemptions
    where member_id = p_member and period_type = p_period and period_start = v_from)
  into v_consumed;

  return jsonb_build_object(
    'period',p_period,'start',v_from,'end',v_to-1,'planned',v_stats.planned,'done',v_stats.done,
    'personal_days',v_stats.personal_days,'required_days',v_min,'ratio',v_ratio,'half_days',v_stats.half_days,
    'waiting',v_stats.waiting,'previous_period',v_slot,'used',v_consumed,
    'eligible',v_slot and not v_consumed and v_stats.planned > 0
      and v_stats.done * 100 >= v_stats.planned * v_ratio and v_stats.personal_days >= v_min
      and (p_period <> 'week' or v_stats.half_days >= 5) and v_stats.waiting = 0
  );
end;
$$;

create or replace function public.period_reward_visible(r public.rewards, m public.members, p_today date)
returns boolean
language sql stable set search_path = public
as $$
  select (r.audience_member is null or r.audience_member = m.id)
    and (r.id <> '92000000-0000-4000-8000-000000000009'::uuid
      or m.id = '22222222-2222-2222-2222-222222222203'::uuid)
    and ((r.special is distinct from 'adult' and r.id <> '92000000-0000-4000-8000-000000000014'::uuid) or
      coalesce(m.birth_date <= (p_today - interval '18 years')::date, false));
$$;

create or replace function public.save_period_reward(
  p_id uuid, p_title text, p_description text, p_tier text, p_price integer,
  p_stock integer, p_active boolean, p_illustration text, p_update_stock boolean,
  p_period text, p_special text, p_audience uuid
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid; v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if (p_period is not null and p_period not in ('week','month','quarter','year'))
    or (p_special is not null and p_special not in ('waiver','help','adult','school'))
    or (p_special in ('waiver','help') and p_period is distinct from 'month')
    or (p_special = 'waiver' and p_price is distinct from 0)
    or (p_special = 'school' and p_audience is distinct from '22222222-2222-2222-2222-222222222203'::uuid)
    or (p_audience is not null and not exists (
      select 1 from public.members where id = p_audience and family_id = v_family and deleted_at is null
    )) or p_illustration is null or p_illustration not in ('chest','film','gamepad','plate','book','ticket','board',
      'day_off','pc_evening','task_waiver','helping','meal','treat','school_day','barbecue',
      'restaurant','toy','spa','adult_drink','kazan','water_park')
  then raise exception 'bad_reward_details'; end if;

  v_id := public.save_reward(p_id,p_title,p_description,p_tier,p_price,p_stock,p_active,'chest',p_update_stock);
  update public.rewards set period_type = p_period, special = p_special, audience_member = p_audience,
    illustration = p_illustration where id = v_id;
  return v_id;
end;
$$;

revoke execute on function public.save_period_reward(uuid,text,text,text,integer,integer,boolean,text,boolean,text,text,uuid)
  from public, anon;
grant execute on function public.save_period_reward(uuid,text,text,text,integer,integer,boolean,text,boolean,text,text,uuid)
  to authenticated;

revoke execute on function public.reward_period_progress(uuid,text), public.period_reward_visible(public.rewards,public.members,date)
  from public, anon, authenticated;

create table if not exists public.period_reward_proposals (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id),
  member_id uuid not null references public.members(id),
  title text not null,
  description text,
  period_type text not null check (period_type in ('week','month','quarter','year')),
  illustration text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reward_id uuid references public.rewards(id),
  created_at timestamptz not null default now(),
  decided_by uuid references public.members(id),
  decided_at timestamptz
);
alter table public.period_reward_proposals enable row level security;
revoke all on public.period_reward_proposals from public, anon, authenticated;

create or replace function public.period_reward_proposal_board()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  from (
    select p.id, p.title, p.description, p.period_type, p.illustration, p.status,
           p.created_at, m.display_name as author
    from public.period_reward_proposals p join public.members m on m.id = p.member_id
    where p.family_id = public.current_family_id()
      and (p.member_id = public.current_member_id() or public.is_admin())
  ) x;
$$;

create or replace function public.propose_period_reward(p_title text,p_description text,p_period text,p_illustration text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid; v_me uuid := public.current_member_id();
begin
  if v_me is null then raise exception 'not_member'; end if;
  if coalesce(char_length(btrim(p_title)),0) not between 1 and 100 or char_length(p_description) > 500
    or p_period is null or p_period not in ('week','month','quarter','year')
    or p_illustration is null or p_illustration not in ('chest','film','gamepad','plate','book','ticket','board',
      'day_off','pc_evening','task_waiver','helping','meal','treat','school_day','barbecue',
      'restaurant','toy','spa','adult_drink','kazan','water_park')
  then raise exception 'bad_reward_details'; end if;
  insert into public.period_reward_proposals (family_id,member_id,title,description,period_type,illustration)
  values (public.current_family_id(),v_me,btrim(p_title),nullif(btrim(p_description),''),p_period,p_illustration)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.decide_period_reward(p_id uuid,p_approve boolean)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare p public.period_reward_proposals; v_reward uuid;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select * into p from public.period_reward_proposals
  where id = p_id and family_id = public.current_family_id() for update;
  if not found or p_approve is null then raise exception 'reward_not_found'; end if;
  if p.status <> 'pending' then return p.reward_id; end if;
  if p_approve then
    v_reward := public.save_period_reward(null,p.title,p.description,
      case p.period_type when 'week' then 'micro' when 'month' then 'medium' else 'global' end,
      case p.period_type when 'week' then 65 when 'month' then 180 when 'quarter' then 430 else 950 end,
      null,true,p.illustration,false,p.period_type,null,null);
  end if;
  update public.period_reward_proposals set status = case when p_approve then 'approved' else 'rejected' end,
    reward_id = v_reward, decided_by = public.current_member_id(), decided_at = now() where id = p_id;
  return v_reward;
end;
$$;

revoke execute on function public.period_reward_proposal_board(), public.propose_period_reward(text,text,text,text),
  public.decide_period_reward(uuid,boolean) from public, anon;
grant execute on function public.period_reward_proposal_board(), public.propose_period_reward(text,text,text,text),
  public.decide_period_reward(uuid,boolean) to authenticated;


create or replace function public.redeem_reward(p_reward_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.rewards;
  m public.members;
  v_today date;
  v_start date;
  v_progress jsonb;
  v_redemption uuid;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1 for update;
  if not found then raise exception 'not_member'; end if;

  select * into r from public.rewards where id = p_reward_id and active for update;
  if not found then raise exception 'reward_not_found'; end if;
  if r.family_id <> m.family_id then raise exception 'forbidden'; end if;
  select (now() at time zone f.timezone)::date, e.starts_on into v_today, v_start
    from public.families f left join public.family_economy e on e.family_id = f.id where f.id = m.family_id;
  if not public.period_reward_visible(r,m,v_today) then raise exception 'forbidden'; end if;
  if r.period_type is null and v_today >= v_start then raise exception 'reward_period_required'; end if;
  if r.period_type is not null then
    v_progress := public.reward_period_progress(m.id,r.period_type);
    if coalesce((v_progress ->> 'used')::boolean,false) then raise exception 'reward_period_used'; end if;
    if not coalesce((v_progress ->> 'eligible')::boolean,false) then raise exception 'reward_period_locked'; end if;
  end if;
  if public.settle_member_economy_bonus(m.id) > 0 then
    select coins into m.coins from public.members where id = m.id;
  end if;
  if r.price_coins > m.coins then raise exception 'not_enough_coins'; end if;
  if r.stock is not null and r.stock <= 0 then raise exception 'out_of_stock'; end if;

  insert into public.redemptions (member_id, reward_id, coins_spent, reward_title, reward_illustration,
    period_type, period_start, reward_special)
  values (m.id,r.id,r.price_coins,r.title,r.illustration,r.period_type,
    nullif(v_progress ->> 'start','')::date,r.special)
  returning id into v_redemption;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (r.family_id, m.id, -r.price_coins, 0, 'reward', 'redemption', v_redemption,
          r.title, 'redeem:' || v_redemption::text, m.id);

  update public.members set coins = coins - r.price_coins where id = m.id;
  if r.stock is not null then
    update public.rewards set stock = stock - 1 where id = r.id;
  end if;

  perform public.push_feed(r.family_id, 'reward_redeemed', m.id, m.id,
    jsonb_build_object('reward', r.title, 'coins', r.price_coins, 'redemption', v_redemption));

  return jsonb_build_object('redemption_id', v_redemption, 'coins_spent', r.price_coins);
end;
$$;

create or replace function public.my_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_me uuid := public.current_member_id();
  v_result jsonb;
  m public.members;
  v_today date;
  v_start date;
begin
  if v_family is null then return '{"rewards": [], "redemptions": []}'::jsonb; end if;

  select * into m from public.members where id = v_me;
  select (now() at time zone f.timezone)::date, e.starts_on into v_today,v_start
  from public.families f left join public.family_economy e on e.family_id = f.id where f.id = v_family;
  select jsonb_build_object(
    'starts_on',v_start,
    'periods',case when v_start is null then '[]'::jsonb else jsonb_build_array(
      public.reward_period_progress(v_me,'week'), public.reward_period_progress(v_me,'month'),
      public.reward_period_progress(v_me,'quarter'), public.reward_period_progress(v_me,'year')) end,
    'rewards', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.price_coins)
      from (
        select rw.id, rw.title, rw.description, rw.tier, rw.price_coins, rw.stock, rw.illustration, rw.period_type
        from public.rewards rw
        where rw.family_id = v_family and rw.active and public.period_reward_visible(rw,m,v_today)
          and (case when v_today >= v_start then rw.period_type is not null else rw.period_type is null end)
          and (rw.stock is null or rw.stock > 0)
      ) r), '[]'::jsonb),
    'redemptions', coalesce((
      select jsonb_agg(to_jsonb(rd) order by rd.created_at desc)
      from (
        select rp.id, rp.status, rp.coins_spent, rp.created_at, rp.period_type,
               rp.period_start, rp.reward_special, rp.used_at,
               coalesce(rp.reward_title, rw.title) as title,
               coalesce(rp.reward_illustration, rw.illustration) as illustration
        from public.redemptions rp
        join public.rewards rw on rw.id = rp.reward_id
        where rp.member_id = v_me
      ) rd), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0012_economy_help.sql
-- ═══════════════════════════════════════════════════════════════

-- FamilyQuest · Красная кнопка и использование месячных прав.
create or replace function public.economy_help_board()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_me uuid := public.current_member_id(); v_family uuid := public.current_family_id();
begin
  return jsonb_build_object(
    'enabled', exists (select 1 from public.family_economy e
      join public.families f on f.id = e.family_id
      where e.family_id = v_family and e.starts_on <= (now() at time zone f.timezone)::date),
    'day', (select jsonb_build_object(
      'planned',count(a.id),'done',count(a.id) filter (where a.status = 'approved'
        and coalesce(a.submitted_at,a.decided_at) <= public.economy_task_due(a.due_date,a.due_at,f.timezone)),
      'waiting',count(a.id) filter (where a.status = 'submitted' and
        a.submitted_at <= public.economy_task_due(a.due_date,a.due_at,f.timezone)))
      from public.families f left join public.assignments a on a.family_id = f.id
        and a.economy_daily and a.status <> 'cancelled' and a.due_date = (now() at time zone f.timezone)::date
      where f.id = v_family),
    'vouchers', (select count(*) from public.redemptions r where r.member_id = v_me
      and r.reward_special = 'help' and r.used_at is null and r.status in ('pending','approved','delivered')),
    'waivers', (select count(*) from public.redemptions r where r.member_id = v_me
      and r.reward_special = 'waiver' and r.used_at is null and r.status in ('pending','approved','delivered')),
    'requests', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
      select h.assignment_id, h.requester_id, h.helper_id, h.reason, h.status, h.charged,
        h.balance_before,h.balance_after,h.created_at,h.accepted_at,h.refunded_at,
        h.voucher_id is not null as uses_voucher, a.title, a.status as task_status,
        owner.display_name as requester_name, helper.display_name as helper_name
      from public.economy_help h join public.assignments a on a.id = h.assignment_id
      join public.members owner on owner.id = h.requester_id
      left join public.members helper on helper.id = h.helper_id
      where h.family_id = v_family and (
        (h.status in ('open','accepted') and a.status in ('pending','rejected','submitted'))
        or h.requester_id = v_me or h.helper_id = v_me or public.can_cancel_tasks()
      )
      order by h.created_at desc limit 40
    ) x),'[]'::jsonb)
  );
end;
$$;

create or replace function public.request_economy_help(p_assignment uuid,p_reason text,p_use_voucher boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_me uuid := public.current_member_id();
  v_voucher uuid;
  v_reason text := btrim(coalesce(p_reason,''));
begin
  if v_me is null then raise exception 'not_member'; end if;
  if char_length(v_reason) not between 1 and 500 or p_use_voucher is null then raise exception 'bad_help_reason'; end if;
  select * into a from public.assignments where id = p_assignment and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.assignee_id is distinct from v_me then raise exception 'forbidden'; end if;
  if a.status not in ('pending','rejected') then raise exception 'not_pending'; end if;
  if not exists (select 1 from public.family_economy e join public.families f on f.id = e.family_id
    where e.family_id = a.family_id and e.starts_on <= (now() at time zone f.timezone)::date)
  then raise exception 'reward_period_locked'; end if;
  if exists (select 1 from public.economy_help where assignment_id = p_assignment) then
    raise exception 'help_already_open';
  end if;
  if p_use_voucher then
    select id into v_voucher from public.redemptions where member_id = v_me and reward_special = 'help'
      and used_at is null and status in ('pending','approved','delivered') order by created_at,id limit 1;
    if not found then raise exception 'voucher_unavailable'; end if;
  end if;
  insert into public.economy_help (assignment_id,family_id,requester_id,reason,voucher_id)
  values (a.id,a.family_id,v_me,v_reason,v_voucher);
end;
$$;

create or replace function public.accept_economy_help(p_assignment uuid)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  h public.economy_help;
  v_me uuid := public.current_member_id();
  v_balance integer;
  v_fee integer := 0;
begin
  if v_me is null then raise exception 'not_member'; end if;
  select * into a from public.assignments where id = p_assignment and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  select * into h from public.economy_help where assignment_id = p_assignment for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if v_me = h.requester_id then raise exception 'forbidden'; end if;
  if h.status = 'accepted' and h.helper_id = v_me then return h.charged; end if;
  if h.status <> 'open' or a.status not in ('pending','rejected')
    or a.assignee_id is distinct from h.requester_id then raise exception 'help_unavailable'; end if;

  select coins into v_balance from public.members where id = h.requester_id for update;
  if h.voucher_id is not null then
    update public.redemptions set used_at = now()
    where id = h.voucher_id and used_at is null and member_id = h.requester_id and reward_special = 'help'
      and status in ('pending','approved','delivered');
    if not found then raise exception 'voucher_unavailable'; end if;
  else
    v_fee := ((v_balance::bigint + 1) / 2)::integer;
  end if;

  if v_fee > 0 then
    insert into public.ledger (family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
    values (a.family_id,h.requester_id,-v_fee,0,'adjust','task_help',a.id,'Красная кнопка: ' || a.title,
      'red-help:' || a.id::text,v_me);
    update public.members set coins = coins - v_fee where id = h.requester_id;
  end if;
  update public.economy_help set status = 'accepted', helper_id = v_me, accepted_at = now(),
    balance_before = v_balance, balance_after = v_balance - v_fee, charged = v_fee
  where assignment_id = a.id;
  return v_fee;
end;
$$;

create or replace function public.close_economy_help(p_assignment uuid,p_refund boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  h public.economy_help;
  v_me uuid := public.current_member_id();
begin
  if v_me is null or p_refund is null then raise exception 'forbidden'; end if;
  select * into a from public.assignments where id = p_assignment and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  select * into h from public.economy_help where assignment_id = a.id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if not p_refund then
    if v_me <> h.requester_id and not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
    if h.status = 'closed' then return; end if;
    if h.status <> 'open' then raise exception 'help_unavailable'; end if;
    update public.economy_help set status = 'closed' where assignment_id = a.id;
    return;
  end if;

  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  if h.status = 'refunded' then return; end if;
  if h.status <> 'accepted' or a.status = 'approved' then raise exception 'help_unavailable'; end if;
  perform id from public.members where id = h.requester_id for update;
  if h.charged > 0 then
    insert into public.ledger (family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
    values (a.family_id,h.requester_id,h.charged,0,'adjust','task_help',a.id,'Возврат за помощь: ' || a.title,
      'red-refund:' || a.id::text,v_me);
    update public.members set coins = coins + h.charged where id = h.requester_id;
  end if;
  if h.voucher_id is not null then update public.redemptions set used_at = null where id = h.voucher_id; end if;
  update public.economy_help set status = 'refunded', refunded_by = v_me, refunded_at = now()
  where assignment_id = a.id;
end;
$$;

create or replace function public.apply_economy_waiver(p_assignment uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare a public.assignments; v_voucher uuid;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  select * into a from public.assignments
  where id = p_assignment and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status = 'cancelled' and exists (
    select 1 from public.assignment_cancellations c
    where c.assignment_id = a.id and c.reason = 'Месячный приз: освобождение от задачи'
  ) then return; end if;
  if a.status not in ('pending','rejected') or a.assignee_id is null
    or exists (select 1 from public.economy_help h where h.assignment_id = a.id and h.status = 'accepted')
  then raise exception 'not_pending'; end if;
  select id into v_voucher from public.redemptions
  where member_id = a.assignee_id and reward_special = 'waiver' and used_at is null
    and status in ('pending','approved','delivered')
  order by created_at,id limit 1 for update;
  if not found then raise exception 'voucher_unavailable'; end if;
  perform public.cancel_assignment(a.id,'Месячный приз: освобождение от задачи');
  update public.redemptions set used_at = now(), status = 'delivered',
    decided_by = public.current_member_id(), decided_at = now() where id = v_voucher;
end;
$$;

revoke execute on function public.economy_help_board(),public.request_economy_help(uuid,text,boolean),
  public.accept_economy_help(uuid),public.close_economy_help(uuid,boolean),public.apply_economy_waiver(uuid)
  from public, anon;
grant execute on function public.economy_help_board(),public.request_economy_help(uuid,text,boolean),
  public.accept_economy_help(uuid),public.close_economy_help(uuid,boolean),public.apply_economy_waiver(uuid)
  to authenticated;


create or replace function public.admin_tasks_on(p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_today date;
  v_tasks jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select (now() at time zone timezone)::date into v_today
  from public.families where id = v_family;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.due_at nulls last, t.title, t.id), '[]'::jsonb)
    into v_tasks
  from (
    select a.id, a.title, a.category, a.weight, a.status, a.due_at, a.approval,
           m.display_name as assignee_name, coalesce(m.emoji, '📥') as assignee_emoji,
           a.assignee_id is null as in_pool, a.coins_awarded,
           exists (select 1 from public.redemptions r where r.member_id = a.assignee_id
             and r.reward_special = 'waiver' and r.used_at is null
             and r.status in ('pending','approved','delivered')) as has_waiver
    from public.assignments a
    left join public.members m on m.id = a.assignee_id
    where a.family_id = v_family
      and (a.due_date = coalesce(p_date, v_today) or (a.due_date is null and coalesce(p_date, v_today) = v_today))
  ) t;
  return v_tasks;
end;
$$;


create or replace function public.cancel_assignment(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.assignments;
  original public.ledger;
  cancellation public.assignment_cancellations;
  v_helper_award public.ledger;
  v_helper_balance integer;
  v_helper_reversed integer;
  v_actor uuid := public.current_member_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_balance integer;
  v_before integer := 0;
  v_reversed integer := 0;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;

  select * into a from public.assignments
  where id = p_id and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;

  select * into cancellation from public.assignment_cancellations where assignment_id = p_id;
  if found then return to_jsonb(cancellation); end if;

  if char_length(v_reason) not between 1 and 500 then raise exception 'cancellation_reason_required'; end if;

  select * into original from public.ledger
  where idempotency_key = 'assign:' || a.id::text and kind = 'award'
    and family_id = a.family_id and member_id = a.assignee_id;
  v_before := greatest(coalesce(original.coins, 0), 0);
  select * into v_helper_award from public.ledger
    where idempotency_key = 'help-award:' || a.id::text and family_id = a.family_id;
  perform id from public.members where id = a.assignee_id or id = v_helper_award.member_id order by id for update;
  if v_helper_award.id is not null then
    select coins into v_helper_balance from public.members where id = v_helper_award.member_id;
    v_helper_reversed := least(v_helper_award.coins,v_helper_balance);
    insert into public.ledger (family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
    values (a.family_id,v_helper_award.member_id,-v_helper_reversed,0,'adjust','task_help',a.id,
      'Отмена награды за помощь: ' || a.title,'cancel-help-award:' || a.id::text,v_actor);
    update public.members set coins = coins - v_helper_reversed where id = v_helper_award.member_id;
  end if;
  if a.assignee_id is not null then
    select coins into v_balance from public.members where id = a.assignee_id for update;
    v_reversed := least(v_before, v_balance);
    if v_reversed > 0 then
      insert into public.ledger (
        family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by
      )
      values (
        a.family_id, a.assignee_id, -v_reversed, 0, 'adjust', 'assignment', a.id,
        'Отмена задачи: ' || a.title, 'cancel:' || a.id::text, v_actor
      );

      update public.members set coins = coins - v_reversed
      where id = a.assignee_id returning coins into v_balance;
    end if;
  end if;

  update public.assignments set status = 'cancelled', decided_at = now(), decided_by = v_actor
  where id = a.id;
  insert into public.assignment_cancellations (
    assignment_id, family_id, member_id, cancelled_by, title, reason,
    award_entry_id, coins_awarded, coins_reversed, balance_after
  )
  values (
    a.id, a.family_id, a.assignee_id, v_actor, a.title, v_reason,
    original.id, v_before, v_reversed, v_balance
  )
  returning * into cancellation;

  return to_jsonb(cancellation);
end;
$$;


create or replace function public.admin_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'catalog', coalesce((select jsonb_agg(to_jsonb(r) order by r.title, r.id)
      from public.rewards r where r.family_id = v_family), '[]'::jsonb),
    'pending', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at)
      from (
        select d.id, d.created_at, d.coins_spent, coalesce(d.reward_title, r.title) as title, m.display_name, d.reward_special
        from public.redemptions d
        join public.rewards r on r.id = d.reward_id
        join public.members m on m.id = d.member_id and m.family_id = r.family_id
        where r.family_id = v_family and d.status in ('pending', 'approved')
          and d.reward_special is distinct from 'waiver'
          and (d.reward_special is distinct from 'help' or d.used_at is null)
      ) x), '[]'::jsonb)
  );
end;
$$;

create or replace function public.deliver_redemption(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_redemption public.redemptions;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select d.* into v_redemption from public.redemptions d
    join public.rewards r on r.id = d.reward_id
    where d.id = p_id and r.family_id = public.current_family_id()
    for update of d;
  if not found then raise exception 'reward_not_found'; end if;
  if v_redemption.status = 'delivered' then return; end if;
  if v_redemption.reward_special = 'waiver' then raise exception 'voucher_unavailable'; end if;
  if v_redemption.status not in ('pending', 'approved') then raise exception 'bad_gift_state'; end if;
  update public.redemptions set status = 'delivered', decided_by = public.current_member_id(),
    decided_at = now(),
    used_at = case when v_redemption.reward_special = 'help' then coalesce(used_at,now()) else used_at end where id = p_id;
end;
$$;

create or replace function public.perfect_gift_month(p_family uuid, p_member uuid, p_start date)
returns boolean
language sql
stable
set search_path = public
as $$
  select count(*) > 0 and coalesce(bool_and(
    a.status = 'approved'
    and coalesce(a.submitted_at, a.decided_at) is not null
    and coalesce(a.submitted_at, a.decided_at) <= coalesce(
      a.due_at, (a.due_date + time '23:59:59.999999') at time zone f.timezone
    )
  ), false)
  from public.assignments a
  join public.families f on f.id = a.family_id
  left join public.family_economy e on e.family_id = a.family_id
  where a.family_id = p_family and a.assignee_id = p_member and (
      (a.kind = 'duty' and a.source = 'template' and (e.starts_on is null or a.due_date < e.starts_on))
      or a.economy_daily
    ) and a.status <> 'cancelled'
    and a.due_date >= p_start and a.due_date < p_start + interval '1 month';
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0013_personal_tasks.sql
-- ═══════════════════════════════════════════════════════════════

-- Личные дела участника. Старые задачи продолжают использовать прежние поля.
alter table public.assignments
  add column if not exists personal_work_mode text
    check (personal_work_mode in ('self', 'help')),
  add column if not exists description text,
  add column if not exists task_image text;

create index if not exists assignments_personal_plan_idx
  on public.assignments (assignee_id, due_date, due_at)
  where personal_work_mode is not null;

create index if not exists assignments_personal_help_idx
  on public.assignments (family_id, due_date)
  where personal_work_mode = 'help' and status in ('pending', 'rejected', 'submitted');

create or replace function public.create_personal_task(
  p_id uuid, p_title text, p_description text, p_category text,
  p_image text, p_mode text, p_date date, p_time time
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_zone text;
  v_today date;
  v_due_at timestamptz;
  v_existing public.assignments;
  v_title text := btrim(coalesce(p_title, ''));
  v_description text := nullif(btrim(p_description), '');
  v_id uuid;
begin
  if v_me is null or v_family is null then raise exception 'not_member'; end if;
  if p_id is null or char_length(v_title) not between 1 and 100
    or char_length(v_description) > 500 or p_date is null or not isfinite(p_date)
    or p_time = '24:00'::time
    or p_mode is null or p_mode not in ('self', 'help')
    or p_category is null or p_category not in
      ('дом', 'кухня', 'мусор', 'уборка', 'питомцы', 'развитие', 'семья', 'бюрократия')
    or p_image is null or p_image not in
      ('home', 'dishes', 'cooking', 'cleaning', 'laundry', 'trash', 'pet', 'book', 'garden', 'family', 'paper')
  then raise exception 'invalid_personal_task'; end if;

  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  v_due_at := (p_date + p_time) at time zone v_zone;

  if p_date >= v_today then
    insert into public.assignments (
      id, family_id, assignee_id, created_by, title, description, category,
      kind, weight, approval, source, due_date, due_at, task_image, personal_work_mode
    ) values (
      p_id, v_family, v_me, v_me, v_title, v_description, p_category,
      'duty', 0, 'auto', 'manual', p_date, v_due_at, p_image, p_mode
    )
    on conflict (id) do nothing
    returning id into v_id;
    if found then return v_id; end if;
  end if;

  select * into v_existing from public.assignments
    where id = p_id and family_id = v_family and created_by = v_me and personal_work_mode is not null;
  if found and v_existing.title = v_title and v_existing.description is not distinct from v_description
    and v_existing.category = p_category and v_existing.task_image = p_image
    and v_existing.personal_work_mode = p_mode and v_existing.due_date = p_date
    and v_existing.due_at is not distinct from v_due_at
  then return v_existing.id; end if;
  if p_date < v_today then raise exception 'personal_task_past_date'; end if;
  raise exception 'personal_task_conflict';
end;
$$;

create or replace function public.my_planned_tasks()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.due_date, t.due_at nulls last, t.id), '[]'::jsonb)
  from (
    select a.id, a.title, a.category, a.description, a.task_image, a.personal_work_mode,
           a.due_date, a.due_at, a.status, c.reason as cancellation_reason
    from public.assignments a
    join public.families f on f.id = a.family_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = public.current_family_id()
      and a.assignee_id = public.current_member_id()
      and a.personal_work_mode is not null
      and a.due_date > (now() at time zone f.timezone)::date
      and a.status in ('pending', 'cancelled')
  ) t;
$$;

create or replace function public.admin_personal_help()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_tasks jsonb;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.due_date, t.due_at nulls last, t.id), '[]'::jsonb)
  into v_tasks
  from (
    select a.id, a.title, a.category, a.weight, a.status, a.approval, a.due_date, a.due_at,
           a.description, a.task_image, a.personal_work_mode, a.coins_awarded,
           m.display_name as assignee_name, coalesce(m.emoji, '📥') as assignee_emoji,
           a.assignee_id is null as in_pool
    from public.assignments a
    left join public.members m on m.id = a.assignee_id
    where a.family_id = v_family and a.personal_work_mode = 'help'
      and a.status in ('pending', 'rejected', 'submitted')
  ) t;
  return v_tasks;
end;
$$;

revoke all on function public.create_personal_task(uuid,text,text,text,text,text,date,time),
  public.my_planned_tasks(), public.admin_personal_help() from public, anon;
grant execute on function public.create_personal_task(uuid,text,text,text,text,text,date,time),
  public.my_planned_tasks(), public.admin_personal_help() to authenticated;


-- Дополняем существующие списки, сохраняя формат прежних задач.
create or replace function public.my_today(p_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  f record;
  v_day date;
  v_result jsonb;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1;
  if not found then return '[]'::jsonb; end if;

  select * into f from public.families where id = m.family_id;
  v_day := coalesce(p_date, (now() at time zone f.timezone)::date);

  select coalesce(
           jsonb_agg(to_jsonb(x) - 'sort_due'
                     order by x.sort_due nulls last, x.weight desc),
           '[]'::jsonb)
    into v_result
  from (
    select a.id, a.title, a.category, a.kind, a.weight, a.approval, a.status,
           a.due_at, a.due_date, a.coins_awarded, a.xp_awarded, a.source,
           a.submitted_at, a.decided_at, a.description, a.task_image, a.personal_work_mode,
           c.reason as cancellation_reason,
           case when a.status = 'rejected' then a.note end as review_reason,
           (a.assignee_id is null) as in_pool,
           (a.assignee_id = m.id) as mine,
           case when a.due_at is not null and now() > a.due_at and a.status = 'pending'
                then true else false end as overdue,
           coalesce(a.due_at, a.created_at) as sort_due
    from public.assignments a
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = m.family_id
      and (a.assignee_id = m.id or (a.assignee_id is null and a.status = 'pending'))
      and a.status <> 'skipped'
      and (a.due_date = v_day
           or a.due_date is null
           or (a.due_date < v_day and a.status in ('pending', 'rejected', 'submitted')))
  ) x;

  return v_result;
end;
$$;

create or replace function public.admin_tasks_on(p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_today date;
  v_tasks jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select (now() at time zone timezone)::date into v_today
  from public.families where id = v_family;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.due_at nulls last, t.title, t.id), '[]'::jsonb)
    into v_tasks
  from (
    select a.id, a.title, a.category, a.weight, a.status, a.due_at, a.approval, a.due_date,
           a.description, a.task_image, a.personal_work_mode,
           m.display_name as assignee_name, coalesce(m.emoji, '📥') as assignee_emoji,
           a.assignee_id is null as in_pool, a.coins_awarded,
           exists (select 1 from public.redemptions r where r.member_id = a.assignee_id
             and r.reward_special = 'waiver' and r.used_at is null
             and r.status in ('pending','approved','delivered')) as has_waiver
    from public.assignments a
    left join public.members m on m.id = a.assignee_id
    where a.family_id = v_family
      and (a.due_date = coalesce(p_date, v_today) or (a.due_date is null and coalesce(p_date, v_today) = v_today))
  ) t;
  return v_tasks;
end;
$$;

-- Личное дело открывается в назначенный день и остаётся за автором.
create or replace function public.complete_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_admin boolean := public.is_admin();
  v_late boolean;
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.status not in ('pending', 'rejected') then raise exception 'not_pending'; end if;
  if (a.economy_daily or a.personal_work_mode is not null) and a.due_date > (select (now() at time zone timezone)::date
    from public.families where id = a.family_id) then raise exception 'task_future'; end if;

  -- задача из общей очереди: кто первый выполнил, тот её и забрал
  if a.assignee_id is null then
    update public.assignments set assignee_id = v_me where id = p_id;
    perform public.push_feed(a.family_id, 'task_claimed', v_me, v_me,
      jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category));
    a.assignee_id := v_me;
  end if;

  if a.assignee_id <> v_me and not v_admin then raise exception 'forbidden'; end if;

  v_late := a.due_at is not null and now() > a.due_at;

  if a.approval = 'auto' or v_admin then
    perform public.award_internal(p_id, v_me, v_late);
  else
    update public.assignments
      set status = 'submitted', submitted_at = now()
    where id = p_id;
    perform public.push_feed(a.family_id, 'task_submitted', v_me, a.assignee_id,
      jsonb_build_object('assignment', p_id, 'title', a.title, 'category', a.category));
  end if;

  return (
    select jsonb_build_object('id', x.id, 'status', x.status,
                              'coins', x.coins_awarded, 'xp', x.xp_awarded)
    from public.assignments x where x.id = p_id
  );
end;
$$;

create or replace function public.release_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_admin boolean := public.is_admin();
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if exists (select 1 from public.economy_help where assignment_id = p_id and status in ('open','accepted'))
  then raise exception 'help_already_open'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.personal_work_mode is not null then raise exception 'personal_task_private'; end if;
  if a.assignee_id is null then
    return jsonb_build_object('id', p_id, 'status', a.status, 'pool', true);
  end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if a.assignee_id <> v_me and not v_admin then raise exception 'forbidden'; end if;

  update public.assignments set assignee_id = null where id = p_id;

  perform public.push_feed(a.family_id, 'task_released', v_me, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title));

  return jsonb_build_object('id', p_id, 'status', a.status, 'pool', true);
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0014_together_tasks.sql
-- ═══════════════════════════════════════════════════════════════

-- Совместное дело остаётся одним экземпляром задачи. Участие и награды хранятся по людям.
alter table public.assignments drop constraint if exists assignments_personal_work_mode_check;
alter table public.assignments add constraint assignments_personal_work_mode_check
  check (personal_work_mode in ('self', 'help', 'together'));

create table if not exists public.task_participants (
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  joined_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (assignment_id, member_id)
);
alter table public.task_participants enable row level security;
revoke all on public.task_participants from public, anon, authenticated;

create index if not exists assignments_together_family_idx
  on public.assignments (family_id, due_date)
  where personal_work_mode = 'together';

-- Переносим только открытые бесплатные отметки. Запросы Красной кнопки сохраняются.
update public.assignments a set personal_work_mode = 'together'
where a.personal_work_mode = 'help' and a.status = 'pending'
  and not exists (select 1 from public.economy_help h where h.assignment_id = a.id);

create or replace function public.finish_together_task(p_id uuid, p_by uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  f public.families;
  participant record;
  v_day date;
  v_streak integer;
  v_xp integer;
  v_total_coins integer := 0;
  v_total_xp integer := 0;
begin
  select * into a from public.assignments where id = p_id for update;
  if a.personal_work_mode is distinct from 'together' or a.status <> 'pending' then return; end if;
  if not exists (select 1 from public.task_participants where assignment_id = p_id)
    or exists (select 1 from public.task_participants where assignment_id = p_id and finished_at is null)
  then return; end if;

  select * into f from public.families where id = a.family_id;
  v_day := (now() at time zone f.timezone)::date;
  for participant in
    select m.id, m.birth_date from public.task_participants p
    join public.members m on m.id = p.member_id and m.family_id = a.family_id
    where p.assignment_id = p_id and m.deleted_at is null
    order by m.id for update of m
  loop
    v_xp := 0;
    if a.weight > 0 then
      select case when last_day = v_day then greatest(current, 1)
                  when last_day = v_day - 1 then current + 1 else 1 end
        into v_streak from public.streaks where member_id = participant.id;
      v_streak := coalesce(v_streak, 1);
      v_xp := round(a.weight * public.age_coeff(participant.birth_date) * public.combo_mult(v_streak));
      insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
      values (a.family_id, participant.id, a.weight, v_xp, 'award', 'team_task', a.id, a.title,
              'team-award:' || a.id::text || ':' || participant.id::text, p_by)
      on conflict (idempotency_key) do nothing;
      if found then
        update public.members set coins = coins + a.weight, xp_total = xp_total + v_xp where id = participant.id;
        insert into public.streaks (member_id, current, best, last_day, updated_at)
        values (participant.id, v_streak, v_streak, v_day, now())
        on conflict (member_id) do update set current = excluded.current,
          best = greatest(public.streaks.best, excluded.best), last_day = excluded.last_day, updated_at = excluded.updated_at;
        v_total_coins := v_total_coins + a.weight;
        v_total_xp := v_total_xp + v_xp;
        perform public.check_achievements(participant.id);
      end if;
    end if;
    perform public.push_feed(a.family_id, 'task_done', participant.id, participant.id,
      jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category,
                         'coins', a.weight, 'xp', v_xp, 'together', true));
  end loop;

  update public.assignments set status = 'approved', decided_at = now(), decided_by = p_by,
    coins_awarded = v_total_coins, xp_awarded = v_total_xp where id = a.id;
end;
$$;

create or replace function public.change_team_participation(p_id uuid, p_action text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_me uuid := public.current_member_id();
  v_finished_at timestamptz;
  v_coins integer;
  v_xp integer;
begin
  if v_me is null then raise exception 'not_member'; end if;
  select * into a from public.assignments
    where id = p_id and family_id = public.current_family_id()
      and personal_work_mode = 'together' for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if p_action is null or p_action not in ('join', 'finish', 'leave') then raise exception 'invalid_team_action'; end if;

  select finished_at into v_finished_at from public.task_participants where assignment_id = a.id and member_id = v_me;
  if a.status = 'approved' and p_action = 'finish' and v_finished_at is not null then
    select coins, xp into v_coins, v_xp from public.ledger
      where idempotency_key = 'team-award:' || a.id::text || ':' || v_me::text;
    return jsonb_build_object('id', a.id, 'status', a.status, 'coins', coalesce(v_coins, 0), 'xp', coalesce(v_xp, 0));
  end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if p_action = 'join' then
    insert into public.task_participants(assignment_id, member_id) values (a.id, v_me) on conflict do nothing;
    return jsonb_build_object('id', a.id, 'status', a.status, 'mine', true);
  elsif p_action = 'leave' then
    if v_finished_at is not null then raise exception 'team_part_already_done'; end if;
    delete from public.task_participants where assignment_id = a.id and member_id = v_me;
  else
    if a.due_date > (select (now() at time zone timezone)::date from public.families where id = a.family_id)
    then raise exception 'task_future'; end if;
    update public.task_participants set finished_at = coalesce(finished_at, now())
      where assignment_id = a.id and member_id = v_me;
    if not found then raise exception 'team_join_first'; end if;
  end if;

  perform public.finish_together_task(a.id, v_me);
  select status into a.status from public.assignments where id = a.id;
  select coins, xp into v_coins, v_xp from public.ledger
    where idempotency_key = 'team-award:' || a.id::text || ':' || v_me::text;
  return jsonb_build_object('id', a.id, 'status', a.status, 'coins', coalesce(v_coins, 0), 'xp', coalesce(v_xp, 0));
end;
$$;

create or replace function public.my_together_tasks()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by (t.status <> 'pending'), t.due_date, t.id), '[]'::jsonb)
  from (
    select a.id, a.title, a.description, a.category, a.task_image, a.weight, a.status,
           a.due_date, a.due_at, a.assignee_id, m.display_name as assignee_name,
           a.created_by = public.current_member_id() and a.status = 'pending' as can_edit,
           c.reason as cancellation_reason,
           coalesce((
             select jsonb_agg(jsonb_build_object('id', p.member_id, 'name', member.display_name,
               'finished', p.finished_at is not null) order by p.joined_at, p.member_id)
             from public.task_participants p join public.members member on member.id = p.member_id
             where p.assignment_id = a.id and member.deleted_at is null
           ), '[]'::jsonb) as participants
    from public.assignments a
    join public.families f on f.id = a.family_id
    left join public.members m on m.id = a.assignee_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = public.current_family_id() and a.personal_work_mode = 'together'
      and (a.status = 'pending'
        or (a.status in ('approved', 'cancelled') and (
          a.due_date >= (now() at time zone f.timezone)::date
          or (a.decided_at at time zone f.timezone)::date >= (now() at time zone f.timezone)::date
        )))
  ) t;
$$;

revoke all on function public.finish_together_task(uuid,uuid),
  public.change_team_participation(uuid,text), public.my_together_tasks() from public, anon, authenticated;
grant execute on function public.change_team_participation(uuid,text), public.my_together_tasks() to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0015_task_management.sql
-- ═══════════════════════════════════════════════════════════════

-- Создание и управление делами с назначением в пределах семьи.
create or replace function public.create_family_task(
  p_id uuid, p_title text, p_description text, p_category text, p_image text,
  p_mode text, p_date date, p_time time, p_assignee uuid, p_weight integer
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_zone text;
  v_today date;
  v_due_at timestamptz;
  v_existing public.assignments;
  v_title text := btrim(coalesce(p_title, ''));
  v_description text := nullif(btrim(p_description), '');
  v_id uuid;
begin
  if v_me is null or v_family is null then raise exception 'not_member'; end if;
  if p_id is null or char_length(v_title) not between 1 and 100
    or char_length(v_description) > 500 or p_date is null or not isfinite(p_date) or p_time = '24:00'::time
    or p_mode is null or p_mode not in ('self', 'together')
    or p_category is null or p_category not in
      ('дом', 'кухня', 'мусор', 'уборка', 'питомцы', 'развитие', 'семья', 'бюрократия')
    or p_image is null or p_image not in
      ('home', 'dishes', 'cooking', 'cleaning', 'laundry', 'trash', 'pet', 'book', 'garden', 'family', 'paper')
    or p_weight is null or p_weight not between 0 and 200
  then raise exception 'invalid_personal_task'; end if;
  if p_weight > 0 and (p_mode <> 'together' or not public.can_cancel_tasks())
  then raise exception 'team_reward_owner_only'; end if;
  if p_assignee is not null and not exists (
    select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
  ) then raise exception 'invalid_task_assignee'; end if;

  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  v_due_at := (p_date + p_time) at time zone v_zone;
  if p_date >= v_today then
    insert into public.assignments (
      id, family_id, assignee_id, created_by, title, description, category,
      kind, weight, approval, source, due_date, due_at, task_image, personal_work_mode
    ) values (
      p_id, v_family, p_assignee, v_me, v_title, v_description, p_category,
      case when p_weight > 0 then 'quest' else 'duty' end, p_weight,
      case when p_mode = 'self' then 'review' else 'auto' end, 'manual',
      p_date, v_due_at, p_image, p_mode
    )
    on conflict (id) do nothing returning id into v_id;
    if found then return v_id; end if;
  end if;
  select * into v_existing from public.assignments
    where id = p_id and family_id = v_family and created_by = v_me;
  if found and v_existing.title = v_title and v_existing.description is not distinct from v_description
    and v_existing.category = p_category and v_existing.task_image = p_image
    and v_existing.personal_work_mode = p_mode and v_existing.due_date = p_date
    and v_existing.due_at is not distinct from v_due_at
    and v_existing.assignee_id is not distinct from p_assignee and v_existing.weight = p_weight
  then return v_existing.id; end if;
  if p_date < v_today then raise exception 'personal_task_past_date'; end if;
  raise exception 'personal_task_conflict';
end;
$$;

create or replace function public.edit_family_task(
  p_id uuid, p_description text, p_date date, p_time time, p_assignee uuid, p_weight integer
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_zone text;
  v_today date;
  v_description text := nullif(btrim(p_description), '');
begin
  if v_me is null then raise exception 'not_member'; end if;
  select * into a from public.assignments where id = p_id and family_id = v_family for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if not (coalesce(a.created_by = v_me, false) or (a.created_by is null and public.can_cancel_tasks()))
  then raise exception 'forbidden'; end if;
  if a.status not in ('pending', 'rejected') then raise exception 'not_pending'; end if;
  if char_length(v_description) > 500 or p_date is null or not isfinite(p_date) or p_time = '24:00'::time
    or (p_weight is not null and p_weight not between 0 and 200)
  then raise exception 'invalid_personal_task'; end if;
  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  if a.template_id is not null and p_date is distinct from a.due_date then raise exception 'template_task_date'; end if;
  if p_date < v_today and p_date is distinct from a.due_date then raise exception 'personal_task_past_date'; end if;
  if p_assignee is not null and not exists (
    select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
  ) then raise exception 'invalid_task_assignee'; end if;
  if a.assignee_id is distinct from p_assignee and exists (
    select 1 from public.economy_help h where h.assignment_id = a.id and h.status in ('open', 'accepted')
  ) then raise exception 'help_already_open'; end if;
  if p_weight is not null and p_weight is distinct from a.weight then
    if a.personal_work_mode is distinct from 'together' or not public.can_cancel_tasks()
    then raise exception 'team_reward_owner_only'; end if;
    if exists (select 1 from public.task_participants where assignment_id = a.id and finished_at is not null)
    then raise exception 'team_reward_locked'; end if;
  end if;
  if p_date is distinct from a.due_date and exists (
    select 1 from public.task_participants where assignment_id = a.id and finished_at is not null
  ) then raise exception 'team_date_locked'; end if;

  update public.assignments set description = v_description, due_date = p_date,
    due_at = (p_date + p_time) at time zone v_zone, assignee_id = p_assignee,
    weight = coalesce(p_weight, a.weight),
    kind = case when p_weight is null then a.kind when p_weight > 0 then 'quest' else 'duty' end,
    status = case when a.status = 'rejected' and a.assignee_id is distinct from p_assignee then 'pending' else a.status end
  where id = a.id;
end;
$$;

create or replace function public.family_task_assignees()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.display_name)
    order by m.created_at, m.id), '[]'::jsonb)
  from public.members m
  where m.family_id = public.current_family_id() and m.deleted_at is null;
$$;

create or replace function public.reverse_team_task_awards(p_id uuid, p_family uuid, p_actor uuid)
returns table (awarded integer, reversed integer, details jsonb)
language plpgsql security definer set search_path = public
as $$
declare
  entry record;
  v_charge integer;
begin
  awarded := 0;
  reversed := 0;
  details := '[]'::jsonb;
  for entry in
    select l.member_id, l.coins, m.coins as wallet, m.display_name
    from public.ledger l join public.members m on m.id = l.member_id and m.family_id = p_family
    where l.family_id = p_family and l.ref_id = p_id and l.ref_type = 'team_task' and l.kind = 'award'
    order by l.member_id for update of m
  loop
    v_charge := least(entry.coins, entry.wallet);
    if v_charge > 0 then
      insert into public.ledger(family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
      values (p_family, entry.member_id, -v_charge, 0, 'adjust', 'team_task', p_id, 'Отмена совместного дела',
        'team-cancel:' || p_id::text || ':' || entry.member_id::text, p_actor);
      update public.members set coins = coins - v_charge where id = entry.member_id;
    end if;
    awarded := awarded + entry.coins;
    reversed := reversed + v_charge;
    details := details || jsonb_build_array(jsonb_build_object(
      'name', entry.display_name, 'awarded', entry.coins, 'reversed', v_charge, 'balance_after', entry.wallet - v_charge));
  end loop;
  return next;
end;
$$;

alter table public.assignment_cancellations add column if not exists participant_adjustments jsonb not null default '[]'::jsonb;

revoke all on function public.create_family_task(uuid,text,text,text,text,text,date,time,uuid,integer),
  public.edit_family_task(uuid,text,date,time,uuid,integer), public.family_task_assignees(),
  public.reverse_team_task_awards(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.create_family_task(uuid,text,text,text,text,text,date,time,uuid,integer),
  public.edit_family_task(uuid,text,date,time,uuid,integer), public.family_task_assignees() to authenticated;


-- Существующие действия учитывают новый режим, сохраняя поведение одиночных дел.
create or replace function public.claim_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.personal_work_mode = 'together' then return public.change_team_participation(p_id, 'join'); end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if a.assignee_id = v_me then
    return jsonb_build_object('id', p_id, 'status', a.status, 'mine', true);
  end if;
  if a.assignee_id is not null then raise exception 'already_taken'; end if;

  update public.assignments set assignee_id = v_me where id = p_id;

  perform public.push_feed(a.family_id, 'task_claimed', v_me, v_me,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category));

  return jsonb_build_object('id', p_id, 'status', a.status, 'mine', true);
end;
$$;

create or replace function public.complete_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_admin boolean := public.is_admin();
  v_late boolean;
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.personal_work_mode = 'together' then return public.change_team_participation(p_id, 'finish'); end if;
  if a.status not in ('pending', 'rejected') then raise exception 'not_pending'; end if;
  if (a.economy_daily or a.personal_work_mode is not null) and a.due_date > (select (now() at time zone timezone)::date
    from public.families where id = a.family_id) then raise exception 'task_future'; end if;

  -- задача из общей очереди: кто первый выполнил, тот её и забрал
  if a.assignee_id is null then
    update public.assignments set assignee_id = v_me where id = p_id;
    perform public.push_feed(a.family_id, 'task_claimed', v_me, v_me,
      jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category));
    a.assignee_id := v_me;
  end if;

  if a.assignee_id <> v_me and not v_admin then raise exception 'forbidden'; end if;

  v_late := a.due_at is not null and now() > a.due_at;

  if a.personal_work_mode is distinct from 'self' and a.personal_work_mode is distinct from 'help'
    and (a.approval = 'auto' or v_admin) then
    perform public.award_internal(p_id, v_me, v_late);
  else
    update public.assignments
      set status = 'submitted', submitted_at = now()
    where id = p_id;
    perform public.push_feed(a.family_id, 'task_submitted', v_me, a.assignee_id,
      jsonb_build_object('assignment', p_id, 'title', a.title, 'category', a.category));
  end if;

  return (
    select jsonb_build_object('id', x.id, 'status', x.status,
                              'coins', x.coins_awarded, 'xp', x.xp_awarded)
    from public.assignments x where x.id = p_id
  );
end;
$$;

create or replace function public.release_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_admin boolean := public.is_admin();
begin
  if v_me is null then raise exception 'not_member'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if exists (select 1 from public.economy_help where assignment_id = p_id and status in ('open','accepted'))
  then raise exception 'help_already_open'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.personal_work_mode = 'together' then return public.change_team_participation(p_id, 'leave'); end if;
  if a.personal_work_mode is not null then raise exception 'personal_task_private'; end if;
  if a.assignee_id is null then
    return jsonb_build_object('id', p_id, 'status', a.status, 'pool', true);
  end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if a.assignee_id <> v_me and not v_admin then raise exception 'forbidden'; end if;

  update public.assignments set assignee_id = null where id = p_id;

  perform public.push_feed(a.family_id, 'task_released', v_me, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title));

  return jsonb_build_object('id', p_id, 'status', a.status, 'pool', true);
end;
$$;

create or replace function public.award_internal(
  p_assignment uuid,
  p_by uuid,
  p_late boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  m record;
  f record;
  s record;
  v_coins int := 0;
  v_xp int := 0;
  v_mult numeric := 1.0;
  v_age numeric := 1.0;
  v_streak int := 0;
  v_today date;
  v_inserted int := 0;
  v_start date;
  v_extra_used int := 0;
  v_helper_extra_used int := 0;
  v_helper uuid;
  v_helper_coins int := 0;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.personal_work_mode = 'together' then raise exception 'team_join_first'; end if;
  if a.status = 'approved' then return; end if;

  select helper_id into v_helper from public.economy_help
    where assignment_id = a.id and status = 'accepted';
  perform id from public.members where id = a.assignee_id or id = v_helper order by id for update;
  select * into m from public.members where id = a.assignee_id;
  if not found then raise exception 'member_not_found'; end if;
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  select starts_on into v_start from public.family_economy where family_id = a.family_id;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;

  -- Долг (duty) и опоздание оплачиваются нулём баллов — по правилам игры.
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    v_mult := coalesce((f.settings ->> 'event_multiplier')::numeric, 1.0);
    if v_mult <= 0 then v_mult := 1.0; end if;

    select * into s from public.streaks where member_id = a.assignee_id;
    if found and s.last_day = v_today then
      v_streak := greatest(s.current, 1);
    elsif found and s.last_day = v_today - 1 then
      v_streak := s.current + 1;
    else
      v_streak := 1;
    end if;

    v_age := public.age_coeff(m.birth_date);
    if a.economy_daily then
      v_coins := a.weight;
    elsif v_today >= v_start then
      select coalesce(sum(l.coins), 0)::int into v_extra_used
      from public.ledger l join public.assignments x on x.id = l.ref_id
      where l.member_id = a.assignee_id and l.kind = 'award' and l.ref_type in ('assignment','task_help')
        and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start, v_today - 6);
      v_coins := greatest(0, least(greatest(2, a.weight), 8, 12 - v_extra_used));
    else
      v_coins := round(a.weight * v_mult);
    end if;
    if v_helper is not null then
      v_helper_coins := floor(v_coins * 0.4)::int;
      if not a.economy_daily and v_today >= v_start then
        select coalesce(sum(l.coins),0)::int into v_helper_extra_used
        from public.ledger l join public.assignments x on x.id = l.ref_id
        where l.member_id = v_helper and l.kind = 'award' and l.ref_type in ('assignment','task_help')
          and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start,v_today-6);
        v_helper_coins := greatest(0,least(v_helper_coins,12-v_helper_extra_used));
      end if;
      v_coins := v_coins - v_helper_coins;
    end if;
    v_xp := round(v_coins * v_age * public.combo_mult(v_streak));

    insert into public.streaks (member_id, current, best, last_day, updated_at)
    values (a.assignee_id, v_streak, v_streak, v_today, now())
    on conflict (member_id) do update
      set current = v_streak,
          best = greatest(public.streaks.best, v_streak),
          last_day = v_today,
          updated_at = now();
  end if;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (a.family_id, a.assignee_id, v_coins, v_xp, 'award', 'assignment', a.id,
          a.title, 'assign:' || a.id::text, p_by)
  on conflict (idempotency_key) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 and (v_coins <> 0 or v_xp <> 0) then
    update public.members
      set coins = coins + v_coins, xp_total = xp_total + v_xp
    where id = a.assignee_id;
  end if;

  if v_inserted > 0 and v_helper_coins > 0 then
    insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
    values (a.family_id, v_helper, v_helper_coins, 0, 'award', 'task_help', a.id,
      'Помощь: ' || a.title, 'help-award:' || a.id::text, p_by);
    update public.members set coins = coins + v_helper_coins where id = v_helper;
  end if;

  update public.assignments
    set status = 'approved',
        decided_at = now(),
        decided_by = p_by,
        coins_awarded = v_coins,
        xp_awarded = v_xp
  where id = a.id;

  perform public.push_feed(
    a.family_id,
    case when p_late then 'task_late' else 'task_done' end,
    a.assignee_id, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category,
                       'coins', v_coins, 'xp', v_xp, 'late', p_late));

  perform public.check_achievements(a.assignee_id);
end;
$$;

create or replace function public.request_economy_help(p_assignment uuid,p_reason text,p_use_voucher boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_me uuid := public.current_member_id();
  v_voucher uuid;
  v_reason text := btrim(coalesce(p_reason,''));
begin
  if v_me is null then raise exception 'not_member'; end if;
  if char_length(v_reason) not between 1 and 500 or p_use_voucher is null then raise exception 'bad_help_reason'; end if;
  select * into a from public.assignments where id = p_assignment and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.assignee_id is distinct from v_me then raise exception 'forbidden'; end if;
  if a.personal_work_mode = 'together' then raise exception 'team_uses_participation'; end if;
  if a.status not in ('pending','rejected') then raise exception 'not_pending'; end if;
  if not exists (select 1 from public.family_economy e join public.families f on f.id = e.family_id
    where e.family_id = a.family_id and e.starts_on <= (now() at time zone f.timezone)::date)
  then raise exception 'reward_period_locked'; end if;
  if exists (select 1 from public.economy_help where assignment_id = p_assignment) then
    raise exception 'help_already_open';
  end if;
  if p_use_voucher then
    select id into v_voucher from public.redemptions where member_id = v_me and reward_special = 'help'
      and used_at is null and status in ('pending','approved','delivered') order by created_at,id limit 1;
    if not found then raise exception 'voucher_unavailable'; end if;
  end if;
  insert into public.economy_help (assignment_id,family_id,requester_id,reason,voucher_id)
  values (a.id,a.family_id,v_me,v_reason,v_voucher);
end;
$$;

create or replace function public.cancel_assignment(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.assignments;
  original public.ledger;
  cancellation public.assignment_cancellations;
  v_helper_award public.ledger;
  v_helper_balance integer;
  v_helper_reversed integer;
  v_actor uuid := public.current_member_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_balance integer;
  v_before integer := 0;
  v_reversed integer := 0;
  v_team_adjustments jsonb := '[]'::jsonb;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;

  select * into a from public.assignments
  where id = p_id and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;

  select * into cancellation from public.assignment_cancellations where assignment_id = p_id;
  if found then return to_jsonb(cancellation); end if;

  if char_length(v_reason) not between 1 and 500 then raise exception 'cancellation_reason_required'; end if;

  if a.personal_work_mode = 'together' then
    select result.awarded, result.reversed, result.details into v_before, v_reversed, v_team_adjustments
    from public.reverse_team_task_awards(a.id, a.family_id, v_actor) result;
  else
    select * into original from public.ledger
    where idempotency_key = 'assign:' || a.id::text and kind = 'award'
      and family_id = a.family_id and member_id = a.assignee_id;
    v_before := greatest(coalesce(original.coins, 0), 0);
    select * into v_helper_award from public.ledger
      where idempotency_key = 'help-award:' || a.id::text and family_id = a.family_id;
    perform id from public.members where id = a.assignee_id or id = v_helper_award.member_id order by id for update;
    if v_helper_award.id is not null then
      select coins into v_helper_balance from public.members where id = v_helper_award.member_id;
      v_helper_reversed := least(v_helper_award.coins,v_helper_balance);
      insert into public.ledger (family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
      values (a.family_id,v_helper_award.member_id,-v_helper_reversed,0,'adjust','task_help',a.id,
        'Отмена награды за помощь: ' || a.title,'cancel-help-award:' || a.id::text,v_actor);
      update public.members set coins = coins - v_helper_reversed where id = v_helper_award.member_id;
    end if;
    if a.assignee_id is not null then
      select coins into v_balance from public.members where id = a.assignee_id for update;
      v_reversed := least(v_before, v_balance);
      if v_reversed > 0 then
        insert into public.ledger (
          family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by
        )
        values (
          a.family_id, a.assignee_id, -v_reversed, 0, 'adjust', 'assignment', a.id,
          'Отмена задачи: ' || a.title, 'cancel:' || a.id::text, v_actor
        );

        update public.members set coins = coins - v_reversed
        where id = a.assignee_id returning coins into v_balance;
      end if;
    end if;
  end if;

  update public.assignments set status = 'cancelled', decided_at = now(), decided_by = v_actor
  where id = a.id;
  insert into public.assignment_cancellations (
    assignment_id, family_id, member_id, cancelled_by, title, reason,
    award_entry_id, coins_awarded, coins_reversed, balance_after, participant_adjustments
  )
  values (
    a.id, a.family_id, case when a.personal_work_mode = 'together' then null else a.assignee_id end,
    v_actor, a.title, v_reason,
    original.id, v_before, v_reversed, v_balance, v_team_adjustments
  )
  returning * into cancellation;

  return to_jsonb(cancellation);
end;
$$;

create or replace function public.my_today(p_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  f record;
  v_day date;
  v_result jsonb;
  v_can_edit_unowned boolean;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1;
  if not found then return '[]'::jsonb; end if;

  v_can_edit_unowned := public.can_cancel_tasks();
  select * into f from public.families where id = m.family_id;
  v_day := coalesce(p_date, (now() at time zone f.timezone)::date);

  select coalesce(
           jsonb_agg(to_jsonb(x) - 'sort_due'
                     order by x.sort_due nulls last, x.weight desc),
           '[]'::jsonb)
    into v_result
  from (
    select a.id, a.title, a.category, a.kind, a.weight, a.approval, a.status,
           a.due_at, a.due_date, a.coins_awarded, a.xp_awarded, a.source,
           a.submitted_at, a.decided_at, a.description, a.task_image, a.personal_work_mode,
           c.reason as cancellation_reason,
           case when a.status = 'rejected' then a.note end as review_reason,
           a.assignee_id, assignee.display_name as assignee_name, a.template_id is not null as fixed_day,
           a.economy_daily or coalesce(t.recurrence = 'daily', false) as keep_all_day,
           (a.status in ('pending', 'rejected') and
             (coalesce(a.created_by = m.id, false) or (a.created_by is null and v_can_edit_unowned))) as can_edit,
           (a.assignee_id is null and a.status = 'pending') as in_pool,
           (a.assignee_id = m.id) as mine,
           case when a.due_at is not null and now() > a.due_at and a.status = 'pending'
                then true else false end as overdue,
           coalesce(a.due_at, a.created_at) as sort_due
    from public.assignments a
    left join public.members assignee on assignee.id = a.assignee_id
    left join public.task_templates t on t.id = a.template_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = m.family_id
      and a.personal_work_mode is distinct from 'together'
      and (a.assignee_id = m.id or a.created_by = m.id or (a.assignee_id is null and a.status = 'pending')
        or (a.created_by is null and a.template_id is not null and v_can_edit_unowned
          and a.status in ('pending', 'rejected')))
      and a.status <> 'skipped'
      and (a.due_date = v_day
           or a.due_date is null
           or (a.due_date < v_day and a.status in ('pending', 'rejected', 'submitted')))
  ) x;

  return v_result;
end;
$$;

create or replace function public.my_planned_tasks()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.due_date, t.due_at nulls last, t.id), '[]'::jsonb)
  from (
    select a.id, a.title, a.category, a.description, a.task_image, a.personal_work_mode,
           a.due_date, a.due_at, a.status, a.assignee_id, a.template_id is not null as fixed_day,
           m.display_name as assignee_name,
           (a.status = 'pending' and coalesce(a.created_by = public.current_member_id(), false)) as can_edit,
           c.reason as cancellation_reason
    from public.assignments a
    join public.families f on f.id = a.family_id
    left join public.members m on m.id = a.assignee_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = public.current_family_id()
      and a.personal_work_mode is distinct from 'together'
      and (a.assignee_id = public.current_member_id() or a.created_by = public.current_member_id())
      and (a.personal_work_mode is not null or a.source = 'manual')
      and a.due_date > (now() at time zone f.timezone)::date
      and a.status in ('pending', 'cancelled')
  ) t;
$$;

-- Для ежедневных дел час в карточке служит ориентиром до конца семейного дня.
create or replace function public.economy_task_due(p_day date, p_due timestamptz, p_zone text)
returns timestamptz
language sql stable set search_path = public
as $$
  select coalesce((p_day + time '23:59:59.999999') at time zone p_zone, p_due);
$$;

create or replace function public.close_overdue()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_count int := 0;
  v_penalty int;
  v_coins int;
  v_inserted int;
begin
  for r in
    select a.id, a.family_id, a.assignee_id, a.title, a.weight, a.kind,
           coalesce((f.settings ->> 'fines_enabled')::boolean, false) as fines
    from public.assignments a
    join public.families f on f.id = a.family_id
    left join public.task_templates t on t.id = a.template_id
    where a.status = 'pending' and a.personal_work_mode is distinct from 'together'
      and case when a.economy_daily or t.recurrence = 'daily'
        then a.due_date < (now() at time zone f.timezone)::date
        else a.due_at < now()
      end
    for update of a skip locked
  loop
    -- Никто не взял задачу из общей очереди — убираем молча, виноватых нет.
    if r.assignee_id is null then
      update public.assignments
        set status = 'skipped', decided_at = now()
      where id = r.id;
      v_count := v_count + 1;
      continue;
    end if;

    -- Долг не «просрочивается»: закрываем молча, без штрафа и без записи в ленте.
    if r.kind = 'duty' or r.weight = 0 then
      update public.assignments
        set status = 'skipped', decided_at = now()
      where id = r.id;
      v_count := v_count + 1;
      continue;
    end if;

    update public.assignments
      set status = 'missed', decided_at = now()
    where id = r.id;

    perform public.push_feed(r.family_id, 'task_missed', r.assignee_id, r.assignee_id,
      jsonb_build_object('assignment', r.id, 'title', r.title));

    if r.fines and r.weight > 0 then
      v_penalty := round(r.weight * 0.2)::int;
      select coins into v_coins from public.members where id = r.assignee_id;
      v_penalty := least(v_penalty, coalesce(v_coins, 0));

      if v_penalty > 0 then
        insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                                   note, idempotency_key)
        values (r.family_id, r.assignee_id, -v_penalty, 0, 'penalty', 'assignment', r.id,
                r.title, 'penalty:' || r.id::text)
        on conflict (idempotency_key) do nothing;
        get diagnostics v_inserted = row_count;
        if v_inserted > 0 then
          update public.members set coins = coins - v_penalty where id = r.assignee_id;
        end if;
      end if;
    end if;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- Возвращаем в сегодняшний маршрут экземпляры, которые успел автоматически закрыть старый планировщик.
update public.assignments a set status = 'pending', decided_at = null
from public.families f
where a.family_id = f.id and a.economy_daily
  and a.due_date = (now() at time zone f.timezone)::date
  and a.due_at < now() and a.status in ('skipped', 'missed') and a.decided_by is null
  and not exists (select 1 from public.ledger l
    where l.family_id = a.family_id and l.ref_id = a.id and l.kind = 'penalty');

-- Личное дело без награды проверяет владелец семьи.
create or replace function public.approve_assignment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_me uuid := public.current_member_id();
  v_late boolean;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.personal_work_mode in ('self', 'help') then
    if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
    if a.status <> 'submitted' then raise exception 'not_awaiting'; end if;
  elsif a.status not in ('submitted', 'pending') then raise exception 'not_awaiting'; end if;

  v_late := a.due_at is not null and coalesce(a.submitted_at, now()) > a.due_at;
  perform public.award_internal(p_id, v_me, v_late);

  return (select jsonb_build_object('id', x.id, 'status', x.status,
                                    'coins', x.coins_awarded, 'xp', x.xp_awarded)
          from public.assignments x where x.id = p_id);
end;
$$;

create or replace function public.reject_assignment(p_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select * into a from public.assignments where id = p_id for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.family_id <> public.current_family_id() then raise exception 'forbidden'; end if;
  if a.personal_work_mode in ('self', 'help') and not public.can_cancel_tasks()
    then raise exception 'forbidden'; end if;
  if a.status <> 'submitted' then raise exception 'not_submitted'; end if;
  if char_length(p_reason) > 500 then raise exception 'review_reason_too_long'; end if;

  update public.assignments
    set status = 'rejected', decided_at = now(), decided_by = public.current_member_id(),
        note = coalesce(p_reason, note)
  where id = p_id;

  perform public.push_feed(a.family_id, 'task_rejected', public.current_member_id(), a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'reason', coalesce(p_reason, '')));

  return jsonb_build_object('id', p_id, 'status', 'rejected');
end;
$$;

create or replace function public.admin_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_today date;
  v_submitted jsonb;
  v_today_tasks jsonb;
  v_members jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select (now() at time zone f.timezone)::date into v_today
  from public.families f where f.id = v_family;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.submitted_at), '[]'::jsonb)
    into v_submitted
  from (
    select a.id, a.title, a.category, a.weight, a.status, a.due_at, a.submitted_at, a.personal_work_mode, a.task_image, a.description,
           m.display_name as assignee_name, m.emoji as assignee_emoji, m.color as assignee_color,
           false as in_pool
    from public.assignments a
    join public.members m on m.id = a.assignee_id
    where a.family_id = v_family and a.status = 'submitted'
      and (a.personal_work_mode is null or a.personal_work_mode = 'together' or public.can_cancel_tasks())
  ) x;

  select coalesce(jsonb_agg(to_jsonb(y) order by y.in_pool desc, y.due_at nulls last), '[]'::jsonb)
    into v_today_tasks
  from (
    select a.id, a.title, a.category, a.weight, a.status, a.due_at, a.approval,
           m.display_name as assignee_name, coalesce(m.emoji, '📥') as assignee_emoji,
           (a.assignee_id is null) as in_pool
    from public.assignments a
    left join public.members m on m.id = a.assignee_id
    where a.family_id = v_family and a.due_date = v_today
  ) y;

  select coalesce(jsonb_agg(to_jsonb(z) order by z.display_name), '[]'::jsonb)
    into v_members
  from (
    select m.id, m.login, m.display_name, m.emoji, m.color, m.avatar_url, m.role, m.birth_date,
           m.coins, m.xp_total, m.user_id is not null as has_account,
           case when m.birth_date is null then null
                else extract(year from age(m.birth_date))::int end as age
    from public.members m
    where m.family_id = v_family and m.deleted_at is null
  ) z;

  return jsonb_build_object(
    'date', v_today,
    'submitted', v_submitted,
    'today', v_today_tasks,
    'members', v_members
  );
end;
$$;

update public.assignments set approval = 'review'
where personal_work_mode in ('self', 'help') and status in ('pending','rejected');

create or replace function public.set_together_reward(p_id uuid, p_weight integer)
returns void
language plpgsql security definer set search_path = public
as $$
declare a public.assignments;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  if p_weight is null or p_weight not between 0 and 200 then raise exception 'invalid_personal_task'; end if;
  select * into a from public.assignments where id = p_id and family_id = public.current_family_id()
    and personal_work_mode = 'together' for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if p_weight = a.weight then return; end if;
  if exists (select 1 from public.task_participants where assignment_id = a.id and finished_at is not null)
  then raise exception 'team_reward_locked'; end if;
  update public.assignments set weight = p_weight, kind = case when p_weight > 0 then 'quest' else 'duty' end
    where id = a.id;
end;
$$;
revoke all on function public.set_together_reward(uuid,integer) from public, anon;
grant execute on function public.set_together_reward(uuid,integer) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0016_password_access.sql
-- ═══════════════════════════════════════════════════════════════

-- Вызывать может только серверный шлюз после проверки сессии в Supabase Auth.
create or replace function public.admin_password_target(p_actor uuid, p_member uuid)
returns uuid
language plpgsql stable security definer set search_path = public
as $$
declare
  v_owner uuid;
  v_family uuid;
  v_target uuid;
begin
  select m.id, m.family_id into v_owner, v_family
  from public.members m join public.family_task_owners o on o.member_id = m.id and o.family_id = m.family_id
  where m.user_id = p_actor and m.role = 'admin' and m.deleted_at is null;
  if not found or p_member = v_owner then raise exception 'forbidden'; end if;

  select user_id into v_target from public.members
  where id = p_member and family_id = v_family and deleted_at is null;
  if not found then raise exception 'forbidden'; end if;
  if v_target is null then raise exception 'account_not_active'; end if;
  return v_target;
end;
$$;

revoke all on function public.admin_password_target(uuid,uuid) from public, anon, authenticated;
grant execute on function public.admin_password_target(uuid,uuid) to service_role;


-- ═══════════════════════════════════════════════════════════════
-- 0017_team_credit.sql
-- ═══════════════════════════════════════════════════════════════

-- Назначенный участник теперь входит в состав команды, пока явно не выйдет.
alter table public.task_participants add column if not exists assigned_only boolean not null default false;

create or replace function public.sync_together_assignee()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if new.personal_work_mode is distinct from 'together' or new.status <> 'pending' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.assignee_id is not distinct from new.assignee_id then return new; end if;
    delete from public.task_participants
      where assignment_id = new.id and member_id = old.assignee_id and assigned_only and finished_at is null;
  end if;
  if new.assignee_id is not null then
    insert into public.task_participants (assignment_id,member_id,assigned_only)
    values(new.id,new.assignee_id,true) on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_together_assignee on public.assignments;
create trigger sync_together_assignee after insert or update of assignee_id on public.assignments
for each row execute function public.sync_together_assignee();

insert into public.task_participants (assignment_id,member_id,assigned_only)
select id, assignee_id, true from public.assignments
where personal_work_mode = 'together' and status = 'pending' and assignee_id is not null
on conflict do nothing;

-- Этот помощник используется под блокировкой дела и участника.
create or replace function public.credit_together_member(p_id uuid,p_member uuid,p_actor uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  m public.members;
  p public.task_participants;
  s public.streaks;
  v_day date;
  v_zone text;
  v_streak integer := 1;
  v_xp integer := 0;
begin
  select * into a from public.assignments where id = p_id;
  select * into p from public.task_participants where assignment_id = p_id and member_id = p_member and finished_at is not null;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  select * into m from public.members where id = p_member and family_id = a.family_id and deleted_at is null for update;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  select timezone into v_zone from public.families where id = a.family_id;
  v_day := (p.finished_at at time zone v_zone)::date;
  select * into s from public.streaks where member_id = m.id;
  if s.last_day = v_day then v_streak := greatest(s.current,1);
  elsif s.last_day = v_day - 1 then v_streak := s.current + 1;
  end if;
  if a.weight > 0 then
    v_xp := round(a.weight * public.age_coeff(m.birth_date) * public.combo_mult(v_streak));
  end if;
  insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
  values (a.family_id,m.id,a.weight,v_xp,'award','team_task',a.id,a.title,
    'team-award:' || a.id::text || ':' || m.id::text,p_actor)
  on conflict (idempotency_key) do nothing;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  if a.weight > 0 then
    update public.members set coins = coins + a.weight, xp_total = xp_total + v_xp where id = m.id;
    insert into public.streaks(member_id,current,best,last_day,updated_at)
    values (m.id,v_streak,v_streak,v_day,now())
    on conflict (member_id) do update set current=excluded.current,
      best=greatest(public.streaks.best,excluded.best),last_day=excluded.last_day,updated_at=excluded.updated_at
    where public.streaks.last_day is null or public.streaks.last_day <= excluded.last_day;
  end if;
  perform public.push_feed(a.family_id,'task_done',m.id,m.id,
    jsonb_build_object('assignment',a.id,'title',a.title,'category',a.category,
      'coins',a.weight,'xp',v_xp,'together',true));
  perform public.check_achievements(m.id);
  return jsonb_build_object('coins',a.weight,'xp',v_xp);
end;
$$;

create or replace function public.finish_together_task(p_id uuid,p_by uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_member uuid;
  v_award jsonb;
  v_coins integer := 0;
  v_xp integer := 0;
begin
  select * into a from public.assignments where id = p_id for update;
  if a.personal_work_mode is distinct from 'together' or a.status <> 'pending' then return; end if;
  if not exists (select 1 from public.task_participants where assignment_id = p_id)
    or exists (select 1 from public.task_participants where assignment_id = p_id and finished_at is null)
  then return; end if;

  update public.assignments set status='approved',decided_at=now(),decided_by=p_by where id=p_id;
  for v_member in select member_id from public.task_participants where assignment_id=p_id order by member_id
  loop
    v_award := public.credit_together_member(p_id,v_member,p_by);
    v_coins := v_coins + (v_award->>'coins')::int;
    v_xp := v_xp + (v_award->>'xp')::int;
  end loop;
  update public.assignments set coins_awarded=v_coins,xp_awarded=v_xp where id=p_id;
end;
$$;

create or replace function public.record_together_completion(p_id uuid,p_member uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  award jsonb;
  v_actor uuid := public.current_member_id();
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  select * into a from public.assignments
    where id=p_id and family_id=public.current_family_id() and personal_work_mode='together' for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status not in ('pending','approved') then raise exception 'not_pending'; end if;
  if a.status = 'pending' and a.due_date > (
    select (now() at time zone timezone)::date from public.families where id = a.family_id
  ) then raise exception 'task_future'; end if;
  if not exists (select 1 from public.members where id=p_member and family_id=a.family_id and deleted_at is null)
  then raise exception 'invalid_task_assignee'; end if;

  insert into public.task_participants(assignment_id,member_id,finished_at)
  values (p_id,p_member,coalesce(a.decided_at,now()))
  on conflict(assignment_id,member_id) do update
    set finished_at=coalesce(public.task_participants.finished_at,excluded.finished_at),assigned_only=false;
  if a.status = 'approved' then
    award := public.credit_together_member(p_id,p_member,v_actor);
    update public.assignments set coins_awarded=coins_awarded+(award->>'coins')::int,
      xp_awarded=xp_awarded+(award->>'xp')::int where id=p_id;
  else
    perform public.finish_together_task(p_id,v_actor);
  end if;
  return (select jsonb_build_object('status',status,'coins',coalesce((award->>'coins')::int,0),
    'xp',coalesce((award->>'xp')::int,0)) from public.assignments where id=p_id);
end;
$$;

revoke all on function public.sync_together_assignee(),public.credit_together_member(uuid,uuid,uuid),
  public.record_together_completion(uuid,uuid) from public, anon, authenticated;
grant execute on function public.record_together_completion(uuid,uuid) to authenticated;

create or replace function public.change_team_participation(p_id uuid, p_action text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_me uuid := public.current_member_id();
  v_finished_at timestamptz;
  v_coins integer;
  v_xp integer;
begin
  if v_me is null then raise exception 'not_member'; end if;
  select * into a from public.assignments
    where id = p_id and family_id = public.current_family_id()
      and personal_work_mode = 'together' for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if p_action is null or p_action not in ('join', 'finish', 'leave') then raise exception 'invalid_team_action'; end if;

  select finished_at into v_finished_at from public.task_participants where assignment_id = a.id and member_id = v_me;
  if a.status = 'approved' and p_action = 'finish' and v_finished_at is not null then
    select coins, xp into v_coins, v_xp from public.ledger
      where idempotency_key = 'team-award:' || a.id::text || ':' || v_me::text;
    return jsonb_build_object('id', a.id, 'status', a.status, 'coins', coalesce(v_coins, 0), 'xp', coalesce(v_xp, 0));
  end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if p_action = 'join' then
    insert into public.task_participants(assignment_id, member_id) values (a.id, v_me) on conflict (assignment_id,member_id) do update set assigned_only=false;
    return jsonb_build_object('id', a.id, 'status', a.status, 'mine', true);
  elsif p_action = 'leave' then
    if v_finished_at is not null then raise exception 'team_part_already_done'; end if;
    delete from public.task_participants where assignment_id = a.id and member_id = v_me;
    update public.assignments set assignee_id=null where id=a.id and assignee_id=v_me;
  else
    if a.due_date > (select (now() at time zone timezone)::date from public.families where id = a.family_id)
    then raise exception 'task_future'; end if;
    update public.task_participants set finished_at = coalesce(finished_at, now())
      where assignment_id = a.id and member_id = v_me;
    if not found then raise exception 'team_join_first'; end if;
  end if;

  perform public.finish_together_task(a.id, v_me);
  select status into a.status from public.assignments where id = a.id;
  select coins, xp into v_coins, v_xp from public.ledger
    where idempotency_key = 'team-award:' || a.id::text || ':' || v_me::text;
  return jsonb_build_object('id', a.id, 'status', a.status, 'coins', coalesce(v_coins, 0), 'xp', coalesce(v_xp, 0));
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0018_levels_profiles.sql
-- ═══════════════════════════════════════════════════════════════

alter table public.levels add column if not exists reward_label text;

update public.levels set reward_label = case idx
  when 5 then 'Знак и медная рамка'
  when 10 then 'Знак и нефритовая рамка'
  else 'Знак уровня' end;

insert into public.levels(idx,name,xp_threshold,reward_label) values
(13,'Искатель троп',6200,'Знак уровня'),
(14,'Картограф',7500,'Знак уровня'),
(15,'Проводник',9000,'Знак и сапфировая рамка'),
(16,'Хранитель лагеря',10700,'Знак уровня'),
(17,'Следопыт',12600,'Знак уровня'),
(18,'Мастер маршрутов',14700,'Знак уровня'),
(19,'Северный проводник',17000,'Знак уровня'),
(20,'Смотритель маяка',19500,'Знак и серебряная рамка'),
(21,'Звездочёт',22200,'Знак уровня'),
(22,'Капитан экспедиции',25100,'Знак уровня'),
(23,'Хранитель горизонта',28200,'Знак уровня'),
(24,'Покоритель вершин',31600,'Знак уровня'),
(25,'Легенда экспедиции',35200,'Знак и золотая рамка')
on conflict (idx) do update set name=excluded.name,xp_threshold=excluded.xp_threshold,reward_label=excluded.reward_label;

create table if not exists public.profile_likes (
  author_id uuid not null references public.members(id) on delete cascade,
  target_id uuid not null references public.members(id) on delete cascade,
  primary key (author_id,target_id),
  check (author_id <> target_id)
);
create table if not exists public.profile_wishes (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.members(id) on delete cascade,
  target_id uuid not null references public.members(id) on delete cascade,
  message text not null check (char_length(message) between 1 and 300),
  created_at timestamptz not null default now(),
  check (author_id <> target_id)
);
alter table public.profile_likes enable row level security;
alter table public.profile_wishes enable row level security;
revoke all on public.profile_likes,public.profile_wishes from public,anon,authenticated;
create index if not exists profile_likes_target on public.profile_likes(target_id);
create index if not exists profile_wishes_target on public.profile_wishes(target_id,created_at desc);

create or replace function public.family_profiles()
returns jsonb language sql stable security definer set search_path=public
as $$
  select coalesce(jsonb_agg(to_jsonb(p) order by p.display_name,p.login),'[]'::jsonb)
  from (
    select m.id,m.login,m.display_name,m.emoji,m.color,m.avatar_url,m.xp_total,
      (select idx from public.levels where xp_threshold <= m.xp_total order by xp_threshold desc limit 1) as level
    from public.members m where m.family_id=public.current_family_id() and m.deleted_at is null
  ) p;
$$;

create or replace function public.family_profile(p_login text)
returns jsonb language sql stable security definer set search_path=public
as $$
  select profile || jsonb_build_object(
    'likes',(select count(*) from public.profile_likes where target_id=m.id),
    'liked',exists(select from public.profile_likes where target_id=m.id and author_id=public.current_member_id()),
    'wishes',coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at desc) from (
      select w.id,w.message,w.created_at,a.display_name as author from public.profile_wishes w
      join public.members a on a.id=w.author_id and a.family_id=m.family_id and a.deleted_at is null
      where w.target_id=m.id order by w.created_at desc limit 50
    ) w),'[]'::jsonb),
    'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.finished_at desc) from (
      select a.id,a.title,coalesce(p.finished_at,a.decided_at,a.submitted_at,a.created_at) as finished_at,
        coalesce(l.coins,0) as coins,coalesce(l.xp,0) as xp
      from public.assignments a
      left join public.task_participants p on p.assignment_id=a.id and p.member_id=m.id
      left join lateral (
        select sum(coins) as coins,sum(xp) as xp from public.ledger
        where member_id=m.id and ref_id=a.id and ref_type in ('assignment','team_task') and kind='award'
      ) l on true
      where a.family_id=m.family_id and a.status='approved'
        and case when a.personal_work_mode='together' then p.finished_at is not null else a.assignee_id=m.id end
      order by finished_at desc limit 60
    ) h),'[]'::jsonb)
  )
  from jsonb_array_elements(public.family_profiles()) profile
  join public.members m on m.id=(profile->>'id')::uuid
  where m.login=p_login;
$$;

create or replace function public.profile_recipient(p_login text)
returns uuid language plpgsql stable security definer set search_path=public
as $$
declare v_recipient uuid;
begin
  select id into v_recipient from public.members where login=p_login and deleted_at is null
    and family_id=public.current_family_id() and id<>public.current_member_id();
  if v_recipient is null then raise exception 'invalid_recipient'; end if;
  return v_recipient;
end;
$$;

create or replace function public.set_profile_like(p_login text,p_on boolean)
returns void language plpgsql security definer set search_path=public
as $$
declare v_recipient uuid:=public.profile_recipient(p_login);
begin
  if p_on then
    insert into public.profile_likes values(public.current_member_id(),v_recipient) on conflict do nothing;
  else
    delete from public.profile_likes where author_id=public.current_member_id() and target_id=v_recipient;
  end if;
end;
$$;

create or replace function public.send_profile_wish(p_login text,p_message text)
returns void language plpgsql security definer set search_path=public
as $$
begin
  if coalesce(char_length(btrim(p_message)),0) not between 1 and 300 then raise exception 'invalid_wish'; end if;
  insert into public.profile_wishes(author_id,target_id,message)
  values(public.current_member_id(),public.profile_recipient(p_login),btrim(p_message));
end;
$$;

create or replace function public.gift_profile_coins(p_login text,p_coins integer,p_request uuid)
returns void language plpgsql security definer set search_path=public
as $$
declare
  v_me uuid:=public.current_member_id();
  v_family uuid:=public.current_family_id();
  v_target uuid:=public.profile_recipient(p_login);
  v_key text:='profile-gift:' || v_me::text || ':' || p_request::text;
  entry public.ledger;
begin
  if p_coins is null or p_coins <= 0 or p_request is null then raise exception 'invalid_coin_amount'; end if;
  perform id from public.members where id in (v_me,v_target) and deleted_at is null order by id for update;
  if (select count(*) from public.members where id in (v_me,v_target) and deleted_at is null) <> 2
  then raise exception 'invalid_recipient'; end if;
  select * into entry from public.ledger where idempotency_key=v_key || ':out';
  if found then
    if entry.coins <> -p_coins or entry.ref_id <> v_target then raise exception 'gift_request_conflict'; end if;
    return;
  end if;
  if (select coins from public.members where id=v_me) < p_coins then raise exception 'not_enough_coins'; end if;
  insert into public.ledger(family_id,member_id,coins,kind,ref_type,ref_id,note,idempotency_key,created_by)
  values
    (v_family,v_me,-p_coins,'adjust','profile_gift',v_target,'Подарок: монеты для ' || (select display_name from public.members where id=v_target),v_key || ':out',v_me),
    (v_family,v_target,p_coins,'adjust','profile_gift',v_me,'Подарок: монеты от ' || (select display_name from public.members where id=v_me),v_key || ':in',v_me);
  update public.members set coins=coins+case when id=v_me then -p_coins else p_coins end where id in (v_me,v_target);
end;
$$;

revoke all on function public.profile_recipient(text) from public,anon,authenticated;
revoke all on function public.family_profiles(),public.family_profile(text),public.set_profile_like(text,boolean),
public.send_profile_wish(text,text),public.gift_profile_coins(text,integer,uuid) from public,anon;
grant execute on function public.family_profiles(),public.family_profile(text),public.set_profile_like(text,boolean),
public.send_profile_wish(text,text),public.gift_profile_coins(text,integer,uuid) to authenticated;

create or replace function public.family_feed(p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_result jsonb;
begin
  if v_family is null then return '[]'::jsonb; end if;

  select coalesce(
           jsonb_agg(to_jsonb(x) order by x.created_at desc),
           '[]'::jsonb)
    into v_result
  from (
    select fe.id, fe.kind, fe.payload, fe.created_at,
           actor.display_name as actor_name,
           case when actor.deleted_at is null then actor.login end as actor_login,
           actor.emoji as actor_emoji,
           actor.color as actor_color,
           actor.avatar_url as actor_avatar_url,
           subject.display_name as subject_name,
           coalesce((
             select jsonb_agg(jsonb_build_object('emoji', r.emoji, 'member', r.member_id))
             from public.reactions r where r.feed_id = fe.id
           ), '[]'::jsonb) as reactions
    from public.feed fe
    left join public.members actor on actor.id = fe.actor_id
    left join public.members subject on subject.id = fe.subject_id
    where fe.family_id = v_family
    order by fe.created_at desc
    limit greatest(1, least(coalesce(p_limit, 30), 100))
  ) x;

  return v_result;
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0019_prize_gifts.sql
-- ═══════════════════════════════════════════════════════════════

alter table public.redemptions add column if not exists recipient_id uuid references public.members(id);
alter table public.redemptions add column if not exists gifted_at timestamptz;
create index if not exists redemptions_recipient on public.redemptions(recipient_id) where recipient_id is not null;

create or replace function public.gift_profile_prize(p_login text,p_prize uuid)
returns void language plpgsql security definer set search_path=public
as $$
declare
  v_target uuid:=public.profile_recipient(p_login);
  d public.redemptions;
  r public.rewards;
begin
  select redemption.* into d from public.redemptions redemption
    join public.rewards reward on reward.id=redemption.reward_id
    where redemption.id=p_prize and redemption.member_id=public.current_member_id()
      and reward.family_id=public.current_family_id()
    for update of redemption;
  if not found then raise exception 'gift_prize_unavailable'; end if;
  if d.recipient_id=v_target then return; end if;
  select * into r from public.rewards where id=d.reward_id;
  if d.recipient_id is not null or d.status not in ('pending','approved') or d.used_at is not null
    or coalesce(d.reward_special,'none') <> 'none' or coalesce(r.special,'none') <> 'none'
    or r.audience_member is not null
  then raise exception 'gift_prize_unavailable'; end if;
  update public.redemptions set recipient_id=v_target,gifted_at=now() where id=d.id;
end;
$$;
revoke all on function public.gift_profile_prize(text,uuid) from public,anon;
grant execute on function public.gift_profile_prize(text,uuid) to authenticated;

create or replace function public.my_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_me uuid := public.current_member_id();
  v_result jsonb;
  m public.members;
  v_today date;
  v_start date;
begin
  if v_family is null then return '{"rewards": [], "redemptions": []}'::jsonb; end if;

  select * into m from public.members where id = v_me;
  select (now() at time zone f.timezone)::date, e.starts_on into v_today,v_start
  from public.families f left join public.family_economy e on e.family_id = f.id where f.id = v_family;
  select jsonb_build_object(
    'starts_on',v_start,
    'periods',case when v_start is null then '[]'::jsonb else jsonb_build_array(
      public.reward_period_progress(v_me,'week'), public.reward_period_progress(v_me,'month'),
      public.reward_period_progress(v_me,'quarter'), public.reward_period_progress(v_me,'year')) end,
    'rewards', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.price_coins)
      from (
        select rw.id, rw.title, rw.description, rw.tier, rw.price_coins, rw.stock, rw.illustration, rw.period_type
        from public.rewards rw
        where rw.family_id = v_family and rw.active and public.period_reward_visible(rw,m,v_today)
          and (case when v_today >= v_start then rw.period_type is not null else rw.period_type is null end)
          and (rw.stock is null or rw.stock > 0)
      ) r), '[]'::jsonb),
    'redemptions', coalesce((
      select jsonb_agg(to_jsonb(rd) order by rd.created_at desc)
      from (
        select rp.id, rp.status, rp.coins_spent, rp.created_at, rp.period_type,
               rp.period_start, rp.reward_special, rp.used_at,
               rp.member_id=v_me and rp.recipient_id is null and rp.status in ('pending','approved')
                 and rp.used_at is null and coalesce(rp.reward_special,'none')='none' and coalesce(rw.special,'none')='none'
                 and rw.audience_member is null as can_gift,
               case when rp.recipient_id=v_me then 'in' when rp.recipient_id is not null then 'out' end as gift_direction,
               gift_member.display_name as gift_name,
               coalesce(rp.reward_title, rw.title) as title,
               coalesce(rp.reward_illustration, rw.illustration) as illustration
        from public.redemptions rp
        join public.rewards rw on rw.id = rp.reward_id
        left join public.members gift_member
          on gift_member.id=case when rp.recipient_id=v_me then rp.member_id else rp.recipient_id end
        where rp.member_id = v_me or rp.recipient_id = v_me
      ) rd), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

create or replace function public.admin_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'catalog', coalesce((select jsonb_agg(to_jsonb(r) order by r.title, r.id)
      from public.rewards r where r.family_id = v_family), '[]'::jsonb),
    'pending', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at)
      from (
        select d.id, d.created_at, d.coins_spent, coalesce(d.reward_title, r.title) as title, m.display_name, d.reward_special
        from public.redemptions d
        join public.rewards r on r.id = d.reward_id
        join public.members m on m.id = coalesce(d.recipient_id,d.member_id) and m.family_id = r.family_id
        where r.family_id = v_family and d.status in ('pending', 'approved')
          and d.reward_special is distinct from 'waiver'
          and (d.reward_special is distinct from 'help' or d.used_at is null)
      ) x), '[]'::jsonb)
  );
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0020_personal_reminders.sql
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.personal_reminders (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  due_at timestamptz not null,
  done_at timestamptz,
  queued_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.personal_reminders enable row level security;
revoke all on public.personal_reminders from public,anon,authenticated;
create index if not exists personal_reminders_member on public.personal_reminders(member_id,due_at);
create index if not exists personal_reminders_due on public.personal_reminders(due_at)
  where done_at is null and queued_at is null;

create or replace function public.my_reminders()
returns jsonb language sql stable security definer set search_path=public
as $$
  select jsonb_build_object(
    'timezone', f.timezone,
    'push_ready', exists(select from public.app_settings where key='push_function'
      and length(value->>'url')>0 and length(value->>'secret')>0 and length(value->>'jwt')>0)
      and exists(select from pg_extension where extname='pg_net'),
    'items',coalesce((select jsonb_agg(to_jsonb(r) order by (r.done_at is not null),r.due_at) from (
      select id,title,due_at,done_at from public.personal_reminders where member_id=m.id
      order by (done_at is not null),case when done_at is null then due_at end,done_at desc limit 100
    ) r),'[]'::jsonb))
  from public.members m join public.families f on f.id=m.family_id
  where m.id=public.current_member_id();
$$;

create or replace function public.add_personal_reminder(p_title text,p_date date,p_time time)
returns uuid language plpgsql security definer set search_path=public
as $$
declare
  v_me uuid:=public.current_member_id();
  v_due timestamptz;
  v_id uuid;
begin
  if v_me is null then raise exception 'not_member'; end if;
  if coalesce(char_length(btrim(p_title)),0) not between 1 and 120 then raise exception 'invalid_reminder_title'; end if;
  select (p_date+p_time) at time zone timezone into v_due from public.families where id=public.current_family_id();
  if v_due is null or v_due <= now() or not isfinite(v_due) then raise exception 'invalid_reminder_time'; end if;
  perform id from public.members where id=v_me for update;
  if (select count(*) from public.personal_reminders where member_id=v_me and done_at is null)>=100
  then raise exception 'too_many_reminders'; end if;
  insert into public.personal_reminders(member_id,title,due_at)
  values(v_me,btrim(p_title),v_due) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.update_personal_reminder(p_id uuid,p_remove boolean)
returns void language plpgsql security definer set search_path=public
as $$
begin
  if p_remove then
    delete from public.personal_reminders where id=p_id and member_id=public.current_member_id();
  else
    update public.personal_reminders set done_at=coalesce(done_at,now())
    where id=p_id and member_id=public.current_member_id();
  end if;
  if not found then raise exception 'reminder_not_found'; end if;
end;
$$;

create or replace function public.push_test_device(p_endpoint text)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  v_me uuid:=public.current_member_id();
  v_url text;
  v_secret text;
  v_jwt text;
begin
  if v_me is null or not exists(select from public.push_subscriptions where member_id=v_me and endpoint=p_endpoint)
  then raise exception 'push_device_not_registered'; end if;
  select value->>'url',value->>'secret',value->>'jwt' into v_url,v_secret,v_jwt from public.app_settings where key='push_function';
  if coalesce(v_url,'')='' or coalesce(v_secret,'')='' or coalesce(v_jwt,'')='' then return jsonb_build_object('error','Отправка уведомлений на сервере не настроена'); end if;
  delete from public.push_log where member_id=v_me and dedupe_key='test:' || md5(p_endpoint)
    and created_at<now()-interval '30 seconds';
  insert into public.push_log(member_id,dedupe_key) values(v_me,'test:' || md5(p_endpoint)) on conflict do nothing;
  if not found then return jsonb_build_object('error','Повтори через 30 секунд'); end if;
  perform net.http_post(url:=v_url,body:=jsonb_build_object('items',jsonb_build_array(jsonb_build_object(
      'member_id',v_me,'endpoint',p_endpoint,'title','FamilyQuest','body','Проверка уведомлений','url','./#/reminders'
    ))),headers:=jsonb_build_object('Content-Type','application/json','x-push-secret',v_secret,'Authorization','Bearer ' || v_jwt),timeout_milliseconds:=15000);
  return jsonb_build_object('queued',true);
exception when undefined_function or invalid_schema_name then
  return jsonb_build_object('error','Отправка уведомлений на сервере не настроена');
end;
$$;

revoke all on function public.my_reminders(),public.add_personal_reminder(text,date,time),
  public.update_personal_reminder(uuid,boolean),public.push_test_device(text) from public,anon;
grant execute on function public.my_reminders(),public.add_personal_reminder(text,date,time),
  public.update_personal_reminder(uuid,boolean),public.push_test_device(text) to authenticated;

create or replace function public.push_tick()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
  v_jwt text;
  v_tz text;
  v_items jsonb := '[]'::jsonb;
  v_cleaned int := 0;
  v_reminders jsonb;
begin
  select value ->> 'url', value ->> 'secret', value ->> 'jwt'
    into v_url, v_secret, v_jwt
  from public.app_settings where key = 'push_function';

  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' or coalesce(v_jwt, '') = '' then
    return jsonb_build_object('skipped', true, 'reason', 'push_function не настроен');
  end if;

  select timezone into v_tz from public.families order by created_at limit 1;
  v_tz := coalesce(v_tz, 'Europe/Moscow');

  with candidates as (
    select a.id, a.assignee_id, a.title, a.due_at
    from public.assignments a
    where a.status = 'pending'
      and a.assignee_id is not null
      and a.due_at is not null
      and a.due_at between now() and now() + interval '60 minutes'
      and not exists (
        select 1 from public.push_log l
        where l.member_id = a.assignee_id
          and l.dedupe_key = 'due:' || a.id::text
      )
  ), logged as (
    insert into public.push_log (member_id, dedupe_key)
    select c.assignee_id, 'due:' || c.id::text from candidates c
    on conflict do nothing
    returning member_id, dedupe_key
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'member_id', c.assignee_id,
           'title', 'Скоро дедлайн',
           'body', c.title || ' — до ' || to_char(c.due_at at time zone v_tz, 'HH24:MI'),
           'url', './#/today'
         )), '[]'::jsonb)
    into v_items
  from candidates c
  join logged l on l.dedupe_key = 'due:' || c.id::text;

  with due as (
    select r.id from public.personal_reminders r join public.members m on m.id=r.member_id
    where r.done_at is null and r.queued_at is null
      and r.due_at <= now() and r.due_at > now()-interval '1 day'
      and m.deleted_at is null
      and exists(select from public.push_subscriptions where member_id=r.member_id)
    order by r.due_at limit 100 for update of r skip locked
  ), queued as (
    update public.personal_reminders r set queued_at=now() from due where r.id=due.id
    returning r.member_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('member_id',member_id,'title','FamilyQuest',
    'body','Пора посмотреть личное напоминание','url','./#/reminders')),'[]'::jsonb)
  into v_reminders from (select distinct member_id from queued) members;
  v_items := v_items || v_reminders;

  delete from public.push_log where created_at < now() - interval '14 days';
  get diagnostics v_cleaned = row_count;

  if v_items = '[]'::jsonb then
    return jsonb_build_object('sent', 0, 'cleaned', v_cleaned);
  end if;

  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('items', v_items),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-secret', v_secret,
      'Authorization', 'Bearer ' || v_jwt
    ),
    timeout_milliseconds := 15000
  );

  return jsonb_build_object('sent', jsonb_array_length(v_items), 'cleaned', v_cleaned);
exception
  when undefined_function then
    return jsonb_build_object('error', 'pg_net не включён');
  when others then
    return jsonb_build_object('error', sqlerrm);
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0021_team_achievements.sql
-- ═══════════════════════════════════════════════════════════════

-- Совместное дело даёт прогресс значков тем, кто завершил свою часть.
create or replace function public.check_achievements(p_member uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_family uuid;
  v_tz text;
  v_total int := 0;
  v_trash int := 0;
  v_kitchen int := 0;
  v_clean int := 0;
  v_night int := 0;
  v_streak int := 0;
  v_before text[] := '{}';
  r record;
begin
  select m.family_id, f.timezone into v_family, v_tz
  from public.members m join public.families f on f.id = m.family_id
  where m.id = p_member;
  if v_family is null then return; end if;

  select count(*),
         count(*) filter (where a.category = 'мусор'),
         count(*) filter (where a.category = 'кухня'),
         count(*) filter (where a.category = 'уборка'),
         count(*) filter (where a.decided_at is not null
                            and extract(hour from (a.decided_at at time zone v_tz)) >= 23)
    into v_total, v_trash, v_kitchen, v_clean, v_night
  from public.assignments a
  where a.family_id = v_family and a.status = 'approved'
    and case when a.personal_work_mode = 'together' then
      exists (
        select 1 from public.task_participants p
        where p.assignment_id = a.id and p.member_id = p_member and p.finished_at is not null
      )
    else a.assignee_id = p_member end;

  select coalesce(s.current, 0) into v_streak from public.streaks s where s.member_id = p_member;
  v_streak := coalesce(v_streak, 0);

  select coalesce(array_agg(ma.code), '{}')
    into v_before
  from public.member_achievements ma
  where ma.member_id = p_member and ma.unlocked_at is not null;

  insert into public.member_achievements (member_id, code, progress, unlocked_at)
  values
    (p_member, 'first_task',  v_total,   case when v_total   >= 1  then now() end),
    (p_member, 'trash_lord',  v_trash,   case when v_trash   >= 25 then now() end),
    (p_member, 'iron_belly',  v_kitchen, case when v_kitchen >= 10 then now() end),
    (p_member, 'clean_hands', v_clean,   case when v_clean   >= 30 then now() end),
    (p_member, 'night_watch', v_night,   case when v_night   >= 1  then now() end),
    (p_member, 'streak_7',    v_streak,  case when v_streak  >= 7  then now() end),
    (p_member, 'streak_30',   v_streak,  case when v_streak  >= 30 then now() end)
  on conflict (member_id, code) do update
    set progress = greatest(public.member_achievements.progress, excluded.progress),
        unlocked_at = coalesce(public.member_achievements.unlocked_at, excluded.unlocked_at);

  for r in
    select ach.code, ach.title, ach.icon
    from public.member_achievements ma
    join public.achievements ach on ach.code = ma.code
    where ma.member_id = p_member
      and ma.unlocked_at is not null
      and not (ach.code = any (v_before))
  loop
    perform public.push_feed(v_family, 'achievement', p_member, p_member,
      jsonb_build_object('code', r.code, 'title', r.title, 'icon', r.icon));
  end loop;
end;
$$;

-- Восстановить значок за подтверждённое совместное дело без повторения начисления.
do $backfill$
declare
  v_member uuid;
begin
  for v_member in
    select distinct m.id
    from public.task_participants p
    join public.assignments a on a.id = p.assignment_id
    join public.members m on m.id = p.member_id and m.family_id = a.family_id
    where a.personal_work_mode = 'together' and a.status = 'approved'
      and p.finished_at is not null and m.deleted_at is null
      and not exists (
        select 1 from public.member_achievements ma
        where ma.member_id = m.id and ma.code = 'first_task' and ma.unlocked_at is not null
      )
  loop
    perform public.check_achievements(v_member);
  end loop;
end;
$backfill$;


-- ═══════════════════════════════════════════════════════════════
-- 0022_family_comparison_categories.sql
-- ═══════════════════════════════════════════════════════════════

-- Сравнение доступно участникам текущей семьи.
create or replace function public.family_comparison()
returns jsonb language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(result) order by result.xp_total desc,result.display_name,result.id),'[]'::jsonb)
  from (
    select m.id,m.login,m.display_name,m.emoji,m.color,m.avatar_url,m.coins,m.xp_total,
      (select idx from public.levels where xp_threshold<=m.xp_total order by xp_threshold desc limit 1) as level,
      (select count(*) from public.assignments a
        where a.family_id=m.family_id and a.status='approved'
          and case when a.personal_work_mode='together' then
            exists(select 1 from public.task_participants p
              where p.assignment_id=a.id and p.member_id=m.id and p.finished_at is not null)
          else a.assignee_id=m.id end
      ) as completed_tasks,
      coalesce((select s.current from public.streaks s where s.member_id=m.id),0) as streak,
      coalesce((select jsonb_agg(jsonb_build_object('code',a.code,'title',a.title,
        'icon',a.icon,'description',a.description,'unlocked_at',ma.unlocked_at)
        order by ma.unlocked_at,a.code)
        from public.member_achievements ma join public.achievements a on a.code=ma.code
        where ma.member_id=m.id and ma.unlocked_at is not null),'[]'::jsonb) as badges
    from public.members m
    where m.family_id=public.current_family_id() and m.deleted_at is null
  ) result;
$$;
revoke all on function public.family_comparison() from public,anon;
grant execute on function public.family_comparison() to authenticated;

create or replace function public.create_family_task(
  p_id uuid, p_title text, p_description text, p_category text, p_image text,
  p_mode text, p_date date, p_time time, p_assignee uuid, p_weight integer
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_zone text;
  v_today date;
  v_due_at timestamptz;
  v_existing public.assignments;
  v_title text := btrim(coalesce(p_title, ''));
  v_description text := nullif(btrim(p_description), '');
  v_id uuid;
begin
  if v_me is null or v_family is null then raise exception 'not_member'; end if;
  if p_id is null or char_length(v_title) not between 1 and 100
    or char_length(v_description) > 500 or p_date is null or not isfinite(p_date) or p_time = '24:00'::time
    or p_mode is null or p_mode not in ('self', 'together')
    or p_category is null or p_category not in
      ('дом', 'кухня', 'мусор', 'уборка', 'питомцы', 'развитие', 'семья', 'бюрократия', 'участок', 'магазин')
    or p_image is null or p_image not in
      ('home', 'dishes', 'cooking', 'cleaning', 'laundry', 'trash', 'pet', 'book', 'garden', 'family', 'paper', 'yard', 'shop')
    or p_weight is null or p_weight not between 0 and 200
  then raise exception 'invalid_personal_task'; end if;
  if p_weight > 0 and (p_mode <> 'together' or not public.can_cancel_tasks())
  then raise exception 'team_reward_owner_only'; end if;
  if p_assignee is not null and not exists (
    select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
  ) then raise exception 'invalid_task_assignee'; end if;

  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  v_due_at := (p_date + p_time) at time zone v_zone;
  if p_date >= v_today then
    insert into public.assignments (
      id, family_id, assignee_id, created_by, title, description, category,
      kind, weight, approval, source, due_date, due_at, task_image, personal_work_mode
    ) values (
      p_id, v_family, p_assignee, v_me, v_title, v_description, p_category,
      case when p_weight > 0 then 'quest' else 'duty' end, p_weight,
      case when p_mode = 'self' then 'review' else 'auto' end, 'manual',
      p_date, v_due_at, p_image, p_mode
    )
    on conflict (id) do nothing returning id into v_id;
    if found then return v_id; end if;
  end if;
  select * into v_existing from public.assignments
    where id = p_id and family_id = v_family and created_by = v_me;
  if found and v_existing.title = v_title and v_existing.description is not distinct from v_description
    and v_existing.category = p_category and v_existing.task_image = p_image
    and v_existing.personal_work_mode = p_mode and v_existing.due_date = p_date
    and v_existing.due_at is not distinct from v_due_at
    and v_existing.assignee_id is not distinct from p_assignee and v_existing.weight = p_weight
  then return v_existing.id; end if;
  if p_date < v_today then raise exception 'personal_task_past_date'; end if;
  raise exception 'personal_task_conflict';
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0023_priced_tasks_editing.sql
-- ═══════════════════════════════════════════════════════════════

create or replace function public.create_family_task(
  p_id uuid, p_title text, p_description text, p_category text, p_image text,
  p_mode text, p_date date, p_time time, p_assignee uuid, p_weight integer
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_zone text;
  v_today date;
  v_due_at timestamptz;
  v_existing public.assignments;
  v_title text := btrim(coalesce(p_title, ''));
  v_description text := nullif(btrim(p_description), '');
  v_id uuid;
begin
  if v_me is null or v_family is null then raise exception 'not_member'; end if;
  if p_id is null or char_length(v_title) not between 1 and 100
    or char_length(v_description) > 500 or p_date is null or not isfinite(p_date) or p_time = '24:00'::time
    or p_mode is null or p_mode not in ('self', 'together')
    or p_category is null or p_category not in
      ('дом', 'кухня', 'мусор', 'уборка', 'питомцы', 'развитие', 'семья', 'бюрократия', 'участок', 'магазин')
    or p_image is null or p_image not in
      ('home', 'dishes', 'cooking', 'cleaning', 'laundry', 'trash', 'pet', 'book', 'garden', 'family', 'paper', 'yard', 'shop')
    or p_weight is null or p_weight not between 1 and 200
  then raise exception 'invalid_personal_task'; end if;
  if p_weight <> 4 and not public.can_cancel_tasks()
  then raise exception 'task_reward_owner_only'; end if;
  if p_assignee is not null and not exists (
    select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
  ) then raise exception 'invalid_task_assignee'; end if;

  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  v_due_at := (p_date + p_time) at time zone v_zone;
  if p_date >= v_today then
    insert into public.assignments (
      id, family_id, assignee_id, created_by, title, description, category,
      kind, weight, approval, source, due_date, due_at, task_image, personal_work_mode
    ) values (
      p_id, v_family, p_assignee, v_me, v_title, v_description, p_category,
      case when p_weight > 0 then 'quest' else 'duty' end, p_weight,
      case when p_mode = 'self' then 'review' else 'auto' end, 'manual',
      p_date, v_due_at, p_image, p_mode
    )
    on conflict (id) do nothing returning id into v_id;
    if found then return v_id; end if;
  end if;
  select * into v_existing from public.assignments
    where id = p_id and family_id = v_family and created_by = v_me;
  if found and v_existing.title = v_title and v_existing.description is not distinct from v_description
    and v_existing.category = p_category and v_existing.task_image = p_image
    and v_existing.personal_work_mode = p_mode and v_existing.due_date = p_date
    and v_existing.due_at is not distinct from v_due_at
    and v_existing.assignee_id is not distinct from p_assignee and v_existing.weight = p_weight
  then return v_existing.id; end if;
  if p_date < v_today then raise exception 'personal_task_past_date'; end if;
  raise exception 'personal_task_conflict';
end;
$$;

create or replace function public.edit_family_task(
  p_id uuid, p_description text, p_date date, p_time time, p_assignee uuid, p_weight integer
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_zone text;
  v_today date;
  v_description text := nullif(btrim(p_description), '');
begin
  if v_me is null then raise exception 'not_member'; end if;
  select * into a from public.assignments where id = p_id and family_id = v_family for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if not (coalesce(a.created_by = v_me, false) or public.can_cancel_tasks())
  then raise exception 'forbidden'; end if;
  if a.status not in ('pending', 'rejected') and not (a.status='submitted' and public.can_cancel_tasks()) then raise exception 'not_pending'; end if;
  if char_length(v_description) > 500 or p_date is null or not isfinite(p_date) or p_time = '24:00'::time
    or (p_weight is not null and p_weight not between 1 and 200)
  then raise exception 'invalid_personal_task'; end if;
  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  if a.template_id is not null and p_date is distinct from a.due_date then raise exception 'template_task_date'; end if;
  if p_date < v_today and p_date is distinct from a.due_date then raise exception 'personal_task_past_date'; end if;
  if p_assignee is not null and not exists (
    select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
  ) then raise exception 'invalid_task_assignee'; end if;
  if a.status='submitted' and a.assignee_id is distinct from p_assignee
  then raise exception 'submitted_task_assignee_locked'; end if;
  if a.assignee_id is distinct from p_assignee and exists (
    select 1 from public.economy_help h where h.assignment_id = a.id and h.status in ('open', 'accepted')
  ) then raise exception 'help_already_open'; end if;
  if p_weight is not null and p_weight is distinct from a.weight then
    if not public.can_cancel_tasks()
    then raise exception 'task_reward_owner_only'; end if;
    if exists (select 1 from public.task_participants where assignment_id = a.id and finished_at is not null)
    then raise exception 'team_reward_locked'; end if;
  end if;
  if p_date is distinct from a.due_date and exists (
    select 1 from public.task_participants where assignment_id = a.id and finished_at is not null
  ) then raise exception 'team_date_locked'; end if;

  update public.assignments set description = v_description, due_date = p_date,
    due_at = (p_date + p_time) at time zone v_zone, assignee_id = p_assignee,
    weight = coalesce(p_weight, a.weight),
    kind = case when p_weight is null then a.kind when p_weight > 0 then 'quest' else 'duty' end,
    status = case when a.status = 'rejected' and a.assignee_id is distinct from p_assignee then 'pending' else a.status end
  where id = a.id;
end;
$$;

create or replace function public.create_personal_task(
  p_id uuid, p_title text, p_description text, p_category text,
  p_image text, p_mode text, p_date date, p_time time
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_zone text;
  v_today date;
  v_due_at timestamptz;
  v_existing public.assignments;
  v_title text := btrim(coalesce(p_title, ''));
  v_description text := nullif(btrim(p_description), '');
  v_id uuid;
begin
  if v_me is null or v_family is null then raise exception 'not_member'; end if;
  if p_id is null or char_length(v_title) not between 1 and 100
    or char_length(v_description) > 500 or p_date is null or not isfinite(p_date)
    or p_time = '24:00'::time
    or p_mode is null or p_mode not in ('self', 'help')
    or p_category is null or p_category not in
      ('дом', 'кухня', 'мусор', 'уборка', 'питомцы', 'развитие', 'семья', 'бюрократия', 'участок', 'магазин')
    or p_image is null or p_image not in
      ('home', 'dishes', 'cooking', 'cleaning', 'laundry', 'trash', 'pet', 'book', 'garden', 'family', 'paper', 'yard', 'shop')
  then raise exception 'invalid_personal_task'; end if;

  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  v_due_at := (p_date + p_time) at time zone v_zone;

  if p_date >= v_today then
    insert into public.assignments (
      id, family_id, assignee_id, created_by, title, description, category,
      kind, weight, approval, source, due_date, due_at, task_image, personal_work_mode
    ) values (
      p_id, v_family, v_me, v_me, v_title, v_description, p_category,
      'quest', 4, 'review', 'manual', p_date, v_due_at, p_image, p_mode
    )
    on conflict (id) do nothing
    returning id into v_id;
    if found then return v_id; end if;
  end if;

  select * into v_existing from public.assignments
    where id = p_id and family_id = v_family and created_by = v_me and personal_work_mode is not null;
  if found and v_existing.title = v_title and v_existing.description is not distinct from v_description
    and v_existing.category = p_category and v_existing.task_image = p_image
    and v_existing.personal_work_mode = p_mode and v_existing.due_date = p_date
    and v_existing.due_at is not distinct from v_due_at
  then return v_existing.id; end if;
  if p_date < v_today then raise exception 'personal_task_past_date'; end if;
  raise exception 'personal_task_conflict';
end;
$$;

create or replace function public.set_together_reward(p_id uuid, p_weight integer)
returns void
language plpgsql security definer set search_path = public
as $$
declare a public.assignments;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  if p_weight is null or p_weight not between 1 and 200 then raise exception 'invalid_personal_task'; end if;
  select * into a from public.assignments where id = p_id and family_id = public.current_family_id()
    and personal_work_mode = 'together' for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if p_weight = a.weight then return; end if;
  if exists (select 1 from public.task_participants where assignment_id = a.id and finished_at is not null)
  then raise exception 'team_reward_locked'; end if;
  update public.assignments set weight = p_weight, kind = case when p_weight > 0 then 'quest' else 'duty' end
    where id = a.id;
end;
$$;

create or replace function public.task_edit_details(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public
as $$
declare a public.assignments;
begin
  select * into a from public.assignments where id=p_id and family_id=public.current_family_id();
  if not found then raise exception 'assignment_not_found'; end if;
  if not public.can_cancel_tasks() and a.created_by is distinct from public.current_member_id()
  then raise exception 'forbidden'; end if;
  return to_jsonb(a) || jsonb_build_object('fixed_day',a.template_id is not null);
end;
$$;

create or replace function public.update_family_task_details(
  p_id uuid,p_title text,p_description text,p_category text,p_image text,
  p_date date,p_time time,p_assignee uuid,p_weight integer
)
returns void language plpgsql security definer set search_path=public
as $$
declare
  a public.assignments;
  v_owner boolean:=public.can_cancel_tasks();
  v_zone text;
begin
  select * into a from public.assignments where id=p_id and family_id=public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if not v_owner and a.created_by is distinct from public.current_member_id() then raise exception 'forbidden'; end if;
  if coalesce(char_length(btrim(p_title)),0) not between 1 and 100
    or char_length(p_description)>500 or p_category not in
      ('дом','кухня','мусор','уборка','питомцы','развитие','семья','бюрократия','участок','магазин')
    or p_category is null or (p_image is not null and p_image not in
      ('home','dishes','cooking','cleaning','laundry','trash','pet','book','garden','family','paper','yard','shop'))
    or p_weight is null or (p_weight not between 1 and 200 and not (p_weight=a.weight and a.status not in ('pending','rejected','submitted')))
  then raise exception 'invalid_personal_task'; end if;
  if a.status in ('pending','rejected','submitted') then
    perform public.edit_family_task(p_id,p_description,p_date,p_time,p_assignee,
      case when p_weight is distinct from a.weight then p_weight end);
  else
    if not v_owner then raise exception 'forbidden'; end if;
    select timezone into v_zone from public.families where id=a.family_id;
    if p_date is distinct from a.due_date or
      ((p_date+p_time) at time zone v_zone) is distinct from a.due_at or
      p_assignee is distinct from a.assignee_id or p_weight is distinct from a.weight
    then raise exception 'completed_task_reward_locked'; end if;
  end if;
  update public.assignments set title=btrim(p_title),description=nullif(btrim(p_description),''),
    category=p_category,task_image=p_image where id=a.id;
end;
$$;

revoke all on function public.task_edit_details(uuid),
  public.update_family_task_details(uuid,text,text,text,text,date,time,uuid,integer) from public,anon;
grant execute on function public.task_edit_details(uuid),
  public.update_family_task_details(uuid,text,text,text,text,date,time,uuid,integer) to authenticated;

create or replace function public.create_oneoff_assignment(
  p_title text,
  p_assignee uuid,
  p_weight integer,
  p_category text,
  p_due_at timestamptz,
  p_approval text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_tz text;
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  if p_weight is null or p_weight not between 1 and 200 then raise exception 'task_reward_required'; end if;
  if p_assignee is not null and not exists(select 1 from public.members
    where id=p_assignee and family_id=v_family and deleted_at is null)
  then raise exception 'invalid_task_assignee'; end if;
  select timezone into v_tz from public.families where id = v_family;

  insert into public.assignments (family_id, title, category, assignee_id, created_by,
                                  kind, weight, approval, due_date, due_at, source)
  values (
    v_family,
    coalesce(nullif(btrim(p_title), ''), 'Задача'),
    coalesce(nullif(btrim(p_category), ''), 'дом'),
    p_assignee,
    public.current_member_id(),
    case when coalesce(p_weight, 0) <= 0 then 'duty' else 'quest' end,
    greatest(coalesce(p_weight, 0), 0),
    case when p_approval = 'review' then 'review' else 'auto' end,
    case when p_due_at is null then null
         else (p_due_at at time zone v_tz)::date end,
    p_due_at,
    'manual'
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.require_template_reward()
returns trigger language plpgsql set search_path=public
as $$
begin
  if auth.uid() is not null and (new.base_weight is null or new.base_weight<1)
  then raise exception 'task_reward_required'; end if;
  return new;
end;
$$;
drop trigger if exists require_template_reward on public.task_templates;
create trigger require_template_reward before insert or update of base_weight on public.task_templates
for each row execute function public.require_template_reward();
revoke all on function public.require_template_reward() from public,anon,authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0024_recurring_task_rewards.sql
-- ═══════════════════════════════════════════════════════════════

-- Будущие экземпляры прежних нулевых шаблонов тоже получают положительную оценку.
update public.task_templates
set base_weight=4,kind='quest',approval='review'
where base_weight=0;

drop trigger if exists require_template_reward on public.task_templates;
create trigger require_template_reward before insert or update of base_weight,active on public.task_templates
for each row execute function public.require_template_reward();


-- ═══════════════════════════════════════════════════════════════
-- 0025_family_push_delivery.sql
-- ═══════════════════════════════════════════════════════════════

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


-- ═══════════════════════════════════════════════════════════════
-- 0026_family_action_notifications.sql
-- ═══════════════════════════════════════════════════════════════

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


-- ═══════════════════════════════════════════════════════════════
-- 0027_push_sender_permissions.sql
-- ═══════════════════════════════════════════════════════════════

-- Серверный отправитель читает подписки и удаляет истёкшие токены.
-- Пользовательские роли по-прежнему работают через RPC.
grant select,delete on public.push_subscriptions to service_role;


-- ═══════════════════════════════════════════════════════════════
-- 0028_winter_camp.sql
-- ═══════════════════════════════════════════════════════════════

create or replace function public.reward_period_progress(p_member uuid, p_period text, p_current boolean)
returns jsonb
language plpgsql stable set search_path = public
as $$
declare
  m record;
  v_today date;
  v_from date;
  v_to date;
  v_ratio int;
  v_min int;
  v_slot boolean;
  v_stats record;
  v_consumed boolean;
begin
  select member.family_id, f.timezone, e.starts_on into m
  from public.members member join public.families f on f.id = member.family_id
  left join public.family_economy e on e.family_id = member.family_id
  where member.id = p_member and member.deleted_at is null;
  if not found or m.starts_on is null then return null; end if;

  v_today := (now() at time zone m.timezone)::date;
  case p_period
    when 'week' then
      v_to := date_trunc('week', v_today::timestamp)::date;
      v_from := v_to - 7; v_ratio := 80; v_min := 4;
    when 'month' then
      v_to := date_trunc('month', v_today::timestamp)::date;
      v_from := (v_to - interval '1 month')::date; v_ratio := 85; v_min := 12;
    when 'quarter' then
      v_to := date_trunc('quarter', v_today::timestamp)::date;
      v_from := (v_to - interval '3 months')::date; v_ratio := 90; v_min := 36;
    when 'year' then
      v_to := date_trunc('year', v_today::timestamp)::date;
      v_from := (v_to - interval '1 year')::date; v_ratio := 95; v_min := 120;
    else return null;
  end case;

  if p_current then
    v_from := v_to;
    v_to := case p_period
      when 'week' then v_from + 7
      when 'month' then (v_from + interval '1 month')::date
      when 'quarter' then (v_from + interval '3 months')::date
      when 'year' then (v_from + interval '1 year')::date
    end;
  end if;
  v_slot := v_from >= m.starts_on;
  select coalesce(sum(s.planned),0)::int as planned, coalesce(sum(s.done),0)::int as done,
    count(*) filter (where s.took_part)::int as personal_days,
    count(*) filter (where s.done * 2 >= s.planned)::int as half_days,
    coalesce(sum(s.waiting),0)::int as waiting
  into v_stats
  from (
    select a.due_date, count(*) as planned,
      count(*) filter (where result.done) as done,
      bool_or(result.done and (a.assignee_id = p_member or h.helper_id = p_member)) as took_part,
      count(*) filter (where a.status = 'submitted' and a.submitted_at <= result.deadline) as waiting
    from public.assignments a
    left join public.economy_help h on h.assignment_id = a.id and h.status = 'accepted'
    cross join lateral (
      select public.economy_task_due(a.due_date,a.due_at,m.timezone) as deadline,
        a.status = 'approved' and coalesce(a.submitted_at,a.decided_at) <=
          public.economy_task_due(a.due_date,a.due_at,m.timezone) as done
    ) result
    where v_slot and a.family_id = m.family_id and a.economy_daily and a.status <> 'cancelled'
      and a.due_date >= v_from and a.due_date < v_to
    group by a.due_date
  ) s;

  select exists (select 1 from public.redemptions
    where member_id = p_member and period_type = p_period and period_start = v_from)
  into v_consumed;

  return jsonb_build_object(
    'period',p_period,'start',v_from,'end',v_to-1,'planned',v_stats.planned,'done',v_stats.done,
    'personal_days',v_stats.personal_days,'required_days',v_min,'ratio',v_ratio,'half_days',v_stats.half_days,
    'waiting',v_stats.waiting,'previous_period',v_slot and not p_current,'used',v_consumed,
    'eligible',not p_current and v_slot and not v_consumed and v_stats.planned > 0
      and v_stats.done * 100 >= v_stats.planned * v_ratio and v_stats.personal_days >= v_min
      and (p_period <> 'week' or v_stats.half_days >= 5) and v_stats.waiting = 0
  );
end;
$$;

-- Keep redemption and catalog on the same rules as the live camp.
create or replace function public.reward_period_progress(p_member uuid, p_period text)
returns jsonb language sql stable set search_path = public
as $$ select public.reward_period_progress(p_member, p_period, false); $$;

revoke all on function public.reward_period_progress(uuid,text,boolean) from public, anon, authenticated;

create table if not exists public.member_reward_goals (
  member_id uuid primary key references public.members(id) on delete cascade,
  reward_id uuid not null references public.rewards(id) on delete cascade
);
alter table public.member_reward_goals enable row level security;
revoke all on table public.member_reward_goals from public, anon, authenticated;

create or replace function public.my_camp()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'goal_id', g.reward_id,
    'week', case when m.today >= m.starts_on
      and date_trunc('week', m.today::timestamp)::date >= m.starts_on
      then public.reward_period_progress(m.id, 'week', true) end
  )
  from (
    select member.id, (now() at time zone f.timezone)::date as today, e.starts_on
    from public.members member
    join public.families f on f.id = member.family_id
    left join public.family_economy e on e.family_id = f.id
    where member.id = public.current_member_id()
  ) m
  left join public.member_reward_goals g on g.member_id = m.id;
$$;

create or replace function public.set_my_reward_goal(p_reward uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_member uuid := public.current_member_id();
begin
  if v_member is null then raise exception 'Сначала войди в игру'; end if;
  if p_reward is null then
    delete from public.member_reward_goals where member_id = v_member;
  else
    if not exists (
      select 1 from jsonb_array_elements(public.my_rewards()->'rewards') as catalog(reward)
      where reward->>'id' = p_reward::text
    ) then raise exception 'Этот приз недоступен'; end if;
    insert into public.member_reward_goals(member_id,reward_id) values (v_member,p_reward)
    on conflict (member_id) do update set reward_id = excluded.reward_id;
  end if;
end;
$$;

revoke all on function public.my_camp(), public.set_my_reward_goal(uuid) from public, anon;
grant execute on function public.my_camp(), public.set_my_reward_goal(uuid) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0029_family_route_album.sql
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.family_route_votes (
  family_id uuid not null references public.families(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  theme text not null check (theme in ('winter', 'forest', 'space')),
  primary key (family_id, week_start, member_id)
);
alter table public.family_route_votes enable row level security;
revoke all on public.family_route_votes from public, anon, authenticated;

-- A fixed rotation keeps the ballot and historical tie breaks reproducible.
create or replace function public.family_route_options(p_week date)
returns text[] language sql immutable set search_path = public
as $$
  select case ((p_week - date '2026-11-30') / 7 % 3 + 3) % 3
    when 0 then array['winter','forest']
    when 1 then array['forest','space']
    else array['space','winter']
  end;
$$;

create or replace function public.family_route_theme(p_family uuid, p_week date)
returns text language sql stable set search_path = public
as $$
  select option.theme
  from unnest(public.family_route_options(p_week)) with ordinality as option(theme, display_order)
  left join public.family_route_votes v
    on v.family_id = p_family and v.week_start = p_week and v.theme = option.theme
  group by option.theme, option.display_order
  order by count(v.member_id) desc, option.display_order
  limit 1;
$$;

create or replace function public.my_route_ballot()
returns jsonb language sql stable security definer set search_path = public
as $$
  with me as (
    select m.id, m.family_id,
      date_trunc('week', now() at time zone f.timezone)::date as week_start
    from public.members m join public.families f on f.id = m.family_id
    where m.id = public.current_member_id()
  )
  select jsonb_build_object(
    'current_theme', public.family_route_theme(me.family_id, me.week_start),
    'week_start', me.week_start + 7,
    'my_vote', (select v.theme from public.family_route_votes v
      where v.family_id = me.family_id and v.week_start = me.week_start + 7 and v.member_id = me.id),
    'options', (
      select jsonb_agg(jsonb_build_object('theme', result.theme, 'votes', result.votes) order by result.display_order)
      from (
        select option.theme, option.display_order, count(v.member_id) as votes
        from unnest(public.family_route_options(me.week_start + 7)) with ordinality as option(theme, display_order)
        left join public.family_route_votes v on v.family_id = me.family_id
          and v.week_start = me.week_start + 7 and v.theme = option.theme
        group by option.theme, option.display_order
      ) result
    )
  )
  from me;
$$;

create or replace function public.vote_family_route(p_week date, p_theme text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_member uuid := public.current_member_id();
  v_family uuid;
  v_next date;
begin
  select m.family_id, date_trunc('week', clock_timestamp() at time zone f.timezone)::date + 7
    into v_family, v_next
  from public.members m join public.families f on f.id = m.family_id
  where m.id = v_member;
  if not found then raise exception 'Сначала войди в игру'; end if;
  if p_week is distinct from v_next then raise exception 'Голосование за эту неделю закрыто'; end if;
  if p_theme is null or not (p_theme = any(public.family_route_options(v_next))) then
    raise exception 'Этой темы нет в голосовании';
  end if;

  insert into public.family_route_votes(family_id, member_id, week_start, theme)
  values (v_family, v_member, v_next, p_theme)
  on conflict (family_id, week_start, member_id)
  do update set theme = excluded.theme;

  return public.my_route_ballot();
end;
$$;

-- The album is derived from approved tasks, including approvals made after Sunday.
create or replace function public.my_route_album()
returns jsonb language sql stable security definer set search_path = public
as $$
  with family as (
    select f.id, f.timezone, e.starts_on,
      date_trunc('week', now() at time zone f.timezone)::date as current_week
    from public.families f join public.family_economy e on e.family_id = f.id
    where f.id = public.current_family_id()
  ),
  scheduled as (
    select a.id, a.assignee_id, a.personal_work_mode, a.due_date,
      date_trunc('week', a.due_date::timestamp)::date as week_start,
      a.status = 'approved' and coalesce(a.submitted_at, a.decided_at) <= d.deadline as done,
      a.status = 'submitted' and a.submitted_at <= d.deadline as waiting
    from family f join public.assignments a on a.family_id = f.id
    cross join lateral (select public.economy_task_due(a.due_date, a.due_at, f.timezone) as deadline) d
    where a.economy_daily and a.status <> 'cancelled'
      and a.due_date >= f.starts_on and a.due_date < f.current_week
  ),
  daily as (
    select week_start, due_date, count(*) as planned, count(*) filter (where done) as done,
      count(*) filter (where waiting) as waiting
    from scheduled
    group by week_start, due_date
  ),
  postcards as (
    select week_start, sum(planned)::int as planned, sum(done)::int as done
    from daily
    where week_start >= (select starts_on from family)
    group by week_start
    having sum(done) * 100 >= sum(planned) * 80
      and count(*) filter (where done * 2 >= planned) >= 5
      and sum(waiting) = 0
  ),
  completed as (
    select s.* from scheduled s join postcards p using (week_start) where s.done
  ),
  credit as (
    select c.id, c.week_start, c.due_date, c.assignee_id as member_id
    from completed c where c.personal_work_mode is distinct from 'together'
    union
    select c.id, c.week_start, c.due_date, t.member_id
    from completed c join public.task_participants t on t.assignment_id = c.id
    where c.personal_work_mode = 'together' and t.finished_at is not null
    union
    select c.id, c.week_start, c.due_date, h.helper_id
    from completed c join public.economy_help h on h.assignment_id = c.id
    where h.status = 'accepted'
  ),
  contributions as (
    select week_start, member_id, count(*)::int as tasks, count(distinct due_date)::int as days
    from credit group by week_start, member_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'week_start', p.week_start, 'week_end', p.week_start + 6,
    'theme', public.family_route_theme(f.id, p.week_start), 'done', p.done, 'planned', p.planned,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', m.display_name, 'tasks', coalesce(c.tasks, 0), 'days', coalesce(c.days, 0)
      ) order by m.display_name, m.id)
      from public.members m
      left join contributions c on c.week_start = p.week_start and c.member_id = m.id
      where m.family_id = f.id
        and ((m.deleted_at is null and (m.created_at at time zone f.timezone)::date <= p.week_start + 6)
          or c.member_id is not null)
    ), '[]'::jsonb)
  ) order by p.week_start desc), '[]'::jsonb)
  from postcards p cross join family f;
$$;

revoke all on function public.family_route_options(date), public.family_route_theme(uuid,date)
  from public, anon, authenticated;
revoke all on function public.my_route_ballot(), public.vote_family_route(date,text), public.my_route_album()
  from public, anon;
grant execute on function public.my_route_ballot(), public.vote_family_route(date,text), public.my_route_album()
  to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0030_camp_quick_review.sql
-- ═══════════════════════════════════════════════════════════════

-- Одна формула расчёта для предпросмотра и фактического начисления.
create or replace function public.assignment_reward_quote(a public.assignments, p_late boolean, v_helper uuid)
returns table(assignee_coins integer, helper_coins integer)
language plpgsql stable set search_path = public
as $$
declare
  f public.families;
  v_today date;
  v_start date;
  v_mult numeric := 1.0;
  v_coins integer := 0;
  v_helper_coins integer := 0;
  v_extra_used integer := 0;
  v_helper_extra_used integer := 0;
begin
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  select starts_on into v_start from public.family_economy where family_id = a.family_id;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    v_mult := coalesce((f.settings ->> 'event_multiplier')::numeric, 1.0);
    if v_mult <= 0 then v_mult := 1.0; end if;
    if a.economy_daily then
      v_coins := a.weight;
    elsif v_today >= v_start then
      select coalesce(sum(l.coins), 0)::int into v_extra_used
      from public.ledger l join public.assignments x on x.id = l.ref_id
      where l.member_id = a.assignee_id and l.kind = 'award' and l.ref_type in ('assignment','task_help')
        and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start, v_today - 6);
      v_coins := greatest(0, least(greatest(2, a.weight), 8, 12 - v_extra_used));
    else
      v_coins := round(a.weight * v_mult);
    end if;
    if v_helper is not null then
      v_helper_coins := floor(v_coins * 0.4)::int;
      if not a.economy_daily and v_today >= v_start then
        select coalesce(sum(l.coins),0)::int into v_helper_extra_used
        from public.ledger l join public.assignments x on x.id = l.ref_id
        where l.member_id = v_helper and l.kind = 'award' and l.ref_type in ('assignment','task_help')
          and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start,v_today-6);
        v_helper_coins := greatest(0,least(v_helper_coins,12-v_helper_extra_used));
      end if;
      v_coins := v_coins - v_helper_coins;
    end if;
  end if;
  return query select v_coins, v_helper_coins;
end;
$$;

create or replace function public.award_internal(
  p_assignment uuid,
  p_by uuid,
  p_late boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.assignments;
  m record;
  f record;
  s record;
  v_coins int := 0;
  v_xp int := 0;
  v_age numeric := 1.0;
  v_streak int := 0;
  v_today date;
  v_inserted int := 0;
  v_helper uuid;
  v_helper_coins int := 0;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.personal_work_mode = 'together' then raise exception 'team_join_first'; end if;
  if a.status = 'approved' then return; end if;

  select helper_id into v_helper from public.economy_help
    where assignment_id = a.id and status = 'accepted';
  perform id from public.members where id = a.assignee_id or id = v_helper order by id for update;
  select * into m from public.members where id = a.assignee_id;
  if not found then raise exception 'member_not_found'; end if;
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;

  -- Долг (duty) и опоздание оплачиваются нулём баллов — по правилам игры.
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    select * into s from public.streaks where member_id = a.assignee_id;
    if found and s.last_day = v_today then
      v_streak := greatest(s.current, 1);
    elsif found and s.last_day = v_today - 1 then
      v_streak := s.current + 1;
    else
      v_streak := 1;
    end if;

    v_age := public.age_coeff(m.birth_date);
    select q.assignee_coins, q.helper_coins into v_coins, v_helper_coins
    from public.assignment_reward_quote(a, p_late, v_helper) q;
    v_xp := round(v_coins * v_age * public.combo_mult(v_streak));

    insert into public.streaks (member_id, current, best, last_day, updated_at)
    values (a.assignee_id, v_streak, v_streak, v_today, now())
    on conflict (member_id) do update
      set current = v_streak,
          best = greatest(public.streaks.best, v_streak),
          last_day = v_today,
          updated_at = now();
  end if;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (a.family_id, a.assignee_id, v_coins, v_xp, 'award', 'assignment', a.id,
          a.title, 'assign:' || a.id::text, p_by)
  on conflict (idempotency_key) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 and (v_coins <> 0 or v_xp <> 0) then
    update public.members
      set coins = coins + v_coins, xp_total = xp_total + v_xp
    where id = a.assignee_id;
  end if;

  if v_inserted > 0 and v_helper_coins > 0 then
    insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
    values (a.family_id, v_helper, v_helper_coins, 0, 'award', 'task_help', a.id,
      'Помощь: ' || a.title, 'help-award:' || a.id::text, p_by);
    update public.members set coins = coins + v_helper_coins where id = v_helper;
  end if;

  update public.assignments
    set status = 'approved',
        decided_at = now(),
        decided_by = p_by,
        coins_awarded = v_coins,
        xp_awarded = v_xp
  where id = a.id;

  perform public.push_feed(
    a.family_id,
    case when p_late then 'task_late' else 'task_done' end,
    a.assignee_id, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category,
                       'coins', v_coins, 'xp', v_xp, 'late', p_late));

  perform public.check_achievements(a.assignee_id);
end;
$$;

create or replace function public.camp_review_people(a public.assignments)
returns jsonb language sql stable set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'member_id', p.member_id, 'name', m.display_name, 'role', p.role, 'coins', p.coins
  ) order by p.sort), '[]'::jsonb)
  from (select helper_id from public.economy_help where assignment_id = a.id and status = 'accepted'
    union all select null::uuid where not exists (
      select 1 from public.economy_help where assignment_id = a.id and status = 'accepted'
    )) h
  cross join lateral public.assignment_reward_quote(a, a.due_at is not null
    and coalesce(a.submitted_at, now()) > a.due_at, h.helper_id) q
  cross join lateral (values
    (a.assignee_id, 'assignee', q.assignee_coins, 1),
    (h.helper_id, 'helper', q.helper_coins, 2)
  ) p(member_id, role, coins, sort)
  join public.members m on m.id = p.member_id and m.family_id = a.family_id;
$$;

create or replace function public.camp_review_queue()
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'title', a.title, 'description', a.description, 'task_image', a.task_image, 'submitted_at', a.submitted_at,
    'people', public.camp_review_people(a)
  ) order by a.submitted_at, a.id), '[]'::jsonb)
  from public.assignments a
  where a.family_id = public.current_family_id() and a.status = 'submitted'
    and a.personal_work_mode is distinct from 'together' and a.assignee_id is not null);
end;
$$;

create or replace function public.camp_review_assignment(
  p_id uuid, p_submitted timestamptz, p_people jsonb, p_reason text default null
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_people jsonb;
  v_result jsonb;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  select * into a from public.assignments where id = p_id and family_id = public.current_family_id() for update;
  if not found or a.status <> 'submitted' or a.submitted_at is distinct from p_submitted
    or a.personal_work_mode = 'together' or a.assignee_id is null then
    raise exception 'Дело уже изменилось. Проверь обновлённый список.';
  end if;

  if p_reason is not null then
    if btrim(p_reason) = '' then raise exception 'Напиши, что нужно поправить'; end if;
    return public.reject_assignment(p_id, btrim(p_reason));
  end if;

  perform id from public.members where id = a.assignee_id or id = (
    select helper_id from public.economy_help where assignment_id = a.id and status = 'accepted'
  ) order by id for update;
  v_people := public.camp_review_people(a);
  if p_people is distinct from v_people then
    raise exception 'Расчёт награды изменился. Проверь суммы и подтверди ещё раз.';
  end if;
  v_result := public.approve_assignment(p_id);
  return v_result || jsonb_build_object('people', v_people);
end;
$$;

revoke all on function public.assignment_reward_quote(public.assignments,boolean,uuid),
  public.camp_review_people(public.assignments), public.award_internal(uuid,uuid,boolean)
  from public, anon, authenticated;
revoke all on function public.camp_review_queue(), public.camp_review_assignment(uuid,timestamptz,jsonb,text)
  from public, anon;
grant execute on function public.camp_review_queue(), public.camp_review_assignment(uuid,timestamptz,jsonb,text)
  to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0031_family_push_preferences.sql
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.member_family_push_preferences (
  member_id uuid primary key references public.members(id) on delete cascade,
  mode text not null check (mode in ('all','important','digest'))
);

create table if not exists public.family_push_digest_events (
  member_id uuid not null references public.members(id) on delete cascade,
  send_after timestamptz not null,
  event_key text not null,
  category text not null check (category in ('task','help','reward','other')),
  primary key (member_id, send_after, event_key)
);
create index if not exists family_push_digest_due on public.family_push_digest_events(send_after);
alter table public.member_family_push_preferences enable row level security;
alter table public.family_push_digest_events enable row level security;
revoke all on public.member_family_push_preferences, public.family_push_digest_events
  from public, anon, authenticated;

alter table public.family_push_outbox add column if not exists important boolean not null default false;
alter table public.family_push_outbox add column if not exists digest boolean not null default false;
alter table public.family_push_outbox add column if not exists release_notice boolean not null default false;

create table if not exists public.family_push_releases (
  family_id uuid not null references public.families(id) on delete cascade,
  release_id text not null,
  announced_at timestamptz not null default now(),
  primary key (family_id, release_id)
);
alter table public.family_push_releases enable row level security;
revoke all on public.family_push_releases from public, anon, authenticated;

create or replace function public.my_family_push_mode()
returns text language sql stable security definer set search_path = public
as $$
  select coalesce((select mode from public.member_family_push_preferences
    where member_id = public.current_member_id()), 'all');
$$;

create or replace function public.set_my_family_push_mode(p_mode text)
returns text language plpgsql security definer set search_path = public
as $$
declare v_member uuid := public.current_member_id();
begin
  if v_member is null then raise exception 'Сначала войди в игру'; end if;
  if p_mode is null or p_mode not in ('all','important','digest') then
    raise exception 'Выбери один из трёх режимов уведомлений';
  end if;
  insert into public.member_family_push_preferences(member_id,mode)
  values(v_member,p_mode) on conflict(member_id) do update set mode=excluded.mode;
  if p_mode <> 'digest' then delete from public.family_push_digest_events where member_id=v_member; end if;
  update public.family_push_outbox set finished_at=now(),outcome='mode_changed'
    where member_id=v_member and finished_at is null and request_id is null and not release_notice and not (
      (p_mode='digest' and digest) or (p_mode='all' and not digest)
      or (p_mode='important' and not digest and important));
  return p_mode;
end;
$$;

create or replace function public.family_push_digest_time(p_at timestamptz, p_zone text)
returns timestamptz language sql stable set search_path = public
as $$
  select ((p_at at time zone p_zone)::date + time '20:00' +
    case when (p_at at time zone p_zone)::time >= time '20:00' then interval '1 day' else interval '0' end
  ) at time zone p_zone;
$$;

create or replace function public.queue_family_action(
  p_family uuid, p_actor uuid, p_key text, p_action text, p_url text, p_category text, p_important uuid[]
)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_name text;
  v_due timestamptz;
  v_key text := p_key || ':' || txid_current()::text;
  v_queued integer;
begin
  select m.display_name, public.family_push_digest_time(now(),f.timezone) into v_name,v_due
  from public.members m join public.families f on f.id=m.family_id
  where m.id=p_actor and m.family_id=p_family and m.deleted_at is null;
  if not found then return; end if;

  insert into public.family_push_digest_events(member_id,send_after,event_key,category)
  select m.id,v_due,v_key,p_category
  from public.member_family_push_preferences pref join public.members m on m.id=pref.member_id
  where m.family_id=p_family and m.deleted_at is null and pref.mode='digest'
  on conflict do nothing;

  insert into public.family_push_outbox(subscription_id,member_id,dedupe_key,title,body,url,important)
  select s.id,m.id,v_key,'FamilyQuest · ' || v_name,left(p_action,240),p_url,
    p_important is null or coalesce(m.id = any(p_important),false)
  from public.push_subscriptions s join public.members m on m.id=s.member_id
  left join public.member_family_push_preferences pref on pref.member_id=m.id
  where m.family_id=p_family and m.deleted_at is null and
    (coalesce(pref.mode,'all')='all' or (pref.mode='important' and
      (p_important is null or m.id=any(p_important))))
  on conflict(subscription_id,dedupe_key) do nothing;
  get diagnostics v_queued = row_count;
  if v_queued>0 then perform public.dispatch_family_push(); end if;
end;
$$;

-- Совместимость с проверочными вызовами и прежней сигнатурой.
create or replace function public.queue_family_action(
  p_family uuid,p_actor uuid,p_key text,p_action text,p_url text default './#/feed'
)
returns void language sql security definer set search_path = public
as $$
  select public.queue_family_action(p_family,p_actor,p_key,p_action,p_url,'other',array[]::uuid[]);
$$;

create or replace function public.enqueue_family_push_digests(p_at timestamptz default now())
returns integer language plpgsql security definer set search_path = public
as $$
declare v_queued integer;
begin
  -- Повторный запуск оставляет одну запись на устройство и окно сводки.
  if not pg_try_advisory_xact_lock(109698, 31) then return 0; end if;
  delete from public.family_push_digest_events where send_after < p_at - interval '7 days';
  with due as (
    delete from public.family_push_digest_events e
    using public.member_family_push_preferences pref, public.members m
    where e.member_id=m.id and m.id=pref.member_id and pref.mode='digest' and m.deleted_at is null
      and e.send_after<=p_at and exists (select 1 from public.push_subscriptions where member_id=m.id)
    returning e.member_id,e.send_after,e.category
  ), summary as (
    select member_id,max(send_after) as latest,count(*) as total,
      count(*) filter(where category='task') as tasks,
      count(*) filter(where category='help') as help,
      count(*) filter(where category='reward') as rewards,
      count(*) filter(where category='other') as other
    from due group by member_id
  )
  insert into public.family_push_outbox(subscription_id,member_id,dedupe_key,title,body,url,digest)
  select s.id,d.member_id,'digest:' || extract(epoch from d.latest)::bigint::text,
    'FamilyQuest · Сводка за день',
    concat_ws(' · ', 'Событий: ' || d.total,
      case when d.tasks>0 then 'Дела: ' || d.tasks end,
      case when d.help>0 then 'Помощь: ' || d.help end,
      case when d.rewards>0 then 'Призы: ' || d.rewards end,
      case when d.other>0 then 'Другое: ' || d.other end),
    './#/feed',true
  from summary d join public.push_subscriptions s on s.member_id=d.member_id
  on conflict(subscription_id,dedupe_key) do nothing;
  get diagnostics v_queued = row_count;
  return v_queued;
end;
$$;

-- Вызывается только после проверки опубликованной версии.
create or replace function public.announce_family_release(
  p_family uuid, p_release text, p_body text
)
returns integer language plpgsql security definer set search_path = public
as $$
declare v_queued integer;
begin
  if p_release is null or p_release !~ '^[a-z0-9][a-z0-9-]{0,79}$'
    or p_body is null or btrim(p_body)='' then
    raise exception 'Укажи название версии и текст объявления';
  end if;
  insert into public.family_push_releases(family_id,release_id) values(p_family,p_release)
  on conflict do nothing;
  if not found then return 0; end if;
  insert into public.family_push_outbox(subscription_id,member_id,dedupe_key,title,body,url,important,release_notice)
  select s.id,m.id,'release:' || p_release,'FamilyQuest · Что нового',left(btrim(p_body),240),'./#/whats-new',true,true
  from public.push_subscriptions s join public.members m on m.id=s.member_id
  where m.family_id=p_family and m.deleted_at is null
  on conflict do nothing;
  get diagnostics v_queued = row_count;
  if v_queued>0 then perform public.dispatch_family_push(); end if;
  return v_queued;
end;
$$;

revoke all on function public.family_push_digest_time(timestamptz,text),
  public.queue_family_action(uuid,uuid,text,text,text,text,uuid[]),
  public.queue_family_action(uuid,uuid,text,text,text),
  public.enqueue_family_push_digests(timestamptz), public.announce_family_release(uuid,text,text)
  from public,anon,authenticated;
revoke all on function public.my_family_push_mode(), public.set_my_family_push_mode(text) from public,anon;
grant execute on function public.my_family_push_mode(), public.set_my_family_push_mode(text) to authenticated;

do $schedule$
declare v_job bigint;
begin
  if exists(select from pg_extension where extname='pg_cron') then
    for v_job in select jobid from cron.job where jobname='fq-family-digest'
    loop perform cron.unschedule(v_job); end loop;
    perform cron.schedule('fq-family-digest','* * * * *','select public.enqueue_family_push_digests();');
  end if;
exception when others then raise notice 'Настройте fq-family-digest в pg_cron: %',sqlerrm;
end;
$schedule$;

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
    left join public.member_family_push_preferences pref on pref.member_id=m.id
    where o.finished_at is null and o.request_id is null and o.next_attempt_at<=now()
      and (o.release_notice or case coalesce(pref.mode,'all')
        when 'digest' then o.digest
        when 'important' then not o.digest and o.important
        else not o.digest end)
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
    case tg_table_name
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
    perform public.queue_family_action(v_family,v_actor,v_key,v_action,v_url,v_category,v_targets);
  end if;
  return null;
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0032_level_style.sql
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.level_style_catalog (
  code text primary key,
  kind text not null check (kind in ('camp','flag','frame')),
  level_idx integer not null references public.levels(idx),
  title text not null,
  unique (code,kind)
);

insert into public.level_style_catalog(code,kind,level_idx,title) values
  ('flag_first','flag',2,'Первая тропа'),
  ('camp_lantern','camp',3,'Тёплые фонари'),
  ('frame_copper','frame',5,'Медная рамка'),
  ('flag_pine','flag',7,'Сосновый дозор'),
  ('frame_jade','frame',10,'Нефритовая рамка'),
  ('camp_aurora','camp',12,'Северное сияние'),
  ('flag_compass','flag',14,'Компас картографа'),
  ('frame_sapphire','frame',15,'Сапфировая рамка'),
  ('frame_silver','frame',20,'Серебряная рамка'),
  ('camp_stars','camp',21,'Звёздный дозор'),
  ('flag_captain','flag',22,'Флаг капитана'),
  ('frame_gold','frame',25,'Золотая рамка')
on conflict (code) do nothing;

create table if not exists public.member_level_style (
  member_id uuid not null references public.members(id) on delete cascade,
  kind text not null,
  code text not null,
  primary key (member_id,kind),
  foreign key (code,kind) references public.level_style_catalog(code,kind)
);

alter table public.level_style_catalog enable row level security;
alter table public.member_level_style enable row level security;
revoke all on table public.level_style_catalog, public.member_level_style from public, anon, authenticated;

create or replace function public.effective_level_style(p_member uuid)
returns jsonb language sql stable set search_path = public
as $$
  select coalesce(jsonb_object_agg(s.kind,s.code), '{}'::jsonb)
  from public.member_level_style s
  join public.level_style_catalog c on c.code=s.code and c.kind=s.kind
  join public.levels l on l.idx=c.level_idx
  join public.members m on m.id=s.member_id
  where s.member_id=p_member and m.deleted_at is null and m.xp_total>=l.xp_threshold;
$$;

create or replace function public.my_level_style()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'selected', public.effective_level_style(m.id),
    'catalog', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'code',c.code,'kind',c.kind,'title',c.title,'level',c.level_idx,
        'xp_required',l.xp_threshold
      ) order by c.level_idx,c.code),'[]'::jsonb)
      from public.level_style_catalog c join public.levels l on l.idx=c.level_idx
    )
  )
  from public.members m where m.id=public.current_member_id();
$$;

create or replace function public.family_level_styles()
returns jsonb language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_object_agg(m.id, public.effective_level_style(m.id) - 'camp'), '{}'::jsonb)
  from public.members m where m.family_id=public.current_family_id() and m.deleted_at is null;
$$;

create or replace function public.set_my_level_style(p_kind text, p_code text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare m public.members;
begin
  select * into m from public.members where id=public.current_member_id() for update;
  if not found or m.deleted_at is not null then raise exception 'Сначала войди в игру'; end if;
  if p_kind is null or p_kind not in ('camp','frame','flag') then
    raise exception 'Выбери категорию оформления';
  end if;
  if p_code is null then
    delete from public.member_level_style where member_id=m.id and kind=p_kind;
  else
    if not exists (
      select 1 from public.level_style_catalog c join public.levels l on l.idx=c.level_idx
      where c.code=p_code and c.kind=p_kind and l.xp_threshold<=m.xp_total
    ) then raise exception 'Это оформление ещё не открыто или находится в другой категории'; end if;
    insert into public.member_level_style(member_id,kind,code) values(m.id,p_kind,p_code)
    on conflict(member_id,kind) do update set code=excluded.code;
  end if;
  return public.effective_level_style(m.id);
end;
$$;

revoke all on function public.effective_level_style(uuid) from public, anon, authenticated;
revoke all on function public.my_level_style(), public.family_level_styles(),
  public.set_my_level_style(text,text) from public, anon;
grant execute on function public.my_level_style(), public.family_level_styles(),
  public.set_my_level_style(text,text) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0033_return_assignment.sql
-- ═══════════════════════════════════════════════════════════════

-- Новый цикл выдачи сохраняет исходные записи журнала и не дублирует прежний опыт.
alter table public.assignments add column if not exists award_round integer not null default 0
  check (award_round >= 0);

create or replace function public.task_award_key(p_key text,p_round integer)
returns text language sql immutable set search_path=public
as $$ select p_key || case when p_round>0 then ':round:' || p_round::text else '' end; $$;

create or replace function public.task_remaining_xp(p_assignment uuid,p_member uuid,p_calculated integer)
returns integer language sql stable set search_path=public
as $$
  select greatest(0,p_calculated-coalesce(sum(l.xp),0))::int from public.ledger l
  where l.ref_id=p_assignment and l.member_id=p_member and l.kind='award'
    and l.ref_type in ('assignment','team_task');
$$;
revoke all on function public.task_award_key(text,integer),public.task_remaining_xp(uuid,uuid,integer)
  from public,anon,authenticated;

create or replace function public.assignment_reward_quote(a public.assignments, p_late boolean, v_helper uuid)
returns table(assignee_coins integer, helper_coins integer)
language plpgsql stable set search_path = public
as $$
declare
  f public.families;
  v_today date;
  v_start date;
  v_mult numeric := 1.0;
  v_coins integer := 0;
  v_helper_coins integer := 0;
  v_extra_used integer := 0;
  v_helper_extra_used integer := 0;
begin
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  select starts_on into v_start from public.family_economy where family_id = a.family_id;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    v_mult := coalesce((f.settings ->> 'event_multiplier')::numeric, 1.0);
    if v_mult <= 0 then v_mult := 1.0; end if;
    if a.economy_daily then
      v_coins := a.weight;
    elsif v_today >= v_start then
      select coalesce(sum(l.coins), 0)::int into v_extra_used
      from public.ledger l join public.assignments x on x.id = l.ref_id
      where l.member_id = a.assignee_id and (l.kind = 'award' or (l.kind = 'adjust' and l.idempotency_key like 'reopen:%'))
        and l.ref_type in ('assignment','task_help')
        and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start, v_today - 6);
      v_coins := greatest(0, least(greatest(2, a.weight), 8, 12 - v_extra_used));
    else
      v_coins := round(a.weight * v_mult);
    end if;
    if v_helper is not null then
      v_helper_coins := floor(v_coins * 0.4)::int;
      if not a.economy_daily and v_today >= v_start then
        select coalesce(sum(l.coins),0)::int into v_helper_extra_used
        from public.ledger l join public.assignments x on x.id = l.ref_id
        where l.member_id = v_helper and (l.kind = 'award' or (l.kind = 'adjust' and l.idempotency_key like 'reopen:%'))
        and l.ref_type in ('assignment','task_help')
          and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start,v_today-6);
        v_helper_coins := greatest(0,least(v_helper_coins,12-v_helper_extra_used));
      end if;
      v_coins := v_coins - v_helper_coins;
    end if;
  end if;
  return query select v_coins, v_helper_coins;
end;
$$;

create or replace function public.award_internal(
  p_assignment uuid,
  p_by uuid,
  p_late boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.assignments;
  m record;
  f record;
  s record;
  v_coins int := 0;
  v_xp int := 0;
  v_age numeric := 1.0;
  v_streak int := 0;
  v_today date;
  v_inserted int := 0;
  v_helper uuid;
  v_helper_coins int := 0;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.personal_work_mode = 'together' then raise exception 'team_join_first'; end if;
  if a.status = 'approved' then return; end if;

  select helper_id into v_helper from public.economy_help
    where assignment_id = a.id and status = 'accepted';
  perform id from public.members where id = a.assignee_id or id = v_helper order by id for update;
  select * into m from public.members where id = a.assignee_id;
  if not found then raise exception 'member_not_found'; end if;
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;

  -- Долг (duty) и опоздание оплачиваются нулём баллов — по правилам игры.
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    select * into s from public.streaks where member_id = a.assignee_id;
    if found and s.last_day = v_today then
      v_streak := greatest(s.current, 1);
    elsif found and s.last_day = v_today - 1 then
      v_streak := s.current + 1;
    else
      v_streak := 1;
    end if;

    v_age := public.age_coeff(m.birth_date);
    select q.assignee_coins, q.helper_coins into v_coins, v_helper_coins
    from public.assignment_reward_quote(a, p_late, v_helper) q;
    v_xp := round(v_coins * v_age * public.combo_mult(v_streak));
    if a.award_round > 0 then
      v_xp := public.task_remaining_xp(a.id,a.assignee_id,v_xp);
    end if;

    insert into public.streaks (member_id, current, best, last_day, updated_at)
    values (a.assignee_id, v_streak, v_streak, v_today, now())
    on conflict (member_id) do update
      set current = v_streak,
          best = greatest(public.streaks.best, v_streak),
          last_day = v_today,
          updated_at = now();
  end if;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (a.family_id, a.assignee_id, v_coins, v_xp, 'award', 'assignment', a.id,
          a.title, public.task_award_key('assign:' || a.id::text,a.award_round), p_by)
  on conflict (idempotency_key) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 and (v_coins <> 0 or v_xp <> 0) then
    update public.members
      set coins = coins + v_coins, xp_total = xp_total + v_xp
    where id = a.assignee_id;
  end if;

  if v_inserted > 0 and v_helper_coins > 0 then
    insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
    values (a.family_id, v_helper, v_helper_coins, 0, 'award', 'task_help', a.id,
      'Помощь: ' || a.title, public.task_award_key('help-award:' || a.id::text,a.award_round), p_by);
    update public.members set coins = coins + v_helper_coins where id = v_helper;
  end if;

  update public.assignments
    set status = 'approved',
        decided_at = now(),
        decided_by = p_by,
        coins_awarded = v_coins,
        xp_awarded = v_xp
  where id = a.id;

  perform public.push_feed(
    a.family_id,
    case when p_late then 'task_late' else 'task_done' end,
    a.assignee_id, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category,
                       'coins', v_coins, 'xp', v_xp, 'late', p_late));

  perform public.check_achievements(a.assignee_id);
end;
$$;

create or replace function public.credit_together_member(p_id uuid,p_member uuid,p_actor uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  m public.members;
  p public.task_participants;
  s public.streaks;
  v_day date;
  v_zone text;
  v_streak integer := 1;
  v_xp integer := 0;
begin
  select * into a from public.assignments where id = p_id;
  select * into p from public.task_participants where assignment_id = p_id and member_id = p_member and finished_at is not null;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  select * into m from public.members where id = p_member and family_id = a.family_id and deleted_at is null for update;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  select timezone into v_zone from public.families where id = a.family_id;
  v_day := (p.finished_at at time zone v_zone)::date;
  select * into s from public.streaks where member_id = m.id;
  if s.last_day = v_day then v_streak := greatest(s.current,1);
  elsif s.last_day = v_day - 1 then v_streak := s.current + 1;
  end if;
  if a.weight > 0 then
    v_xp := round(a.weight * public.age_coeff(m.birth_date) * public.combo_mult(v_streak));
    if a.award_round > 0 then v_xp := public.task_remaining_xp(a.id,m.id,v_xp); end if;
  end if;
  insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
  values (a.family_id,m.id,a.weight,v_xp,'award','team_task',a.id,a.title,
    public.task_award_key('team-award:' || a.id::text || ':' || m.id::text,a.award_round),p_actor)
  on conflict (idempotency_key) do nothing;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  if a.weight > 0 then
    update public.members set coins = coins + a.weight, xp_total = xp_total + v_xp where id = m.id;
    insert into public.streaks(member_id,current,best,last_day,updated_at)
    values (m.id,v_streak,v_streak,v_day,now())
    on conflict (member_id) do update set current=excluded.current,
      best=greatest(public.streaks.best,excluded.best),last_day=excluded.last_day,updated_at=excluded.updated_at
    where public.streaks.last_day is null or public.streaks.last_day <= excluded.last_day;
  end if;
  perform public.push_feed(a.family_id,'task_done',m.id,m.id,
    jsonb_build_object('assignment',a.id,'title',a.title,'category',a.category,
      'coins',a.weight,'xp',v_xp,'together',true));
  perform public.check_achievements(m.id);
  return jsonb_build_object('coins',a.weight,'xp',v_xp);
end;
$$;

create or replace function public.change_team_participation(p_id uuid, p_action text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  v_me uuid := public.current_member_id();
  v_finished_at timestamptz;
  v_coins integer;
  v_xp integer;
begin
  if v_me is null then raise exception 'not_member'; end if;
  select * into a from public.assignments
    where id = p_id and family_id = public.current_family_id()
      and personal_work_mode = 'together' for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if p_action is null or p_action not in ('join', 'finish', 'leave') then raise exception 'invalid_team_action'; end if;

  select finished_at into v_finished_at from public.task_participants where assignment_id = a.id and member_id = v_me;
  if a.status = 'approved' and p_action = 'finish' and v_finished_at is not null then
    select coins, xp into v_coins, v_xp from public.ledger
      where idempotency_key = public.task_award_key('team-award:' || a.id::text || ':' || v_me::text,a.award_round);
    return jsonb_build_object('id', a.id, 'status', a.status, 'coins', coalesce(v_coins, 0), 'xp', coalesce(v_xp, 0));
  end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if p_action = 'join' then
    insert into public.task_participants(assignment_id, member_id) values (a.id, v_me) on conflict (assignment_id,member_id) do update set assigned_only=false;
    return jsonb_build_object('id', a.id, 'status', a.status, 'mine', true);
  elsif p_action = 'leave' then
    if v_finished_at is not null then raise exception 'team_part_already_done'; end if;
    delete from public.task_participants where assignment_id = a.id and member_id = v_me;
    update public.assignments set assignee_id=null where id=a.id and assignee_id=v_me;
  else
    if a.due_date > (select (now() at time zone timezone)::date from public.families where id = a.family_id)
    then raise exception 'task_future'; end if;
    update public.task_participants set finished_at = coalesce(finished_at, now())
      where assignment_id = a.id and member_id = v_me;
    if not found then raise exception 'team_join_first'; end if;
  end if;

  perform public.finish_together_task(a.id, v_me);
  select status into a.status from public.assignments where id = a.id;
  select coins, xp into v_coins, v_xp from public.ledger
    where idempotency_key = public.task_award_key('team-award:' || a.id::text || ':' || v_me::text,a.award_round);
  return jsonb_build_object('id', a.id, 'status', a.status, 'coins', coalesce(v_coins, 0), 'xp', coalesce(v_xp, 0));
end;
$$;

create or replace function public.reverse_team_task_awards(p_id uuid, p_family uuid, p_actor uuid)
returns table (awarded integer, reversed integer, details jsonb)
language plpgsql security definer set search_path = public
as $$
declare
  entry record;
  v_charge integer;
begin
  awarded := 0;
  reversed := 0;
  details := '[]'::jsonb;
  for entry in
    select l.member_id, l.coins, m.coins as wallet, m.display_name
    from public.ledger l join public.members m on m.id = l.member_id and m.family_id = p_family
    join public.assignments a on a.id = p_id
    where l.idempotency_key = public.task_award_key('team-award:' || a.id::text || ':' || l.member_id::text,a.award_round)
      and l.family_id = p_family and l.ref_id = p_id and l.ref_type = 'team_task' and l.kind = 'award'
    order by l.member_id for update of m
  loop
    v_charge := least(entry.coins, entry.wallet);
    if v_charge > 0 then
      insert into public.ledger(family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
      values (p_family, entry.member_id, -v_charge, 0, 'adjust', 'team_task', p_id, 'Отмена совместного дела',
        'team-cancel:' || p_id::text || ':' || entry.member_id::text, p_actor);
      update public.members set coins = coins - v_charge where id = entry.member_id;
    end if;
    awarded := awarded + entry.coins;
    reversed := reversed + v_charge;
    details := details || jsonb_build_array(jsonb_build_object(
      'name', entry.display_name, 'awarded', entry.coins, 'reversed', v_charge, 'balance_after', entry.wallet - v_charge));
  end loop;
  return next;
end;
$$;

create or replace function public.cancel_assignment(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.assignments;
  original public.ledger;
  cancellation public.assignment_cancellations;
  v_helper_award public.ledger;
  v_helper_balance integer;
  v_helper_reversed integer;
  v_actor uuid := public.current_member_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_balance integer;
  v_before integer := 0;
  v_reversed integer := 0;
  v_team_adjustments jsonb := '[]'::jsonb;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;

  select * into a from public.assignments
  where id = p_id and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;

  select * into cancellation from public.assignment_cancellations where assignment_id = p_id;
  if found then return to_jsonb(cancellation); end if;

  if char_length(v_reason) not between 1 and 500 then raise exception 'cancellation_reason_required'; end if;

  if a.personal_work_mode = 'together' then
    select result.awarded, result.reversed, result.details into v_before, v_reversed, v_team_adjustments
    from public.reverse_team_task_awards(a.id, a.family_id, v_actor) result;
  else
    select * into original from public.ledger
    where idempotency_key = public.task_award_key('assign:' || a.id::text,a.award_round) and kind = 'award'
      and family_id = a.family_id and member_id = a.assignee_id;
    v_before := greatest(coalesce(original.coins, 0), 0);
    select * into v_helper_award from public.ledger
      where idempotency_key = public.task_award_key('help-award:' || a.id::text,a.award_round) and family_id = a.family_id;
    perform id from public.members where id = a.assignee_id or id = v_helper_award.member_id order by id for update;
    if v_helper_award.id is not null then
      select coins into v_helper_balance from public.members where id = v_helper_award.member_id;
      v_helper_reversed := least(v_helper_award.coins,v_helper_balance);
      insert into public.ledger (family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
      values (a.family_id,v_helper_award.member_id,-v_helper_reversed,0,'adjust','task_help',a.id,
        'Отмена награды за помощь: ' || a.title,'cancel-help-award:' || a.id::text,v_actor);
      update public.members set coins = coins - v_helper_reversed where id = v_helper_award.member_id;
    end if;
    if a.assignee_id is not null then
      select coins into v_balance from public.members where id = a.assignee_id for update;
      v_reversed := least(v_before, v_balance);
      if v_reversed > 0 then
        insert into public.ledger (
          family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by
        )
        values (
          a.family_id, a.assignee_id, -v_reversed, 0, 'adjust', 'assignment', a.id,
          'Отмена задачи: ' || a.title, 'cancel:' || a.id::text, v_actor
        );

        update public.members set coins = coins - v_reversed
        where id = a.assignee_id returning coins into v_balance;
      end if;
    end if;
  end if;

  update public.assignments set status = 'cancelled', decided_at = now(), decided_by = v_actor
  where id = a.id;
  insert into public.assignment_cancellations (
    assignment_id, family_id, member_id, cancelled_by, title, reason,
    award_entry_id, coins_awarded, coins_reversed, balance_after, participant_adjustments
  )
  values (
    a.id, a.family_id, case when a.personal_work_mode = 'together' then null else a.assignee_id end,
    v_actor, a.title, v_reason,
    original.id, v_before, v_reversed, v_balance, v_team_adjustments
  )
  returning * into cancellation;

  return to_jsonb(cancellation);
end;
$$;

create or replace function public.return_assignment(p_id uuid,p_destination text,p_status text)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  a public.assignments;
  v_actor uuid := public.current_member_id();
  v_owner boolean := public.can_cancel_tasks();
  v_day date;
  v_assignee uuid;
  v_pool boolean := p_destination='pool';
  v_old_awards public.ledger[];
  v_entry public.ledger;
  v_taken integer;
  v_reversed integer := 0;
  v_result jsonb;
begin
  if v_actor is null then raise exception 'not_member'; end if;
  if p_destination is null or p_destination not in ('work','pool') then raise exception 'invalid_destination'; end if;
  select * into a from public.assignments
  where id=p_id and family_id=public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status is distinct from p_status or a.status not in ('pending','submitted','rejected','approved') then
    raise exception 'task_return_changed';
  end if;
  if a.status='approved' and not v_owner then raise exception 'forbidden'; end if;
  if not v_owner and a.status='submitted' and a.assignee_id is distinct from v_actor then
    raise exception 'forbidden';
  end if;
  if not v_owner and a.status<>'submitted' and a.assignee_id is distinct from v_actor
    and a.created_by is distinct from v_actor and not exists (
      select 1 from public.task_participants where assignment_id=a.id and member_id=v_actor)
  then raise exception 'forbidden'; end if;
  if v_pool and exists(select 1 from public.economy_help where assignment_id=a.id and status in ('open','accepted'))
  then raise exception 'help_already_open'; end if;

  select (now() at time zone timezone)::date into v_day from public.families where id=a.family_id;
  if a.personal_work_mode='together' and a.status='pending' and not v_pool then
    update public.task_participants set finished_at=null
    where assignment_id=a.id and member_id=v_actor and finished_at is not null;
    if not found then raise exception 'task_return_changed'; end if;
    perform public.queue_family_action(a.family_id,v_actor,'task-return-part:' || a.id,'вернул свою часть дела «' || a.title || '» в работу','./#/today','task',array[v_actor]);
    return jsonb_build_object('id',a.id,'status','pending','pool',false,'coins_reversed',0);
  end if;

  if a.personal_work_mode='together' and v_pool and not v_owner and exists (
    select 1 from public.task_participants where assignment_id=a.id and member_id<>v_actor
  ) then raise exception 'task_return_team_active'; end if;

  if a.status='approved' then
    select coalesce(array_agg(l order by l.member_id,l.id),array[]::public.ledger[]) into v_old_awards
    from public.ledger l
    where l.family_id=a.family_id and l.ref_id=a.id and l.kind='award' and l.coins>0
      and case l.ref_type
        when 'assignment' then l.idempotency_key=public.task_award_key('assign:' || a.id::text,a.award_round)
        when 'task_help' then l.idempotency_key=public.task_award_key('help-award:' || a.id::text,a.award_round)
        when 'team_task' then l.idempotency_key=public.task_award_key('team-award:' || a.id::text || ':' || l.member_id::text,a.award_round)
        else false end;
    perform id from public.members where id in (select member_id from unnest(v_old_awards)) order by id for update;
    foreach v_entry in array v_old_awards loop
      select least(coins,v_entry.coins) into v_taken from public.members where id=v_entry.member_id;
      insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
      values(a.family_id,v_entry.member_id,-v_taken,0,'adjust',v_entry.ref_type,a.id,
        'Возврат дела: ' || a.title,'reopen:' || v_entry.id::text,v_actor);
      if v_taken>0 then
        update public.members set coins=coins-v_taken where id=v_entry.member_id;
      end if;
      v_reversed := v_reversed + v_taken;
    end loop;
  end if;

  if a.personal_work_mode='together' then
    if v_pool then
      delete from public.task_participants where assignment_id=a.id;
    else
      update public.task_participants set finished_at=null where assignment_id=a.id;
    end if;
  elsif not v_pool then
    v_assignee := coalesce(a.assignee_id,v_actor);
  end if;

  update public.assignments set status='pending',
    assignee_id=case when v_pool then null when a.personal_work_mode='together' then a.assignee_id else v_assignee end,
    due_date=case when a.template_id is null and v_pool then null
      when a.template_id is null and a.due_date < v_day then v_day else a.due_date end,
    due_at=case when (a.template_id is null and v_pool) or a.due_at<now() then null else a.due_at end,
    submitted_at=null,decided_at=null,decided_by=null,coins_awarded=0,xp_awarded=0,
    award_round=a.award_round + case when a.status='approved' then 1 else 0 end
  where id=a.id;

  perform public.push_feed(a.family_id,'task_released',v_actor,a.assignee_id,
    jsonb_build_object('assignment',a.id,'title',a.title,'destination',p_destination,'coins_reversed',v_reversed));
  if a.status <> 'pending' or a.assignee_id is null or not v_pool then
    perform public.queue_family_action(a.family_id,v_actor,'task-return:' || a.id,
      'вернул дело «' || a.title || '» ' || case when v_pool then 'в общий список' else 'в работу' end,
      './#/today','task',array[a.assignee_id,v_actor]);
  end if;
  v_result := jsonb_build_object('id',a.id,'status','pending','pool',v_pool,'coins_reversed',v_reversed);
  return v_result;
end;
$$;

revoke all on function public.return_assignment(uuid,text,text) from public,anon;
grant execute on function public.return_assignment(uuid,text,text) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0034_task_time_and_rewards.sql
-- ═══════════════════════════════════════════════════════════════

-- Длительность хранится отдельно от фактического начисления.
alter table public.task_templates add column if not exists duration_minutes integer
  check (duration_minutes between 1 and 480);
alter table public.assignments add column if not exists duration_minutes integer
  check (duration_minutes between 1 and 480);

create or replace function public.coins_for_task_minutes(p_minutes integer)
returns integer language plpgsql immutable set search_path = public
as $$
begin
  if p_minutes is null or p_minutes not between 1 and 480 then
    raise exception 'invalid_task_duration';
  end if;
  return greatest(1, round(p_minutes * 4.0 / 30)::integer);
end;
$$;
revoke all on function public.coins_for_task_minutes(integer) from public, anon, authenticated;

create or replace function public.materialize_daily(
  p_family uuid default null,
  p_date date default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int := 0;
  v_family uuid := p_family;
begin
  if auth.uid() is not null then
    if not public.is_admin() or (p_family is not null and p_family <> public.current_family_id())
    then raise exception 'forbidden'; end if;
    v_family := public.current_family_id();
  end if;
  insert into public.assignments (family_id, template_id, title, category, assignee_id,
                                  created_by, kind, weight, approval, due_date, due_at, source, economy_daily, duration_minutes)
  select t.family_id, t.id, t.title, t.category, t.assignee_id,
         t.created_by, t.kind, t.base_weight, t.approval, d.day,
         -- Если день сегодняшний, а время дедлайна уже прошло (например, задачи
         -- создаются в 21:00, а «завтрак» был в 08:30) — создаём задачу БЕЗ дедлайна,
         -- иначе она родится сразу просроченной.
         case
           when t.economy_daily then ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone)
           when d.day = (now() at time zone f.timezone)::date
                and ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone) < now()
             then null
           else ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone)
         end,
         'template', t.economy_daily, t.duration_minutes
  from public.task_templates t
  join public.families f on f.id = t.family_id
  left join public.family_economy e on e.family_id = t.family_id
  cross join lateral (
    select coalesce(p_date, (now() at time zone f.timezone)::date) as day
  ) d
  where t.active
    and (v_family is null or t.family_id = v_family)
    and (not t.economy_daily or d.day >= e.starts_on)
    and (e.starts_on is null or d.day < e.starts_on or t.id not between
      '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid)
    and (
      t.recurrence = 'daily'
      or (t.recurrence = 'weekly'
          and extract(isodow from d.day)::int = any (coalesce(t.weekdays,
                array[extract(isodow from d.day)::int])))
      or (t.recurrence = 'monthly' and extract(day from d.day)::int = 1)
    )
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.my_today(p_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  f record;
  v_day date;
  v_result jsonb;
  v_can_edit_unowned boolean;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1;
  if not found then return '[]'::jsonb; end if;

  v_can_edit_unowned := public.can_cancel_tasks();
  select * into f from public.families where id = m.family_id;
  v_day := coalesce(p_date, (now() at time zone f.timezone)::date);

  select coalesce(
           jsonb_agg(to_jsonb(x) - 'sort_due'
                     order by x.sort_due nulls last, x.weight desc),
           '[]'::jsonb)
    into v_result
  from (
    select a.id, a.title, a.duration_minutes, a.category, a.kind, a.weight, a.approval, a.status,
           a.due_at, a.due_date, a.coins_awarded, a.xp_awarded, a.source,
           a.submitted_at, a.decided_at, a.description, a.task_image, a.personal_work_mode,
           c.reason as cancellation_reason,
           case when a.status = 'rejected' then a.note end as review_reason,
           a.assignee_id, assignee.display_name as assignee_name, a.template_id is not null as fixed_day,
           a.economy_daily or coalesce(t.recurrence = 'daily', false) as keep_all_day,
           (a.status in ('pending', 'rejected') and
             (coalesce(a.created_by = m.id, false) or (a.created_by is null and v_can_edit_unowned))) as can_edit,
           (a.assignee_id is null and a.status = 'pending') as in_pool,
           (a.assignee_id = m.id) as mine,
           case when a.due_at is not null and now() > a.due_at and a.status = 'pending'
                then true else false end as overdue,
           coalesce(a.due_at, a.created_at) as sort_due
    from public.assignments a
    left join public.members assignee on assignee.id = a.assignee_id
    left join public.task_templates t on t.id = a.template_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = m.family_id
      and a.personal_work_mode is distinct from 'together'
      and (a.assignee_id = m.id or a.created_by = m.id or (a.assignee_id is null and a.status = 'pending')
        or (a.created_by is null and a.template_id is not null and v_can_edit_unowned
          and a.status in ('pending', 'rejected')))
      and a.status <> 'skipped'
      and (a.due_date = v_day
           or a.due_date is null
           or (a.due_date < v_day and a.status in ('pending', 'rejected', 'submitted')))
  ) x;

  return v_result;
end;
$$;

create or replace function public.my_planned_tasks()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.due_date, t.due_at nulls last, t.id), '[]'::jsonb)
  from (
    select a.id, a.title, a.duration_minutes, a.category, a.description, a.task_image, a.personal_work_mode,
           a.due_date, a.due_at, a.status, a.assignee_id, a.template_id is not null as fixed_day,
           m.display_name as assignee_name,
           (a.status = 'pending' and coalesce(a.created_by = public.current_member_id(), false)) as can_edit,
           c.reason as cancellation_reason
    from public.assignments a
    join public.families f on f.id = a.family_id
    left join public.members m on m.id = a.assignee_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = public.current_family_id()
      and a.personal_work_mode is distinct from 'together'
      and (a.assignee_id = public.current_member_id() or a.created_by = public.current_member_id())
      and (a.personal_work_mode is not null or a.source = 'manual')
      and a.due_date > (now() at time zone f.timezone)::date
      and a.status in ('pending', 'cancelled')
  ) t;
$$;

create or replace function public.my_together_tasks()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by (t.status <> 'pending'), t.due_date, t.id), '[]'::jsonb)
  from (
    select a.id, a.title, a.duration_minutes, a.description, a.category, a.task_image, a.weight, a.status,
           a.due_date, a.due_at, a.assignee_id, m.display_name as assignee_name,
           a.created_by = public.current_member_id() and a.status = 'pending' as can_edit,
           c.reason as cancellation_reason,
           coalesce((
             select jsonb_agg(jsonb_build_object('id', p.member_id, 'name', member.display_name,
               'finished', p.finished_at is not null) order by p.joined_at, p.member_id)
             from public.task_participants p join public.members member on member.id = p.member_id
             where p.assignment_id = a.id and member.deleted_at is null
           ), '[]'::jsonb) as participants
    from public.assignments a
    join public.families f on f.id = a.family_id
    left join public.members m on m.id = a.assignee_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = public.current_family_id() and a.personal_work_mode = 'together'
      and (a.status = 'pending'
        or (a.status in ('approved', 'cancelled') and (
          a.due_date >= (now() at time zone f.timezone)::date
          or (a.decided_at at time zone f.timezone)::date >= (now() at time zone f.timezone)::date
        )))
  ) t;
$$;

create or replace function public.admin_tasks_on(p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_today date;
  v_tasks jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select (now() at time zone timezone)::date into v_today
  from public.families where id = v_family;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.due_at nulls last, t.title, t.id), '[]'::jsonb)
    into v_tasks
  from (
    select a.id, a.title, a.duration_minutes, a.category, a.weight, a.status, a.due_at, a.approval, a.due_date,
           a.description, a.task_image, a.personal_work_mode,
           m.display_name as assignee_name, coalesce(m.emoji, '📥') as assignee_emoji,
           a.assignee_id is null as in_pool, a.coins_awarded,
           exists (select 1 from public.redemptions r where r.member_id = a.assignee_id
             and r.reward_special = 'waiver' and r.used_at is null
             and r.status in ('pending','approved','delivered')) as has_waiver
    from public.assignments a
    left join public.members m on m.id = a.assignee_id
    where a.family_id = v_family
      and (a.due_date = coalesce(p_date, v_today) or (a.due_date is null and coalesce(p_date, v_today) = v_today))
  ) t;
  return v_tasks;
end;
$$;

create or replace function public.admin_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_today date;
  v_submitted jsonb;
  v_today_tasks jsonb;
  v_members jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  select (now() at time zone f.timezone)::date into v_today
  from public.families f where f.id = v_family;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.submitted_at), '[]'::jsonb)
    into v_submitted
  from (
    select a.id, a.title, a.duration_minutes, a.category, a.weight, a.status, a.due_at, a.submitted_at, a.personal_work_mode, a.task_image, a.description,
           m.display_name as assignee_name, m.emoji as assignee_emoji, m.color as assignee_color,
           false as in_pool
    from public.assignments a
    join public.members m on m.id = a.assignee_id
    where a.family_id = v_family and a.status = 'submitted'
      and (a.personal_work_mode is null or a.personal_work_mode = 'together' or public.can_cancel_tasks())
  ) x;

  select coalesce(jsonb_agg(to_jsonb(y) order by y.in_pool desc, y.due_at nulls last), '[]'::jsonb)
    into v_today_tasks
  from (
    select a.id, a.title, a.duration_minutes, a.category, a.weight, a.status, a.due_at, a.approval,
           m.display_name as assignee_name, coalesce(m.emoji, '📥') as assignee_emoji,
           (a.assignee_id is null) as in_pool
    from public.assignments a
    left join public.members m on m.id = a.assignee_id
    where a.family_id = v_family and a.due_date = v_today
  ) y;

  select coalesce(jsonb_agg(to_jsonb(z) order by z.display_name), '[]'::jsonb)
    into v_members
  from (
    select m.id, m.login, m.display_name, m.emoji, m.color, m.avatar_url, m.role, m.birth_date,
           m.coins, m.xp_total, m.user_id is not null as has_account,
           case when m.birth_date is null then null
                else extract(year from age(m.birth_date))::int end as age
    from public.members m
    where m.family_id = v_family and m.deleted_at is null
  ) z;

  return jsonb_build_object(
    'date', v_today,
    'submitted', v_submitted,
    'today', v_today_tasks,
    'members', v_members
  );
end;
$$;

create or replace function public.admin_daily_economy()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object('starts_on',
    (select starts_on from public.family_economy where family_id = v_family),
    'rules', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.due_time, x.title, x.id)
      from (
        select id, title, due_time, base_weight, duration_minutes, approval, assignee_id, active, economy_daily
        from public.task_templates
        where family_id = v_family and recurrence='daily' and (economy_daily or id not between
          '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid)
      ) x
    ), '[]'::jsonb));
end;
$$;

create or replace function public.save_timed_daily_rule(
  p_id uuid, p_title text, p_due time, p_duration integer, p_approval text,
  p_assignee uuid, p_active boolean
)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if coalesce(char_length(btrim(p_title)), 0) not between 1 and 100
    or (p_due is null and exists (select 1 from public.task_templates where id=p_id and family_id=v_family and economy_daily))
    or p_approval is null or p_approval not in ('auto','review') or p_active is null
    or (p_assignee is not null and not exists (
      select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
    )) then raise exception 'bad_daily_rule'; end if;
  update public.task_templates set title = btrim(p_title), due_time = p_due, kind = 'quest', base_weight = public.coins_for_task_minutes(p_duration), duration_minutes = p_duration,
    approval = p_approval, assignee_id = p_assignee, active = p_active
  where id = p_id and family_id = v_family and recurrence='daily' and (economy_daily or id not between
    '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid);
  if not found then raise exception 'assignment_not_found'; end if;
end;
$$;

create or replace function public.create_timed_family_task(
  p_id uuid, p_title text, p_description text, p_category text, p_image text,
  p_mode text, p_date date, p_time time, p_assignee uuid, p_duration integer
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_zone text;
  v_today date;
  v_due_at timestamptz;
  v_existing public.assignments;
  v_title text := btrim(coalesce(p_title, ''));
  v_description text := nullif(btrim(p_description), '');
  v_id uuid;
  v_weight integer := public.coins_for_task_minutes(p_duration);
begin
  if v_me is null or v_family is null then raise exception 'not_member'; end if;
  if p_id is null or char_length(v_title) not between 1 and 100
    or char_length(v_description) > 500 or p_date is null or not isfinite(p_date) or p_time = '24:00'::time
    or p_mode is null or p_mode not in ('self', 'together')
    or p_category is null or p_category not in
      ('дом', 'кухня', 'мусор', 'уборка', 'питомцы', 'развитие', 'семья', 'бюрократия', 'участок', 'магазин')
    or p_image is null or p_image not in
      ('home', 'dishes', 'cooking', 'cleaning', 'laundry', 'trash', 'pet', 'book', 'garden', 'family', 'paper', 'yard', 'shop')
  then raise exception 'invalid_personal_task'; end if;
  if p_assignee is not null and not exists (
    select 1 from public.members where id = p_assignee and family_id = v_family and deleted_at is null
  ) then raise exception 'invalid_task_assignee'; end if;

  select timezone into v_zone from public.families where id = v_family;
  v_today := (now() at time zone v_zone)::date;
  v_due_at := (p_date + p_time) at time zone v_zone;
  if p_date >= v_today then
    insert into public.assignments (
      id, family_id, assignee_id, created_by, title, description, category,
      kind, weight, approval, source, due_date, due_at, task_image, personal_work_mode, duration_minutes
    ) values (
      p_id, v_family, p_assignee, v_me, v_title, v_description, p_category,
      'quest', v_weight,
      case when p_mode = 'self' then 'review' else 'auto' end, 'manual',
      p_date, v_due_at, p_image, p_mode, p_duration
    )
    on conflict (id) do nothing returning id into v_id;
    if found then return v_id; end if;
  end if;
  select * into v_existing from public.assignments
    where id = p_id and family_id = v_family and created_by = v_me;
  if found and v_existing.title = v_title and v_existing.description is not distinct from v_description
    and v_existing.category = p_category and v_existing.task_image = p_image
    and v_existing.personal_work_mode = p_mode and v_existing.due_date = p_date
    and v_existing.due_at is not distinct from v_due_at
    and v_existing.assignee_id is not distinct from p_assignee and v_existing.duration_minutes = p_duration
  then return v_existing.id; end if;
  if p_date < v_today then raise exception 'personal_task_past_date'; end if;
  raise exception 'personal_task_conflict';
end;
$$;

create or replace function public.create_timed_assignment(
  p_title text,
  p_assignee uuid,
  p_duration integer,
  p_category text,
  p_due_at timestamptz,
  p_approval text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_tz text;
  v_id uuid;
  v_weight integer := public.coins_for_task_minutes(p_duration);
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  if p_assignee is not null and not exists(select 1 from public.members
    where id=p_assignee and family_id=v_family and deleted_at is null)
  then raise exception 'invalid_task_assignee'; end if;
  select timezone into v_tz from public.families where id = v_family;

  insert into public.assignments (family_id, title, category, assignee_id, created_by,
                                  kind, weight, approval, due_date, due_at, source, duration_minutes)
  values (
    v_family,
    coalesce(nullif(btrim(p_title), ''), 'Задача'),
    coalesce(nullif(btrim(p_category), ''), 'дом'),
    p_assignee,
    public.current_member_id(),
    'quest',
    v_weight,
    case when p_approval = 'review' then 'review' else 'auto' end,
    case when p_due_at is null then null
         else (p_due_at at time zone v_tz)::date end,
    p_due_at,
    'manual', p_duration
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.create_timed_template(
  p_title text,p_category text,p_recurrence text,p_weekdays smallint[],
  p_due time,p_approval text,p_assignee uuid,p_duration integer
)
returns void language plpgsql security definer set search_path = public
as $$
declare v_family uuid := public.current_family_id();
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if coalesce(char_length(btrim(p_title)),0) not between 1 and 100
    or p_recurrence is null or p_recurrence not in ('daily','weekly','monthly')
    or p_approval is null or p_approval not in ('auto','review')
    or (p_assignee is not null and not exists (
      select 1 from public.members where id=p_assignee and family_id=v_family and deleted_at is null
    )) then raise exception 'bad_daily_rule'; end if;
  insert into public.task_templates(
    family_id,assignee_id,created_by,title,category,kind,base_weight,
    recurrence,weekdays,due_time,approval,duration_minutes
  )
  values(v_family,p_assignee,public.current_member_id(),btrim(p_title),p_category,'quest',
    public.coins_for_task_minutes(p_duration),p_recurrence,p_weekdays,p_due,p_approval,p_duration);
end;
$$;

create or replace function public.update_timed_task_details(
  p_id uuid,p_title text,p_description text,p_category text,p_image text,
  p_date date,p_time time,p_assignee uuid,p_duration integer
)
returns void language plpgsql security definer set search_path = public
as $$
declare a public.assignments; v_weight integer;
begin
  select * into a from public.assignments where id=p_id and family_id=public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  v_weight := a.weight;
  if p_duration is distinct from a.duration_minutes then
    if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
    if a.status not in ('pending','rejected','submitted') then raise exception 'completed_task_reward_locked'; end if;
    if exists (select 1 from public.task_participants where assignment_id=a.id and finished_at is not null)
    then raise exception 'team_reward_locked'; end if;
    v_weight := public.coins_for_task_minutes(p_duration);
  end if;
  perform public.update_family_task_details(p_id,p_title,p_description,p_category,p_image,
    p_date,p_time,p_assignee,v_weight);
  update public.assignments set duration_minutes=p_duration where id=a.id and duration_minutes is distinct from p_duration;
end;
$$;

create or replace function public.set_together_duration(p_id uuid,p_duration integer)
returns void language plpgsql security definer set search_path = public
as $$
declare a public.assignments;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;
  select * into a from public.assignments where id=p_id and family_id=public.current_family_id()
    and personal_work_mode='together' for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status <> 'pending' then raise exception 'not_pending'; end if;
  if p_duration is not distinct from a.duration_minutes then return; end if;
  if exists (select 1 from public.task_participants where assignment_id=a.id and finished_at is not null)
  then raise exception 'team_reward_locked'; end if;
  perform public.set_together_reward(p_id,public.coins_for_task_minutes(p_duration));
  update public.assignments set duration_minutes=p_duration where id=a.id;
end;
$$;

revoke all on function public.save_timed_daily_rule(uuid,text,time,integer,text,uuid,boolean),
  public.create_timed_family_task(uuid,text,text,text,text,text,date,time,uuid,integer),
  public.create_timed_assignment(text,uuid,integer,text,timestamptz,text),
  public.create_timed_template(text,text,text,smallint[],time,text,uuid,integer),
  public.update_timed_task_details(uuid,text,text,text,text,date,time,uuid,integer),
  public.set_together_duration(uuid,integer) from public, anon;
grant execute on function public.save_timed_daily_rule(uuid,text,time,integer,text,uuid,boolean),
  public.create_timed_family_task(uuid,text,text,text,text,text,date,time,uuid,integer),
  public.create_timed_assignment(text,uuid,integer,text,timestamptz,text),
  public.create_timed_template(text,text,text,smallint[],time,text,uuid,integer),
  public.update_timed_task_details(uuid,text,text,text,text,date,time,uuid,integer),
  public.set_together_duration(uuid,integer) to authenticated;

create or replace function public.assignment_reward_quote(a public.assignments, p_late boolean, v_helper uuid)
returns table(assignee_coins integer, helper_coins integer)
language plpgsql stable set search_path = public
as $$
declare
  f public.families;
  v_today date;
  v_start date;
  v_mult numeric := 1.0;
  v_coins integer := 0;
  v_helper_coins integer := 0;
  v_extra_used integer := 0;
  v_helper_extra_used integer := 0;
begin
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  select starts_on into v_start from public.family_economy where family_id = a.family_id;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    v_mult := coalesce((f.settings ->> 'event_multiplier')::numeric, 1.0);
    if v_mult <= 0 then v_mult := 1.0; end if;
    if a.economy_daily or a.duration_minutes is not null then
      v_coins := a.weight;
    elsif v_today >= v_start then
      select coalesce(sum(l.coins), 0)::int into v_extra_used
      from public.ledger l join public.assignments x on x.id = l.ref_id
      where l.member_id = a.assignee_id and (l.kind = 'award' or (l.kind = 'adjust' and l.idempotency_key like 'reopen:%'))
        and l.ref_type in ('assignment','task_help')
        and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start, v_today - 6);
      v_coins := greatest(0, least(greatest(2, a.weight), 8, 12 - v_extra_used));
    else
      v_coins := round(a.weight * v_mult);
    end if;
    if v_helper is not null then
      v_helper_coins := floor(v_coins * 0.4)::int;
      if not a.economy_daily and a.duration_minutes is null and v_today >= v_start then
        select coalesce(sum(l.coins),0)::int into v_helper_extra_used
        from public.ledger l join public.assignments x on x.id = l.ref_id
        where l.member_id = v_helper and (l.kind = 'award' or (l.kind = 'adjust' and l.idempotency_key like 'reopen:%'))
        and l.ref_type in ('assignment','task_help')
          and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start,v_today-6);
        v_helper_coins := greatest(0,least(v_helper_coins,12-v_helper_extra_used));
      end if;
      v_coins := v_coins - v_helper_coins;
    end if;
  end if;
  return query select v_coins, v_helper_coins;
end;
$$;

-- Пороги оформления выражены в накопленном опыте и независимы от карты уровней.
alter table public.level_style_catalog add column if not exists xp_required integer
  check (xp_required >= 0);
update public.level_style_catalog c set xp_required=v.xp
from (values
  ('flag_first',40),('camp_lantern',60),('frame_copper',100),('flag_pine',140),
  ('frame_jade',210),('camp_aurora',260),('flag_compass',320),('frame_sapphire',400),
  ('frame_silver',520),('camp_stars',580),('flag_captain',680),('frame_gold',800)
) v(code,xp) where c.code=v.code and c.xp_required is null;

create or replace function public.effective_level_style(p_member uuid)
returns jsonb language sql stable set search_path = public
as $$
  select coalesce(jsonb_object_agg(s.kind,s.code), '{}'::jsonb)
  from public.member_level_style s
  join public.level_style_catalog c on c.code=s.code and c.kind=s.kind
  join public.members m on m.id=s.member_id
  where s.member_id=p_member and m.deleted_at is null and m.xp_total>=c.xp_required;
$$;

create or replace function public.my_level_style()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'selected', public.effective_level_style(m.id),
    'catalog', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'code',c.code,'kind',c.kind,'title',c.title,'xp_required',c.xp_required
      ) order by c.xp_required,c.code),'[]'::jsonb)
      from public.level_style_catalog c
    )
  )
  from public.members m where m.id=public.current_member_id();
$$;

create or replace function public.set_my_level_style(p_kind text, p_code text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare m public.members;
begin
  select * into m from public.members where id=public.current_member_id() for update;
  if not found or m.deleted_at is not null then raise exception 'Сначала войди в игру'; end if;
  if p_kind is null or p_kind not in ('camp','frame','flag') then
    raise exception 'Выбери категорию оформления';
  end if;
  if p_code is null then
    delete from public.member_level_style where member_id=m.id and kind=p_kind;
  else
    if not exists (
      select 1 from public.level_style_catalog c
      where c.code=p_code and c.kind=p_kind and c.xp_required<=m.xp_total
    ) then raise exception 'Это оформление ещё не открыто или находится в другой категории'; end if;
    insert into public.member_level_style(member_id,kind,code) values(m.id,p_kind,p_code)
    on conflict(member_id,kind) do update set code=excluded.code;
  end if;
  return public.effective_level_style(m.id);
end;
$$;

-- Обычные призы открыты по балансу. Семейные права по-прежнему действуют по периодам.
-- Цена из действующего каталога меняется только у аквапарка.
with updated_family as (
  update public.families set settings=settings||'{"task_time_rewards_v1":true}'::jsonb
  where id='11111111-1111-1111-1111-111111111111' and not (settings ? 'task_time_rewards_v1')
  returning id
)
update public.rewards r set period_type=null,
  price_coins=case when r.id='92000000-0000-4000-8000-000000000016' then 500 else r.price_coins end
from updated_family f where r.family_id=f.id
  and r.special is distinct from 'waiver' and r.special is distinct from 'help';

create or replace function public.my_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_family uuid := public.current_family_id();
  v_me uuid := public.current_member_id();
  v_result jsonb;
  m public.members;
  v_today date;
  v_start date;
begin
  if v_family is null then return '{"rewards": [], "redemptions": []}'::jsonb; end if;

  select * into m from public.members where id = v_me;
  select (now() at time zone f.timezone)::date, e.starts_on into v_today,v_start
  from public.families f left join public.family_economy e on e.family_id = f.id where f.id = v_family;
  select jsonb_build_object(
    'starts_on',v_start,
    'periods',case when v_start is null then '[]'::jsonb else jsonb_build_array(
      public.reward_period_progress(v_me,'week'), public.reward_period_progress(v_me,'month'),
      public.reward_period_progress(v_me,'quarter'), public.reward_period_progress(v_me,'year')) end,
    'rewards', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.price_coins)
      from (
        select rw.id, rw.title, rw.description, rw.tier, rw.price_coins, rw.stock, rw.illustration, rw.period_type
        from public.rewards rw
        where rw.family_id = v_family and rw.active and public.period_reward_visible(rw,m,v_today)
          and (rw.period_type is null or v_today >= v_start)
          and (rw.stock is null or rw.stock > 0)
      ) r), '[]'::jsonb),
    'redemptions', coalesce((
      select jsonb_agg(to_jsonb(rd) order by rd.created_at desc)
      from (
        select rp.id, rp.status, rp.coins_spent, rp.created_at, rp.period_type,
               rp.period_start, rp.reward_special, rp.used_at,
               rp.member_id=v_me and rp.recipient_id is null and rp.status in ('pending','approved')
                 and rp.used_at is null and coalesce(rp.reward_special,'none')='none' and coalesce(rw.special,'none')='none'
                 and rw.audience_member is null as can_gift,
               case when rp.recipient_id=v_me then 'in' when rp.recipient_id is not null then 'out' end as gift_direction,
               gift_member.display_name as gift_name,
               coalesce(rp.reward_title, rw.title) as title,
               coalesce(rp.reward_illustration, rw.illustration) as illustration
        from public.redemptions rp
        join public.rewards rw on rw.id = rp.reward_id
        left join public.members gift_member
          on gift_member.id=case when rp.recipient_id=v_me then rp.member_id else rp.recipient_id end
        where rp.member_id = v_me or rp.recipient_id = v_me
      ) rd), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

create or replace function public.redeem_reward(p_reward_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.rewards;
  m public.members;
  v_today date;
  v_start date;
  v_progress jsonb;
  v_redemption uuid;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1 for update;
  if not found then raise exception 'not_member'; end if;

  select * into r from public.rewards where id = p_reward_id and active for update;
  if not found then raise exception 'reward_not_found'; end if;
  if r.family_id <> m.family_id then raise exception 'forbidden'; end if;
  select (now() at time zone f.timezone)::date, e.starts_on into v_today, v_start
    from public.families f left join public.family_economy e on e.family_id = f.id where f.id = m.family_id;
  if not public.period_reward_visible(r,m,v_today) then raise exception 'forbidden'; end if;
  if r.period_type is not null then
    v_progress := public.reward_period_progress(m.id,r.period_type);
    if coalesce((v_progress ->> 'used')::boolean,false) then raise exception 'reward_period_used'; end if;
    if not coalesce((v_progress ->> 'eligible')::boolean,false) then raise exception 'reward_period_locked'; end if;
  end if;
  if public.settle_member_economy_bonus(m.id) > 0 then
    select coins into m.coins from public.members where id = m.id;
  end if;
  if r.price_coins > m.coins then raise exception 'not_enough_coins'; end if;
  if r.stock is not null and r.stock <= 0 then raise exception 'out_of_stock'; end if;

  insert into public.redemptions (member_id, reward_id, coins_spent, reward_title, reward_illustration,
    period_type, period_start, reward_special)
  values (m.id,r.id,r.price_coins,r.title,r.illustration,r.period_type,
    nullif(v_progress ->> 'start','')::date,r.special)
  returning id into v_redemption;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (r.family_id, m.id, -r.price_coins, 0, 'reward', 'redemption', v_redemption,
          r.title, 'redeem:' || v_redemption::text, m.id);

  update public.members set coins = coins - r.price_coins where id = m.id;
  if r.stock is not null then
    update public.rewards set stock = stock - 1 where id = r.id;
  end if;

  perform public.push_feed(r.family_id, 'reward_redeemed', m.id, m.id,
    jsonb_build_object('reward', r.title, 'coins', r.price_coins, 'redemption', v_redemption));

  return jsonb_build_object('redemption_id', v_redemption, 'coins_spent', r.price_coins);
end;
$$;

create or replace function public.record_alyosha_grade(
  p_grade integer, p_day date, p_subject text, p_work text
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_actor uuid := public.current_member_id();
  v_family uuid := public.current_family_id();
  v_member uuid;
  v_today date;
  v_subject text := regexp_replace(btrim(coalesce(p_subject,'')),'[[:space:]]+',' ','g');
  v_work text := regexp_replace(btrim(coalesce(p_work,'')),'[[:space:]]+',' ','g');
  v_key text;
  v_note text;
  v_coins integer;
  v_xp integer;
begin
  if v_actor is null or v_family is null then raise exception 'not_member'; end if;
  select id into v_member from public.members
  where family_id=v_family and login='alyosha' and deleted_at is null for update;
  if not found then raise exception 'grade_recipient_not_found'; end if;
  select (now() at time zone timezone)::date into v_today from public.families where id=v_family;
  if p_grade is null or p_grade not in (4,5) or p_day is null or not isfinite(p_day)
    or p_day > v_today or char_length(v_subject) not between 1 and 80 or char_length(v_work)>120
  then raise exception 'invalid_school_grade'; end if;
  v_coins := case p_grade when 5 then 10 else 5 end;
  v_xp := v_coins * 6 / 5;
  v_key := 'school-grade:' || v_member || ':' ||
    md5(jsonb_build_array(p_day,lower(v_subject),lower(v_work))::text);
  v_note := format('Оценка %s · %s · %s',p_grade,v_subject,to_char(p_day,'DD.MM.YYYY'));
  if v_work<>'' then v_note := v_note || ' · ' || v_work; end if;

  insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,note,idempotency_key,created_by)
  values(v_family,v_member,v_coins,v_xp,'bonus','school_grade',v_note,v_key,v_actor)
  on conflict(idempotency_key) do nothing;
  if not found then
    return jsonb_build_object('recorded',false,'coins',0,'xp',0);
  end if;
  update public.members set coins=coins+v_coins,xp_total=xp_total+v_xp where id=v_member;
  return jsonb_build_object('recorded',true,'coins',v_coins,'xp',v_xp);
end;
$$;
revoke all on function public.record_alyosha_grade(integer,date,text,text) from public, anon;
grant execute on function public.record_alyosha_grade(integer,date,text,text) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0035_task_price_corrections.sql
-- ═══════════════════════════════════════════════════════════════

alter table public.assignments add column if not exists fixed_coin_reward boolean not null default false;

-- Сумма отдельного начисления с подтверждёнными корректировками цены.
create or replace function public.task_award_coins(p_award_id bigint,p_original integer)
returns integer language sql stable set search_path=public
as $$
  select coalesce(p_original,0) + coalesce(sum(coins),0)::integer from public.ledger
  where ref_type='task_price' and idempotency_key like 'task-price:%:' || p_award_id::text;
$$;
revoke all on function public.task_award_coins(bigint,integer) from public,anon,authenticated;

create or replace function public.assignment_reward_quote(a public.assignments, p_late boolean, v_helper uuid)
returns table(assignee_coins integer, helper_coins integer)
language plpgsql stable set search_path = public
as $$
declare
  f public.families;
  v_today date;
  v_start date;
  v_mult numeric := 1.0;
  v_coins integer := 0;
  v_helper_coins integer := 0;
  v_extra_used integer := 0;
  v_helper_extra_used integer := 0;
begin
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  select starts_on into v_start from public.family_economy where family_id = a.family_id;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    v_mult := coalesce((f.settings ->> 'event_multiplier')::numeric, 1.0);
    if v_mult <= 0 then v_mult := 1.0; end if;
    if a.economy_daily or a.fixed_coin_reward or a.duration_minutes is not null then
      v_coins := a.weight;
    elsif v_today >= v_start then
      select coalesce(sum(l.coins), 0)::int into v_extra_used
      from public.ledger l join public.assignments x on x.id = l.ref_id
      where l.member_id = a.assignee_id and (l.kind = 'award' or (l.kind = 'adjust' and l.idempotency_key like 'reopen:%'))
        and l.ref_type in ('assignment','task_help')
        and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start, v_today - 6);
      v_coins := greatest(0, least(greatest(2, a.weight), 8, 12 - v_extra_used));
    else
      v_coins := round(a.weight * v_mult);
    end if;
    if v_helper is not null then
      v_helper_coins := floor(v_coins * 0.4)::int;
      if not a.economy_daily and not a.fixed_coin_reward and a.duration_minutes is null and v_today >= v_start then
        select coalesce(sum(l.coins),0)::int into v_helper_extra_used
        from public.ledger l join public.assignments x on x.id = l.ref_id
        where l.member_id = v_helper and (l.kind = 'award' or (l.kind = 'adjust' and l.idempotency_key like 'reopen:%'))
        and l.ref_type in ('assignment','task_help')
          and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start,v_today-6);
        v_helper_coins := greatest(0,least(v_helper_coins,12-v_helper_extra_used));
      end if;
      v_coins := v_coins - v_helper_coins;
    end if;
  end if;
  return query select v_coins, v_helper_coins;
end;
$$;

create or replace function public.reverse_team_task_awards(p_id uuid, p_family uuid, p_actor uuid)
returns table (awarded integer, reversed integer, details jsonb)
language plpgsql security definer set search_path = public
as $$
declare
  entry record;
  v_charge integer;
begin
  awarded := 0;
  reversed := 0;
  details := '[]'::jsonb;
  for entry in
    select l.member_id, public.task_award_coins(l.id,l.coins) as coins, m.coins as wallet, m.display_name
    from public.ledger l join public.members m on m.id = l.member_id and m.family_id = p_family
    join public.assignments a on a.id = p_id
    where l.idempotency_key = public.task_award_key('team-award:' || a.id::text || ':' || l.member_id::text,a.award_round)
      and l.family_id = p_family and l.ref_id = p_id and l.ref_type = 'team_task' and l.kind = 'award'
    order by l.member_id for update of m
  loop
    v_charge := least(entry.coins, entry.wallet);
    if v_charge > 0 then
      insert into public.ledger(family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
      values (p_family, entry.member_id, -v_charge, 0, 'adjust', 'team_task', p_id, 'Отмена совместного дела',
        'team-cancel:' || p_id::text || ':' || entry.member_id::text, p_actor);
      update public.members set coins = coins - v_charge where id = entry.member_id;
    end if;
    awarded := awarded + entry.coins;
    reversed := reversed + v_charge;
    details := details || jsonb_build_array(jsonb_build_object(
      'name', entry.display_name, 'awarded', entry.coins, 'reversed', v_charge, 'balance_after', entry.wallet - v_charge));
  end loop;
  return next;
end;
$$;

create or replace function public.cancel_assignment(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.assignments;
  original public.ledger;
  cancellation public.assignment_cancellations;
  v_helper_award public.ledger;
  v_helper_balance integer;
  v_helper_reversed integer;
  v_actor uuid := public.current_member_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_balance integer;
  v_before integer := 0;
  v_reversed integer := 0;
  v_team_adjustments jsonb := '[]'::jsonb;
begin
  if not public.can_cancel_tasks() then raise exception 'forbidden'; end if;

  select * into a from public.assignments
  where id = p_id and family_id = public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;

  select * into cancellation from public.assignment_cancellations where assignment_id = p_id;
  if found then return to_jsonb(cancellation); end if;

  if char_length(v_reason) not between 1 and 500 then raise exception 'cancellation_reason_required'; end if;

  if a.personal_work_mode = 'together' then
    select result.awarded, result.reversed, result.details into v_before, v_reversed, v_team_adjustments
    from public.reverse_team_task_awards(a.id, a.family_id, v_actor) result;
  else
    select * into original from public.ledger
    where idempotency_key = public.task_award_key('assign:' || a.id::text,a.award_round) and kind = 'award'
      and family_id = a.family_id and member_id = a.assignee_id;
    v_before := greatest(public.task_award_coins(original.id,original.coins), 0);
    select * into v_helper_award from public.ledger
      where idempotency_key = public.task_award_key('help-award:' || a.id::text,a.award_round) and family_id = a.family_id;
    perform id from public.members where id = a.assignee_id or id = v_helper_award.member_id order by id for update;
    if v_helper_award.id is not null then
      select coins into v_helper_balance from public.members where id = v_helper_award.member_id;
      v_helper_reversed := least(public.task_award_coins(v_helper_award.id,v_helper_award.coins),v_helper_balance);
      insert into public.ledger (family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
      values (a.family_id,v_helper_award.member_id,-v_helper_reversed,0,'adjust','task_help',a.id,
        'Отмена награды за помощь: ' || a.title,'cancel-help-award:' || a.id::text,v_actor);
      update public.members set coins = coins - v_helper_reversed where id = v_helper_award.member_id;
    end if;
    if a.assignee_id is not null then
      select coins into v_balance from public.members where id = a.assignee_id for update;
      v_reversed := least(v_before, v_balance);
      if v_reversed > 0 then
        insert into public.ledger (
          family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by
        )
        values (
          a.family_id, a.assignee_id, -v_reversed, 0, 'adjust', 'assignment', a.id,
          'Отмена задачи: ' || a.title, 'cancel:' || a.id::text, v_actor
        );

        update public.members set coins = coins - v_reversed
        where id = a.assignee_id returning coins into v_balance;
      end if;
    end if;
  end if;

  update public.assignments set status = 'cancelled', decided_at = now(), decided_by = v_actor
  where id = a.id;
  insert into public.assignment_cancellations (
    assignment_id, family_id, member_id, cancelled_by, title, reason,
    award_entry_id, coins_awarded, coins_reversed, balance_after, participant_adjustments
  )
  values (
    a.id, a.family_id, case when a.personal_work_mode = 'together' then null else a.assignee_id end,
    v_actor, a.title, v_reason,
    original.id, v_before, v_reversed, v_balance, v_team_adjustments
  )
  returning * into cancellation;

  return to_jsonb(cancellation);
end;
$$;

create or replace function public.return_assignment(p_id uuid,p_destination text,p_status text)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  a public.assignments;
  v_actor uuid := public.current_member_id();
  v_owner boolean := public.can_cancel_tasks();
  v_day date;
  v_assignee uuid;
  v_pool boolean := p_destination='pool';
  v_old_awards public.ledger[];
  v_entry public.ledger;
  v_taken integer;
  v_reversed integer := 0;
  v_result jsonb;
begin
  if v_actor is null then raise exception 'not_member'; end if;
  if p_destination is null or p_destination not in ('work','pool') then raise exception 'invalid_destination'; end if;
  select * into a from public.assignments
  where id=p_id and family_id=public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status is distinct from p_status or a.status not in ('pending','submitted','rejected','approved') then
    raise exception 'task_return_changed';
  end if;
  if a.status='approved' and not v_owner then raise exception 'forbidden'; end if;
  if not v_owner and a.status='submitted' and a.assignee_id is distinct from v_actor then
    raise exception 'forbidden';
  end if;
  if not v_owner and a.status<>'submitted' and a.assignee_id is distinct from v_actor
    and a.created_by is distinct from v_actor and not exists (
      select 1 from public.task_participants where assignment_id=a.id and member_id=v_actor)
  then raise exception 'forbidden'; end if;
  if v_pool and exists(select 1 from public.economy_help where assignment_id=a.id and status in ('open','accepted'))
  then raise exception 'help_already_open'; end if;

  select (now() at time zone timezone)::date into v_day from public.families where id=a.family_id;
  if a.personal_work_mode='together' and a.status='pending' and not v_pool then
    update public.task_participants set finished_at=null
    where assignment_id=a.id and member_id=v_actor and finished_at is not null;
    if not found then raise exception 'task_return_changed'; end if;
    perform public.queue_family_action(a.family_id,v_actor,'task-return-part:' || a.id,'вернул свою часть дела «' || a.title || '» в работу','./#/today','task',array[v_actor]);
    return jsonb_build_object('id',a.id,'status','pending','pool',false,'coins_reversed',0);
  end if;

  if a.personal_work_mode='together' and v_pool and not v_owner and exists (
    select 1 from public.task_participants where assignment_id=a.id and member_id<>v_actor
  ) then raise exception 'task_return_team_active'; end if;

  if a.status='approved' then
    select coalesce(array_agg(l order by l.member_id,l.id),array[]::public.ledger[]) into v_old_awards
    from public.ledger l
    where l.family_id=a.family_id and l.ref_id=a.id and l.kind='award' and l.coins>0
      and case l.ref_type
        when 'assignment' then l.idempotency_key=public.task_award_key('assign:' || a.id::text,a.award_round)
        when 'task_help' then l.idempotency_key=public.task_award_key('help-award:' || a.id::text,a.award_round)
        when 'team_task' then l.idempotency_key=public.task_award_key('team-award:' || a.id::text || ':' || l.member_id::text,a.award_round)
        else false end;
    perform id from public.members where id in (select member_id from unnest(v_old_awards)) order by id for update;
    foreach v_entry in array v_old_awards loop
      select least(coins,public.task_award_coins(v_entry.id,v_entry.coins)) into v_taken from public.members where id=v_entry.member_id;
      insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
      values(a.family_id,v_entry.member_id,-v_taken,0,'adjust',v_entry.ref_type,a.id,
        'Возврат дела: ' || a.title,'reopen:' || v_entry.id::text,v_actor);
      if v_taken>0 then
        update public.members set coins=coins-v_taken where id=v_entry.member_id;
      end if;
      v_reversed := v_reversed + v_taken;
    end loop;
  end if;

  if a.personal_work_mode='together' then
    if v_pool then
      delete from public.task_participants where assignment_id=a.id;
    else
      update public.task_participants set finished_at=null where assignment_id=a.id;
    end if;
  elsif not v_pool then
    v_assignee := coalesce(a.assignee_id,v_actor);
  end if;

  update public.assignments set status='pending',
    assignee_id=case when v_pool then null when a.personal_work_mode='together' then a.assignee_id else v_assignee end,
    due_date=case when a.template_id is null and v_pool then null
      when a.template_id is null and a.due_date < v_day then v_day else a.due_date end,
    due_at=case when (a.template_id is null and v_pool) or a.due_at<now() then null else a.due_at end,
    submitted_at=null,decided_at=null,decided_by=null,coins_awarded=0,xp_awarded=0,
    award_round=a.award_round + case when a.status='approved' then 1 else 0 end
  where id=a.id;

  perform public.push_feed(a.family_id,'task_released',v_actor,a.assignee_id,
    jsonb_build_object('assignment',a.id,'title',a.title,'destination',p_destination,'coins_reversed',v_reversed));
  if a.status <> 'pending' or a.assignee_id is null or not v_pool then
    perform public.queue_family_action(a.family_id,v_actor,'task-return:' || a.id,
      'вернул дело «' || a.title || '» ' || case when v_pool then 'в общий список' else 'в работу' end,
      './#/today','task',array[a.assignee_id,v_actor]);
  end if;
  v_result := jsonb_build_object('id',a.id,'status','pending','pool',v_pool,'coins_reversed',v_reversed);
  return v_result;
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0036_monthly_camp.sql
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.family_camp_votes (
  family_id uuid not null references public.families(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  month_start date not null check (extract(day from month_start) = 1),
  theme text not null check (theme in ('winter','forest','space')),
  primary key (family_id,month_start,member_id)
);
alter table public.family_camp_votes enable row level security;
revoke all on public.family_camp_votes from public,anon,authenticated;

create or replace function public.camp_ballot_month(p_today date)
returns date language sql immutable set search_path=public
as $$
  select (date_trunc('month',p_today::timestamp) + interval '1 month')::date;
$$;

create or replace function public.camp_month_options(p_month date)
returns text[] language sql immutable set search_path=public
as $$
  select case extract(month from p_month)::int % 3
    when 1 then array['winter','forest','space']
    when 2 then array['forest','space','winter']
    else array['space','winter','forest']
  end;
$$;

create or replace function public.family_camp_theme(p_family uuid,p_month date)
returns text language sql stable set search_path=public
as $$
  select case when p_month=date '2026-12-01'
    then public.family_route_theme(p_family,date '2026-12-07')
    else (
      select option.theme
      from unnest(public.camp_month_options(p_month)) with ordinality as option(theme,position)
      left join public.family_camp_votes v on v.family_id=p_family and v.month_start=p_month and v.theme=option.theme
      group by option.theme,option.position
      order by count(v.member_id) desc,option.position limit 1
    )
  end;
$$;

create or replace function public.my_camp_ballot()
returns jsonb language sql stable security definer set search_path=public
as $$
  with me as (
    select m.id,m.family_id,date_trunc('month',now() at time zone f.timezone)::date as current_month,
      public.camp_ballot_month((now() at time zone f.timezone)::date) as next_month
    from public.members m join public.families f on f.id=m.family_id
    where m.id=public.current_member_id()
  )
  select jsonb_build_object(
    'current_theme',public.family_camp_theme(me.family_id,me.current_month),
    'month_start',me.next_month,
    'my_vote',(select v.theme from public.family_camp_votes v where v.family_id=me.family_id
      and v.month_start=me.next_month and v.member_id=me.id),
    'options',(
      select jsonb_agg(jsonb_build_object('theme',o.theme,'votes',o.votes) order by o.position)
      from (
        select option.theme,option.position,count(v.member_id) as votes
        from unnest(public.camp_month_options(me.next_month)) with ordinality as option(theme,position)
        left join public.family_camp_votes v on v.family_id=me.family_id and v.month_start=me.next_month and v.theme=option.theme
        group by option.theme,option.position
      ) o
    )
  ) from me;
$$;

create or replace function public.vote_family_camp(p_month date,p_theme text)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  v_member uuid:=public.current_member_id();
  v_family uuid;
  v_next date;
begin
  select m.family_id,public.camp_ballot_month((clock_timestamp() at time zone f.timezone)::date)
    into v_family,v_next
  from public.members m join public.families f on f.id=m.family_id where m.id=v_member;
  if not found then raise exception 'not_member'; end if;
  if p_month is distinct from v_next then raise exception 'Голосование за этот месяц закрыто'; end if;
  if p_theme is null or not (p_theme=any(public.camp_month_options(v_next))) then
    raise exception 'Этой темы нет в голосовании';
  end if;

  insert into public.family_camp_votes(family_id,member_id,month_start,theme)
  values(v_family,v_member,v_next,p_theme)
  on conflict(family_id,month_start,member_id) do update set theme=excluded.theme;
  return public.my_camp_ballot();
end;
$$;

-- Учитываем закрытые вовремя ежедневные дела и помощников один раз.
create or replace function public.camp_month_tasks(p_family uuid,p_month date)
returns table(id uuid,due_date date,assignee_id uuid,team boolean,done boolean,waiting boolean)
language sql stable set search_path=public
as $$
  select a.id,a.due_date,a.assignee_id,a.personal_work_mode is not distinct from 'together',
    coalesce(a.status='approved' and coalesce(a.submitted_at,a.decided_at)<=d.deadline,false),
    coalesce(a.status='submitted' and a.submitted_at<=d.deadline,false)
  from public.assignments a join public.families f on f.id=a.family_id
  cross join lateral (select public.economy_task_due(a.due_date,a.due_at,f.timezone) as deadline) d
  where a.family_id=p_family and a.economy_daily and a.status<>'cancelled'
    and a.due_date>=p_month and a.due_date<(p_month+interval '1 month')::date;
$$;

create or replace function public.camp_month_credit(p_family uuid,p_month date)
returns table(member_id uuid,tasks integer,days integer)
language sql stable set search_path=public
as $$
  with completed as (
    select * from public.camp_month_tasks(p_family,p_month) where done
  ),
  participants as (
    select c.id,c.due_date,c.assignee_id as member_id from completed c where not c.team and c.assignee_id is not null
    union
    select c.id,c.due_date,t.member_id from completed c
    join public.task_participants t on t.assignment_id=c.id and t.finished_at is not null where c.team
    union
    select c.id,c.due_date,h.helper_id from completed c
    join public.economy_help h on h.assignment_id=c.id and h.status='accepted' and h.helper_id is not null
  )
  select p.member_id,count(*)::integer,count(distinct p.due_date)::integer
  from participants p group by p.member_id;
$$;

create or replace function public.camp_postcard_target()
returns integer language sql immutable set search_path=public
as $$ select 45; $$;

create or replace function public.my_monthly_camp()
returns jsonb language sql stable security definer set search_path=public
as $$
  with me as (
    select m.id,m.family_id,date_trunc('month',now() at time zone f.timezone)::date as month_start
    from public.members m join public.families f on f.id=m.family_id where m.id=public.current_member_id()
  )
  select jsonb_build_object('goal_id',g.reward_id,'month',jsonb_build_object(
    'start',m.month_start,'end',(m.month_start+interval '1 month')::date-1,
    'done',s.done,'waiting',s.waiting,'target',public.camp_postcard_target(),
    'personal_days',coalesce(c.days,0),'personal_target',8
  ))
  from me m left join public.member_reward_goals g on g.member_id=m.id
  left join lateral (select count(*) filter(where t.done) as done,count(*) filter(where t.waiting) as waiting
    from public.camp_month_tasks(m.family_id,m.month_start) t) s on true
  left join lateral (select days from public.camp_month_credit(m.family_id,m.month_start) where member_id=m.id) c on true;
$$;

create or replace function public.my_camp_album()
returns jsonb language sql stable security definer set search_path=public
as $$
  with family as (
    select f.id,f.timezone,date_trunc('month',now() at time zone f.timezone)::date as month_start
    from public.families f where f.id=public.current_family_id()
  ),
  completed as (
    select f.id,f.timezone,months.month_start::date as first_day,
      (months.month_start+interval '1 month')::date-1 as last_day,
      s.done,s.planned
    from family f cross join lateral generate_series(timestamp '2026-12-01',
      f.month_start-interval '1 month',interval '1 month') months(month_start)
    cross join lateral (
      select count(*) filter(where t.done) as done,count(*) as planned
      from public.camp_month_tasks(f.id,months.month_start::date) t
    ) s where s.done>=public.camp_postcard_target()
  ),
  cards as (
    select p.first_day,jsonb_build_object('period','month','start',p.first_day,'end',p.last_day,
      'theme',public.family_camp_theme(p.id,p.first_day),'done',p.done,'planned',p.planned,
      'members',coalesce((
        select jsonb_agg(jsonb_build_object('name',m.display_name,'tasks',coalesce(c.tasks,0),
          'days',coalesce(c.days,0)) order by m.display_name,m.id)
        from public.members m
        left join public.camp_month_credit(p.id,p.first_day) c on c.member_id=m.id
        where m.family_id=p.id and ((m.deleted_at is null and (m.created_at at time zone p.timezone)::date<=p.last_day)
          or c.member_id is not null)
      ),'[]'::jsonb)) as card
    from completed p
    union all
    select (w->>'week_start')::date,
      w-'week_start'-'week_end'||jsonb_build_object('period','week','start',w->>'week_start','end',w->>'week_end')
    from jsonb_array_elements(public.my_route_album()) w where (w->>'week_end')::date<date '2026-12-11'
  )
  select coalesce(jsonb_agg(card order by first_day desc),'[]'::jsonb) from cards;
$$;

revoke all on function public.camp_ballot_month(date),public.camp_month_options(date),
  public.family_camp_theme(uuid,date),public.camp_month_tasks(uuid,date),
  public.camp_month_credit(uuid,date),public.camp_postcard_target() from public,anon,authenticated;
revoke all on function public.my_camp_ballot(),public.vote_family_camp(date,text),
  public.my_monthly_camp(),public.my_camp_album() from public,anon;
grant execute on function public.my_camp_ballot(),public.vote_family_camp(date,text),
  public.my_monthly_camp(),public.my_camp_album() to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0037_legacy_task_price_corrections.sql
-- ═══════════════════════════════════════════════════════════════

-- Ранние ручные доплаты относятся только к исходному циклу закрытия дела.
create or replace function public.task_award_coins(p_award_id bigint,p_original integer)
returns integer language sql stable set search_path=public
as $$
  select coalesce(p_original,0)
    + coalesce((select sum(c.coins) from public.ledger c
      where c.ref_type='task_price' and c.idempotency_key like 'task-price:%:' || p_award_id::text),0)::integer
    + coalesce((
      select sum(c.coins) from public.ledger a join public.ledger c
        on c.family_id=a.family_id and c.member_id=a.member_id and c.ref_id=a.ref_id
      where a.id=p_award_id and a.kind='award' and a.ref_type='assignment'
        and a.idempotency_key='assign:' || a.ref_id
        and c.kind='adjust' and c.ref_type='assignment'
        and c.idempotency_key like 'papa-price-correction:' || a.ref_id || ':%'
    ),0)::integer;
$$;

create or replace function public.return_assignment(p_id uuid,p_destination text,p_status text)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  a public.assignments;
  v_actor uuid := public.current_member_id();
  v_owner boolean := public.can_cancel_tasks();
  v_day date;
  v_assignee uuid;
  v_pool boolean := p_destination='pool';
  v_old_awards public.ledger[];
  v_entry public.ledger;
  v_taken integer;
  v_reversed integer := 0;
  v_result jsonb;
begin
  if v_actor is null then raise exception 'not_member'; end if;
  if p_destination is null or p_destination not in ('work','pool') then raise exception 'invalid_destination'; end if;
  select * into a from public.assignments
  where id=p_id and family_id=public.current_family_id() for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.status is distinct from p_status or a.status not in ('pending','submitted','rejected','approved') then
    raise exception 'task_return_changed';
  end if;
  if a.status='approved' and not v_owner then raise exception 'forbidden'; end if;
  if not v_owner and a.status='submitted' and a.assignee_id is distinct from v_actor then
    raise exception 'forbidden';
  end if;
  if not v_owner and a.status<>'submitted' and a.assignee_id is distinct from v_actor
    and a.created_by is distinct from v_actor and not exists (
      select 1 from public.task_participants where assignment_id=a.id and member_id=v_actor)
  then raise exception 'forbidden'; end if;
  if v_pool and exists(select 1 from public.economy_help where assignment_id=a.id and status in ('open','accepted'))
  then raise exception 'help_already_open'; end if;

  select (now() at time zone timezone)::date into v_day from public.families where id=a.family_id;
  if a.personal_work_mode='together' and a.status='pending' and not v_pool then
    update public.task_participants set finished_at=null
    where assignment_id=a.id and member_id=v_actor and finished_at is not null;
    if not found then raise exception 'task_return_changed'; end if;
    perform public.queue_family_action(a.family_id,v_actor,'task-return-part:' || a.id,'вернул свою часть дела «' || a.title || '» в работу','./#/today','task',array[v_actor]);
    return jsonb_build_object('id',a.id,'status','pending','pool',false,'coins_reversed',0);
  end if;

  if a.personal_work_mode='together' and v_pool and not v_owner and exists (
    select 1 from public.task_participants where assignment_id=a.id and member_id<>v_actor
  ) then raise exception 'task_return_team_active'; end if;

  if a.status='approved' then
    select coalesce(array_agg(l order by l.member_id,l.id),array[]::public.ledger[]) into v_old_awards
    from public.ledger l
    where l.family_id=a.family_id and l.ref_id=a.id and l.kind='award'
      and public.task_award_coins(l.id,l.coins)>0
      and case l.ref_type
        when 'assignment' then l.idempotency_key=public.task_award_key('assign:' || a.id::text,a.award_round)
        when 'task_help' then l.idempotency_key=public.task_award_key('help-award:' || a.id::text,a.award_round)
        when 'team_task' then l.idempotency_key=public.task_award_key('team-award:' || a.id::text || ':' || l.member_id::text,a.award_round)
        else false end;
    perform id from public.members where id in (select member_id from unnest(v_old_awards)) order by id for update;
    foreach v_entry in array v_old_awards loop
      select least(coins,public.task_award_coins(v_entry.id,v_entry.coins)) into v_taken from public.members where id=v_entry.member_id;
      insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
      values(a.family_id,v_entry.member_id,-v_taken,0,'adjust',v_entry.ref_type,a.id,
        'Возврат дела: ' || a.title,'reopen:' || v_entry.id::text,v_actor);
      if v_taken>0 then
        update public.members set coins=coins-v_taken where id=v_entry.member_id;
      end if;
      v_reversed := v_reversed + v_taken;
    end loop;
  end if;

  if a.personal_work_mode='together' then
    if v_pool then
      delete from public.task_participants where assignment_id=a.id;
    else
      update public.task_participants set finished_at=null where assignment_id=a.id;
    end if;
  elsif not v_pool then
    v_assignee := coalesce(a.assignee_id,v_actor);
  end if;

  update public.assignments set status='pending',
    assignee_id=case when v_pool then null when a.personal_work_mode='together' then a.assignee_id else v_assignee end,
    due_date=case when a.template_id is null and v_pool then null
      when a.template_id is null and a.due_date < v_day then v_day else a.due_date end,
    due_at=case when (a.template_id is null and v_pool) or a.due_at<now() then null else a.due_at end,
    submitted_at=null,decided_at=null,decided_by=null,coins_awarded=0,xp_awarded=0,
    award_round=a.award_round + case when a.status='approved' then 1 else 0 end
  where id=a.id;

  perform public.push_feed(a.family_id,'task_released',v_actor,a.assignee_id,
    jsonb_build_object('assignment',a.id,'title',a.title,'destination',p_destination,'coins_reversed',v_reversed));
  if a.status <> 'pending' or a.assignee_id is null or not v_pool then
    perform public.queue_family_action(a.family_id,v_actor,'task-return:' || a.id,
      'вернул дело «' || a.title || '» ' || case when v_pool then 'в общий список' else 'в работу' end,
      './#/today','task',array[a.assignee_id,v_actor]);
  end if;
  v_result := jsonb_build_object('id',a.id,'status','pending','pool',v_pool,'coins_reversed',v_reversed);
  return v_result;
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0038_camp_decor.sql
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.camp_decor_catalog (
  code text primary key,
  title text not null,
  price_coins integer not null check (price_coins>=0),
  xp_required integer not null check (xp_required>=0),
  sort_order smallint not null,
  check (price_coins=0 or xp_required=0)
);

insert into public.camp_decor_catalog(code,title,price_coins,xp_required,sort_order) values
  ('pennant','Флажок следопыта',0,0,1),
  ('lantern','Лагерный фонарь',12,0,2),
  ('chest','Дорожный сундук',24,0,3),
  ('tent','Зелёная палатка',40,0,4),
  ('fire','Костёр у тропы',0,100,5),
  ('beacon','Маяк экспедиции',0,260,6)
on conflict (code) do nothing;

create table if not exists public.camp_decor_owned (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  code text not null references public.camp_decor_catalog(code),
  unique (member_id,code)
);

create table if not exists public.camp_decor_placements (
  item_id uuid not null references public.camp_decor_owned(id) on delete cascade,
  family_id uuid not null references public.families(id) on delete cascade,
  theme text not null check (theme in ('winter','forest','space')),
  slot smallint not null check (slot between 1 and 15),
  primary key (item_id,theme),
  unique (family_id,theme,slot)
);

alter table public.camp_decor_catalog enable row level security;
alter table public.camp_decor_owned enable row level security;
alter table public.camp_decor_placements enable row level security;
revoke all on public.camp_decor_catalog,public.camp_decor_owned,public.camp_decor_placements
  from public,anon,authenticated;

create or replace function public.my_camp_decor(p_theme text)
returns jsonb language sql stable security definer set search_path=public
as $$
  select jsonb_build_object(
    'catalog',coalesce((
      select jsonb_agg(jsonb_build_object('code',c.code,'title',c.title,'price_coins',c.price_coins,
        'xp_required',c.xp_required,'item_id',o.id) order by c.sort_order)
      from public.camp_decor_catalog c
      left join public.camp_decor_owned o on o.code=c.code and o.member_id=me.id
    ),'[]'::jsonb),
    'placements',coalesce((
      select jsonb_agg(jsonb_build_object('item_id',o.id,'code',c.code,'title',c.title,'slot',p.slot,
        'owner_id',m.id,'owner_name',m.display_name,'avatar_url',m.avatar_url,'emoji',m.emoji,'color',m.color)
        order by p.slot)
      from public.camp_decor_placements p
      join public.camp_decor_owned o on o.id=p.item_id
      join public.camp_decor_catalog c on c.code=o.code
      join public.members m on m.id=o.member_id and m.family_id=me.family_id and m.deleted_at is null
      where p.family_id=me.family_id and p.theme=p_theme
    ),'[]'::jsonb)
  )
  from public.members me where me.id=public.current_member_id();
$$;

create or replace function public.claim_camp_decor(p_code text)
returns uuid language plpgsql security definer set search_path=public
as $$
declare
  m public.members;
  c public.camp_decor_catalog;
  v_item uuid;
begin
  select * into m from public.members where id=public.current_member_id() and deleted_at is null for update;
  if not found then raise exception 'not_member'; end if;
  select * into c from public.camp_decor_catalog where code=p_code;
  if not found then raise exception 'camp_decor_not_found'; end if;
  select id into v_item from public.camp_decor_owned where member_id=m.id and code=c.code;
  if found then return v_item; end if;
  if m.xp_total<c.xp_required then raise exception 'camp_decor_not_enough_xp'; end if;
  if c.price_coins>0 and public.settle_member_economy_bonus(m.id)>0 then
    select coins into m.coins from public.members where id=m.id;
  end if;
  if m.coins<c.price_coins then raise exception 'not_enough_coins'; end if;

  insert into public.camp_decor_owned(member_id,code)
  values(m.id,c.code) returning id into v_item;
  if c.price_coins>0 then
    update public.members set coins=coins-c.price_coins where id=m.id;
    insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
    values(m.family_id,m.id,-c.price_coins,0,'reward','camp_decor',v_item,
      'Предмет для лагеря: ' || c.title,'camp-decor:' || v_item,m.id);
  end if;
  return v_item;
end;
$$;

create or replace function public.place_camp_decor(p_item uuid,p_theme text,p_slot integer)
returns void language plpgsql security definer set search_path=public
as $$
declare
  v_member uuid:=public.current_member_id();
  v_family uuid:=public.current_family_id();
begin
  if v_member is null or v_family is null then raise exception 'not_member'; end if;
  if p_theme is null or p_theme not in ('winter','forest','space')
    or (p_slot is not null and p_slot not between 1 and 15)
  then raise exception 'camp_decor_bad_spot'; end if;
  perform id from public.camp_decor_owned where id=p_item and member_id=v_member for update;
  if not found then raise exception 'camp_decor_not_owned'; end if;

  if p_slot is null then
    delete from public.camp_decor_placements where item_id=p_item and family_id=v_family and theme=p_theme;
    return;
  end if;

  -- Места удалённых или переведённых участников снова доступны семье.
  delete from public.camp_decor_placements p using public.camp_decor_owned o,public.members m
  where p.family_id=v_family and p.theme=p_theme and p.slot=p_slot
    and o.id=p.item_id and m.id=o.member_id and (m.deleted_at is not null or m.family_id<>v_family);
  begin
    insert into public.camp_decor_placements(item_id,family_id,theme,slot)
    values(p_item,v_family,p_theme,p_slot)
    on conflict(item_id,theme) do update set family_id=excluded.family_id,slot=excluded.slot
    where camp_decor_placements.family_id=excluded.family_id;
    if not found then raise exception 'camp_decor_not_owned'; end if;
  exception when unique_violation then
    raise exception 'camp_decor_spot_taken';
  end;
end;
$$;

revoke all on function public.my_camp_decor(text),public.claim_camp_decor(text),
  public.place_camp_decor(uuid,text,integer) from public,anon;
grant execute on function public.my_camp_decor(text),public.claim_camp_decor(text),
  public.place_camp_decor(uuid,text,integer) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0039_monthly_camp_decor.sql
-- ═══════════════════════════════════════════════════════════════

alter table public.camp_decor_owned add column if not exists earned_month date
  check (extract(day from earned_month)=1);
alter table public.camp_decor_owned add column if not exists milestone integer
  check (milestone>0);
alter table public.camp_decor_owned drop constraint if exists camp_decor_owned_member_id_code_key;
create unique index if not exists camp_decor_owned_month_milestone_idx
  on public.camp_decor_owned(member_id,earned_month,milestone) where earned_month is not null;
create unique index if not exists camp_decor_owned_legacy_code_idx
  on public.camp_decor_owned(member_id,code) where earned_month is null;

update public.camp_decor_catalog set price_coins=0,xp_required=sort_order*20
where price_coins<>0 or xp_required<>sort_order*20;

-- Ранее полученные предметы остаются у владельцев. Возмещаем только прежние списания за декор.
with refunded as (
  insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key)
  select l.family_id,l.member_id,-l.coins,0,'adjust','camp_decor_refund',l.ref_id,
    'Возврат монет за предмет лагеря','camp-decor-refund:' || l.id
  from public.ledger l join public.members m on m.id=l.member_id and m.family_id=l.family_id
  where l.ref_type='camp_decor' and l.kind='reward' and l.coins<0
  on conflict(idempotency_key) do nothing returning member_id,coins
), totals as (
  select member_id,sum(coins)::integer as amount from refunded group by member_id
)
update public.members m set coins=m.coins+t.amount from totals t where m.id=t.member_id;

create or replace function public.camp_decor_xp_step()
returns integer language sql immutable set search_path=public
as $$ select 20; $$;

create or replace function public.camp_decor_month_progress(p_member uuid,p_at timestamptz)
returns table(month_start date,earned_xp integer)
language sql stable set search_path=public
as $$
  select d.month_start::date,greatest(0,coalesce((
    select sum(l.xp) from public.ledger l where l.member_id=m.id and l.family_id=m.family_id
      and l.created_at>=(d.month_start at time zone f.timezone)
      and l.created_at<=p_at
  ),0))::integer
  from public.members m join public.families f on f.id=m.family_id
  cross join lateral (select date_trunc('month',p_at at time zone f.timezone) as month_start) d
  where m.id=p_member and m.deleted_at is null;
$$;

create or replace function public.camp_decor_next_milestone(p_member uuid,p_month date,p_code text)
returns integer language sql stable set search_path=public
as $$
  select c.sort_order + (
    select count(*)::integer from public.camp_decor_owned o
    where o.member_id=p_member and o.earned_month=p_month and o.code=c.code
  ) * (select count(*)::integer from public.camp_decor_catalog)
  from public.camp_decor_catalog c where c.code=p_code;
$$;

-- Положение в процентах сохраняется при любом размере картинки.
alter table public.camp_decor_placements add column if not exists x_percent smallint
  check (x_percent between 6 and 94);
alter table public.camp_decor_placements add column if not exists y_percent smallint
  check (y_percent between 10 and 90);
alter table public.camp_decor_placements alter column slot drop not null;
update public.camp_decor_placements set
  x_percent=10+((slot-1)%5)*20,y_percent=23+((slot-1)/5)*26
where x_percent is null and slot is not null;
alter table public.camp_decor_placements alter column x_percent set not null;
alter table public.camp_decor_placements alter column y_percent set not null;

alter table public.camp_decor_catalog add column if not exists coin_extra smallint not null default 0;
alter table public.camp_decor_catalog add column if not exists xp_extra smallint not null default 0;
alter table public.camp_decor_catalog add column if not exists coin_percent smallint not null default 0;
alter table public.camp_decor_catalog add column if not exists xp_percent smallint not null default 0;
alter table public.camp_decor_catalog add column if not exists effect text not null default '';
update public.camp_decor_catalog c set
  coin_extra=b.coin_extra,xp_extra=b.xp_extra,coin_percent=b.coin_percent,xp_percent=b.xp_percent,effect=b.effect
from (values
  ('pennant',1,0,0,0,'+1 монета за дело'),
  ('lantern',0,2,0,0,'+2 опыта за дело'),
  ('chest',0,0,25,0,'+25% монет за дело'),
  ('tent',0,0,0,50,'+50% опыта за дело'),
  ('fire',0,0,0,100,'Удваивает опыт за дело'),
  ('beacon',0,0,100,0,'Удваивает монеты за дело')
) b(code,coin_extra,xp_extra,coin_percent,xp_percent,effect) where c.code=b.code;

create or replace function public.position_camp_decor(p_item uuid,p_theme text,p_x integer,p_y integer)
returns void language plpgsql security definer set search_path=public
as $$
declare
  v_member uuid:=public.current_member_id();
  v_family uuid:=public.current_family_id();
begin
  if v_member is null or v_family is null then raise exception 'not_member'; end if;
  if p_theme is null or p_theme not in ('winter','forest','space')
    or (p_x is null)<>(p_y is null)
    or (p_x is not null and (p_x not between 6 and 94 or p_y not between 10 and 90))
  then raise exception 'camp_decor_bad_spot'; end if;
  perform id from public.camp_decor_owned where id=p_item and member_id=v_member for update;
  if not found then raise exception 'camp_decor_not_owned'; end if;

  if p_x is null then
    delete from public.camp_decor_placements where item_id=p_item and family_id=v_family and theme=p_theme;
    return;
  end if;

  -- Два владельца не займут соседние точки одновременно.
  perform id from public.families where id=v_family for update;
  if exists (
    select 1 from public.camp_decor_placements p
    join public.camp_decor_owned o on o.id=p.item_id
    join public.members m on m.id=o.member_id and m.family_id=v_family and m.deleted_at is null
    where p.family_id=v_family and p.theme=p_theme and p.item_id<>p_item
      and abs(p.x_percent-p_x)<14 and abs(p.y_percent-p_y)<22
  ) then raise exception 'camp_decor_spot_taken'; end if;

  insert into public.camp_decor_placements(item_id,family_id,theme,x_percent,y_percent)
  values(p_item,v_family,p_theme,p_x,p_y)
  on conflict(item_id,theme) do update set family_id=excluded.family_id,slot=null,
    x_percent=excluded.x_percent,y_percent=excluded.y_percent;
end;
$$;

create or replace function public.place_camp_decor(p_item uuid,p_theme text,p_slot integer)
returns void language plpgsql security definer set search_path=public
as $$
begin
  if p_slot is not null and p_slot not between 1 and 15 then raise exception 'camp_decor_bad_spot'; end if;
  perform public.position_camp_decor(p_item,p_theme,10+((p_slot-1)%5)*20,23+((p_slot-1)/5)*26);
end;
$$;

create or replace function public.camp_decor_task_reward(p_member uuid,p_coins integer,p_xp integer)
returns table(coins integer,xp integer)
language sql stable set search_path=public
as $$
  with active as (
    select c.coin_extra,c.xp_extra,c.coin_percent,c.xp_percent
    from public.members m join public.families f on f.id=m.family_id
    cross join lateral (select date_trunc('month',now() at time zone f.timezone)::date as month_start) d
    join public.camp_decor_owned o on o.member_id=m.id and o.earned_month=d.month_start
    join public.camp_decor_placements p on p.item_id=o.id and p.family_id=m.family_id
      and p.theme=public.family_camp_theme(m.family_id,d.month_start)
    join public.camp_decor_catalog c on c.code=o.code
    where m.id=p_member and m.deleted_at is null
  )
  select p_coins+case when p_coins>0 then coalesce(max(greatest(coin_extra,ceil(p_coins*coin_percent/100.0)::integer)),0) else 0 end,
         p_xp+case when p_xp>0 then coalesce(max(greatest(xp_extra,ceil(p_xp*xp_percent/100.0)::integer)),0) else 0 end
  from active;
$$;

revoke all on function public.position_camp_decor(uuid,text,integer,integer) from public,anon;
grant execute on function public.position_camp_decor(uuid,text,integer,integer) to authenticated;
revoke all on function public.camp_decor_task_reward(uuid,integer,integer) from public,anon,authenticated;

create or replace function public.my_camp_decor(p_theme text)
returns jsonb language sql stable security definer set search_path=public
as $$
  select jsonb_build_object(
    'month_start',progress.month_start,'earned_xp',progress.earned_xp,'xp_step',public.camp_decor_xp_step(),
    'catalog',coalesce((
      select jsonb_agg(jsonb_build_object('code',c.code,'title',c.title,'milestone',c.milestone,
        'xp_required',c.milestone*public.camp_decor_xp_step(),'effect',c.effect) order by c.milestone)
      from (
        select catalog.code,catalog.title,catalog.effect,public.camp_decor_next_milestone(me.id,progress.month_start,catalog.code) as milestone
        from public.camp_decor_catalog catalog
      ) c
    ),'[]'::jsonb),
    'inventory',coalesce((
      select jsonb_agg(jsonb_build_object('code',c.code,'title',c.title,'item_id',o.id,
        'earned_month',o.earned_month,'earned_at_xp',o.milestone*public.camp_decor_xp_step(),'effect',c.effect)
        order by o.earned_month desc nulls last,o.milestone,c.sort_order)
      from public.camp_decor_owned o join public.camp_decor_catalog c on c.code=o.code
      where o.member_id=me.id
    ),'[]'::jsonb),
    'placements',coalesce((
      select jsonb_agg(jsonb_build_object('item_id',o.id,'code',c.code,'title',c.title,'slot',coalesce(p.slot,
          greatest(0,least(4,round((p.x_percent-10)/20.0)::integer))+
          greatest(0,least(2,round((p.y_percent-23)/26.0)::integer))*5+1),
        'x',p.x_percent,'y',p.y_percent,'effect',c.effect,
        'active',coalesce(o.earned_month=progress.month_start and p.theme=public.family_camp_theme(me.family_id,progress.month_start),false),
        'owner_id',m.id,'owner_name',m.display_name,'avatar_url',m.avatar_url,'emoji',m.emoji,'color',m.color)
        order by p.slot)
      from public.camp_decor_placements p
      join public.camp_decor_owned o on o.id=p.item_id
      join public.camp_decor_catalog c on c.code=o.code
      join public.members m on m.id=o.member_id and m.family_id=me.family_id and m.deleted_at is null
      where p.family_id=me.family_id and p.theme=p_theme
    ),'[]'::jsonb)
  )
  from public.members me cross join lateral public.camp_decor_month_progress(me.id,now()) progress
  where me.id=public.current_member_id();
$$;

drop function if exists public.claim_camp_decor(text);

create or replace function public.claim_month_camp_decor(p_month date,p_milestone integer)
returns uuid language plpgsql security definer set search_path=public
as $$
declare
  v_member uuid:=public.current_member_id();
  v_month date;
  v_xp integer;
  v_step integer:=public.camp_decor_xp_step();
  v_count integer;
  v_code text;
  v_item uuid;
begin
  perform id from public.members where id=v_member and deleted_at is null for update;
  if not found then raise exception 'not_member'; end if;
  select month_start,earned_xp into v_month,v_xp from public.camp_decor_month_progress(v_member,clock_timestamp());
  if v_month is distinct from p_month then raise exception 'camp_decor_month_changed'; end if;
  if p_milestone is null or p_milestone<1 then raise exception 'camp_decor_not_found'; end if;

  select id into v_item from public.camp_decor_owned
  where member_id=v_member and earned_month=v_month and milestone=p_milestone;
  if found then return v_item; end if;
  if p_milestone>v_xp/v_step then raise exception 'camp_decor_not_enough_xp'; end if;
  select count(*)::integer into v_count from public.camp_decor_catalog;
  if v_count=0 then raise exception 'camp_decor_not_found'; end if;
  select code into v_code from public.camp_decor_catalog where sort_order=(p_milestone-1)%v_count+1;
  if not found then raise exception 'camp_decor_not_found'; end if;
  if p_milestone<>public.camp_decor_next_milestone(v_member,v_month,v_code)
  then raise exception 'camp_decor_claim_earlier'; end if;

  insert into public.camp_decor_owned(member_id,code,earned_month,milestone)
  values(v_member,v_code,v_month,p_milestone) returning id into v_item;
  return v_item;
end;
$$;

revoke all on function public.camp_decor_xp_step(),public.camp_decor_month_progress(uuid,timestamptz),
  public.camp_decor_next_milestone(uuid,date,text) from public,anon,authenticated;
revoke all on function public.claim_month_camp_decor(date,integer) from public,anon;
grant execute on function public.claim_month_camp_decor(date,integer) to authenticated;

create or replace function public.assignment_base_reward_quote(a public.assignments, p_late boolean, v_helper uuid)
returns table(assignee_coins integer, helper_coins integer)
language plpgsql stable set search_path = public
as $$
declare
  f public.families;
  v_today date;
  v_start date;
  v_mult numeric := 1.0;
  v_coins integer := 0;
  v_helper_coins integer := 0;
  v_extra_used integer := 0;
  v_helper_extra_used integer := 0;
begin
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  select starts_on into v_start from public.family_economy where family_id = a.family_id;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    v_mult := coalesce((f.settings ->> 'event_multiplier')::numeric, 1.0);
    if v_mult <= 0 then v_mult := 1.0; end if;
    if a.economy_daily or a.fixed_coin_reward or a.duration_minutes is not null then
      v_coins := a.weight;
    elsif v_today >= v_start then
      select coalesce(sum(l.coins), 0)::int into v_extra_used
      from public.ledger l join public.assignments x on x.id = l.ref_id
      where l.member_id = a.assignee_id and (l.kind = 'award' or (l.kind = 'adjust' and l.idempotency_key like 'reopen:%'))
        and l.ref_type in ('assignment','task_help')
        and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start, v_today - 6);
      v_coins := greatest(0, least(greatest(2, a.weight), 8, 12 - v_extra_used));
    else
      v_coins := round(a.weight * v_mult);
    end if;
    if v_helper is not null then
      v_helper_coins := floor(v_coins * 0.4)::int;
      if not a.economy_daily and not a.fixed_coin_reward and a.duration_minutes is null and v_today >= v_start then
        select coalesce(sum(l.coins),0)::int into v_helper_extra_used
        from public.ledger l join public.assignments x on x.id = l.ref_id
        where l.member_id = v_helper and (l.kind = 'award' or (l.kind = 'adjust' and l.idempotency_key like 'reopen:%'))
        and l.ref_type in ('assignment','task_help')
          and not x.economy_daily and (l.created_at at time zone f.timezone)::date >= greatest(v_start,v_today-6);
        v_helper_coins := greatest(0,least(v_helper_coins,12-v_helper_extra_used));
      end if;
      v_coins := v_coins - v_helper_coins;
    end if;
  end if;
  return query select v_coins, v_helper_coins;
end;
$$;

create or replace function public.assignment_reward_quote(a public.assignments,p_late boolean,v_helper uuid)
returns table (assignee_coins integer,helper_coins integer)
language sql stable set search_path=public
as $$
  select owner.coins,helper.coins
  from public.assignment_base_reward_quote(a,p_late,v_helper) q
  cross join lateral public.camp_decor_task_reward(a.assignee_id,q.assignee_coins,0) owner
  cross join lateral public.camp_decor_task_reward(v_helper,q.helper_coins,0) helper;
$$;
revoke all on function public.assignment_base_reward_quote(public.assignments,boolean,uuid)
  from public,anon,authenticated;

create or replace function public.award_internal(
  p_assignment uuid,
  p_by uuid,
  p_late boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.assignments;
  m record;
  f record;
  s record;
  v_coins int := 0;
  v_xp int := 0;
  v_age numeric := 1.0;
  v_streak int := 0;
  v_today date;
  v_inserted int := 0;
  v_helper uuid;
  v_helper_coins int := 0;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if a.personal_work_mode = 'together' then raise exception 'team_join_first'; end if;
  if a.status = 'approved' then return; end if;

  select helper_id into v_helper from public.economy_help
    where assignment_id = a.id and status = 'accepted';
  perform id from public.members where id = a.assignee_id or id = v_helper order by id for update;
  select * into m from public.members where id = a.assignee_id;
  if not found then raise exception 'member_not_found'; end if;
  select * into f from public.families where id = a.family_id;
  v_today := (now() at time zone f.timezone)::date;
  if a.economy_daily then
    p_late := coalesce(a.submitted_at, now()) > public.economy_task_due(a.due_date, a.due_at, f.timezone);
  end if;

  -- Долг (duty) и опоздание оплачиваются нулём баллов — по правилам игры.
  if a.kind <> 'duty' and a.weight > 0 and not p_late then
    select * into s from public.streaks where member_id = a.assignee_id;
    if found and s.last_day = v_today then
      v_streak := greatest(s.current, 1);
    elsif found and s.last_day = v_today - 1 then
      v_streak := s.current + 1;
    else
      v_streak := 1;
    end if;

    v_age := public.age_coeff(m.birth_date);
    select q.assignee_coins, q.helper_coins into v_coins, v_helper_coins
    from public.assignment_base_reward_quote(a, p_late, v_helper) q;
    v_xp := round(v_coins * v_age * public.combo_mult(v_streak));
    select b.coins,b.xp into v_coins,v_xp from public.camp_decor_task_reward(a.assignee_id,v_coins,v_xp) b;
    select b.coins into v_helper_coins from public.camp_decor_task_reward(v_helper,v_helper_coins,0) b;
    if a.award_round > 0 then
      v_xp := public.task_remaining_xp(a.id,a.assignee_id,v_xp);
    end if;

    insert into public.streaks (member_id, current, best, last_day, updated_at)
    values (a.assignee_id, v_streak, v_streak, v_today, now())
    on conflict (member_id) do update
      set current = v_streak,
          best = greatest(public.streaks.best, v_streak),
          last_day = v_today,
          updated_at = now();
  end if;

  insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id,
                             note, idempotency_key, created_by)
  values (a.family_id, a.assignee_id, v_coins, v_xp, 'award', 'assignment', a.id,
          a.title, public.task_award_key('assign:' || a.id::text,a.award_round), p_by)
  on conflict (idempotency_key) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 and (v_coins <> 0 or v_xp <> 0) then
    update public.members
      set coins = coins + v_coins, xp_total = xp_total + v_xp
    where id = a.assignee_id;
  end if;

  if v_inserted > 0 and v_helper_coins > 0 then
    insert into public.ledger (family_id, member_id, coins, xp, kind, ref_type, ref_id, note, idempotency_key, created_by)
    values (a.family_id, v_helper, v_helper_coins, 0, 'award', 'task_help', a.id,
      'Помощь: ' || a.title, public.task_award_key('help-award:' || a.id::text,a.award_round), p_by);
    update public.members set coins = coins + v_helper_coins where id = v_helper;
  end if;

  update public.assignments
    set status = 'approved',
        decided_at = now(),
        decided_by = p_by,
        coins_awarded = v_coins,
        xp_awarded = v_xp
  where id = a.id;

  perform public.push_feed(
    a.family_id,
    case when p_late then 'task_late' else 'task_done' end,
    a.assignee_id, a.assignee_id,
    jsonb_build_object('assignment', a.id, 'title', a.title, 'category', a.category,
                       'coins', v_coins, 'xp', v_xp, 'late', p_late));

  perform public.check_achievements(a.assignee_id);
end;
$$;

create or replace function public.credit_together_member(p_id uuid,p_member uuid,p_actor uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  a public.assignments;
  m public.members;
  p public.task_participants;
  s public.streaks;
  v_day date;
  v_zone text;
  v_streak integer := 1;
  v_xp integer := 0;
  v_coins integer := 0;
begin
  select * into a from public.assignments where id = p_id;
  select * into p from public.task_participants where assignment_id = p_id and member_id = p_member and finished_at is not null;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  select * into m from public.members where id = p_member and family_id = a.family_id and deleted_at is null for update;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  select timezone into v_zone from public.families where id = a.family_id;
  v_day := (p.finished_at at time zone v_zone)::date;
  select * into s from public.streaks where member_id = m.id;
  if s.last_day = v_day then v_streak := greatest(s.current,1);
  elsif s.last_day = v_day - 1 then v_streak := s.current + 1;
  end if;
  if a.weight > 0 then
    v_xp := round(a.weight * public.age_coeff(m.birth_date) * public.combo_mult(v_streak));
    select b.coins,b.xp into v_coins,v_xp from public.camp_decor_task_reward(m.id,a.weight,v_xp) b;
    if a.award_round > 0 then v_xp := public.task_remaining_xp(a.id,m.id,v_xp); end if;
  end if;
  insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,note,idempotency_key,created_by)
  values (a.family_id,m.id,v_coins,v_xp,'award','team_task',a.id,a.title,
    public.task_award_key('team-award:' || a.id::text || ':' || m.id::text,a.award_round),p_actor)
  on conflict (idempotency_key) do nothing;
  if not found then return jsonb_build_object('coins',0,'xp',0); end if;
  if a.weight > 0 then
    update public.members set coins = coins + v_coins, xp_total = xp_total + v_xp where id = m.id;
    insert into public.streaks(member_id,current,best,last_day,updated_at)
    values (m.id,v_streak,v_streak,v_day,now())
    on conflict (member_id) do update set current=excluded.current,
      best=greatest(public.streaks.best,excluded.best),last_day=excluded.last_day,updated_at=excluded.updated_at
    where public.streaks.last_day is null or public.streaks.last_day <= excluded.last_day;
  end if;
  perform public.push_feed(a.family_id,'task_done',m.id,m.id,
    jsonb_build_object('assignment',a.id,'title',a.title,'category',a.category,
      'coins',v_coins,'xp',v_xp,'together',true));
  perform public.check_achievements(m.id);
  return jsonb_build_object('coins',v_coins,'xp',v_xp);
end;
$$;


-- ═══════════════════════════════════════════════════════════════
-- 0040_family_adventure.sql
-- ═══════════════════════════════════════════════════════════════

-- Один общий питомец. Каждое одобренное дело с даты появления даёт одно угощение.
create table if not exists public.camp_pet (
  family_id uuid primary key references public.families(id) on delete cascade,
  arrived date not null,
  fed integer not null default 0 check (fed >= 0)
);
alter table public.camp_pet enable row level security;
revoke all on public.camp_pet from public, anon, authenticated;
insert into public.camp_pet(family_id,arrived)
select id,(now() at time zone timezone)::date from public.families on conflict do nothing;

create unique index if not exists feed_thanks_once on public.feed(actor_id,(payload->>'event'))
  where kind='task_thanks';

create or replace function public.thank_task(p_event bigint)
returns void language plpgsql security definer set search_path=public as $$
declare
  me uuid := public.current_member_id();
  original public.feed%rowtype;
begin
  select * into original from public.feed
    where id=p_event and family_id=public.current_family_id() and kind in ('task_done','task_late');
  if not found or me is null or original.actor_id is null or original.actor_id=me then
    raise exception 'forbidden';
  end if;
  insert into public.feed(family_id,kind,actor_id,subject_id,payload)
  values(original.family_id,'task_thanks',me,original.actor_id,
    jsonb_build_object('event',original.id,'title',original.payload->>'title'))
  on conflict do nothing;
end;
$$;

create or replace function public.camp_companion()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'fed',coalesce(p.fed,0),
    'food',greatest(0,(select count(*) from public.assignments a
      where a.family_id=f.id and a.status='approved'
        and a.decided_at >= (coalesce(p.arrived,(now() at time zone f.timezone)::date)::timestamp at time zone f.timezone))
        - coalesce(p.fed,0)),
    'received',(select count(*) from public.feed where family_id=f.id and kind='task_thanks'
      and subject_id=public.current_member_id()),
    'sent',coalesce((select jsonb_agg(payload->'event') from public.feed where family_id=f.id
      and kind='task_thanks' and actor_id=public.current_member_id()),'[]'::jsonb))
  from public.families f left join public.camp_pet p on p.family_id=f.id
  where f.id=public.current_family_id();
$$;

create or replace function public.feed_companion(p_expected integer)
returns void language plpgsql security definer set search_path=public as $$
declare
  family uuid := public.current_family_id();
  previous integer;
begin
  if family is null then raise exception 'forbidden'; end if;
  insert into public.camp_pet(family_id,arrived)
    select id,(now() at time zone timezone)::date from public.families where id=family
    on conflict do nothing;
  select fed into previous from public.camp_pet where family_id=family for update;
  if previous is distinct from p_expected then return; end if;
  if (public.camp_companion()->>'food')::int < 1 then raise exception 'Нет угощений'; end if;
  update public.camp_pet set fed=fed+1 where family_id=family;
end;
$$;

-- Семь дней по местному календарю. Будущие повторы показываются до материализации.
create or replace function public.family_week(p_start date)
returns jsonb language sql stable security definer set search_path=public as $$
  with family as (
    select f.id,f.timezone,(now() at time zone f.timezone)::date as today
    from public.families f where f.id=public.current_family_id()
  ), schedule as (
    select a.id,a.due_date as day,a.due_at,a.duration_minutes,a.status,a.assignee_id,
      a.personal_work_mode='together' as team,
      case when a.assignee_id is null or a.assignee_id=public.current_member_id()
        or a.created_by=public.current_member_id() or public.is_admin() or a.personal_work_mode='together'
        then a.title else 'Личное дело' end as title,
      (select jsonb_agg(p.member_id) from public.task_participants p where p.assignment_id=a.id) as participants
    from family f join public.assignments a on a.family_id=f.id
    where a.due_date between p_start and p_start+6 and a.status not in ('cancelled','skipped')
    union all
    select t.id,d.day,((d.day+coalesce(t.due_time,time '23:59')) at time zone f.timezone),
      t.duration_minutes,'planned',t.assignee_id,false,
      case when t.assignee_id is null or t.assignee_id=public.current_member_id()
        or t.created_by=public.current_member_id() or public.is_admin() then t.title else 'Личное дело' end,null
    from family f join public.task_templates t on t.family_id=f.id
    left join public.family_economy e on e.family_id=f.id
    cross join lateral (select p_start+i as day from generate_series(0,6) i) d
    where d.day>f.today and t.active and (not t.economy_daily or d.day>=e.starts_on)
      and (e.starts_on is null or d.day<e.starts_on or t.id not between
        '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid)
      and (t.recurrence='daily' or (t.recurrence='monthly' and extract(day from d.day)=1)
        or (t.recurrence='weekly' and (t.weekdays is null or extract(isodow from d.day)::int=any(t.weekdays))))
      and not exists (select 1 from public.assignments a where a.template_id=t.id and a.due_date=d.day)
  )
  select jsonb_build_object('members',coalesce((select jsonb_agg(jsonb_build_object(
    'id',m.id,'name',m.display_name,'color',m.color) order by m.display_name)
    from public.members m join family f on m.family_id=f.id where m.deleted_at is null),'[]'::jsonb),
    'tasks',coalesce((select jsonb_agg(to_jsonb(s) order by day,due_at,title) from schedule s),'[]'::jsonb));
$$;
revoke execute on function public.family_week(date), public.camp_companion(), public.feed_companion(integer), public.thank_task(bigint) from public,anon;
grant execute on function public.family_week(date), public.camp_companion(), public.feed_companion(integer), public.thank_task(bigint) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0041_family_board.sql
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.family_board_items (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  author uuid not null references public.members(id),
  kind text not null check (kind in ('shopping','note','poll')),
  title text not null check (length(title) between 1 and 300),
  choices text[] not null default '{}',
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  done boolean not null default false,
  pinned boolean not null default false,
  archived boolean not null default false
);
create index if not exists family_board_current on public.family_board_items(family_id,created_at desc) where not archived;
create table if not exists public.family_board_votes (
  item_id uuid references public.family_board_items(id) on delete cascade,
  member_id uuid references public.members(id) on delete cascade,
  choice integer not null,
  primary key(item_id,member_id)
);
alter table public.family_board_items enable row level security;
alter table public.family_board_votes enable row level security;
revoke all on public.family_board_items,public.family_board_votes from public,anon,authenticated;

create or replace function public.family_board()
returns jsonb language sql stable security definer set search_path=public as $$
  select coalesce(jsonb_agg(to_jsonb(items) order by pinned desc,done,created_at desc),'[]'::jsonb)
  from (
    select b.id,b.kind,b.title,b.created_at,b.expires_at,b.pinned,b.done,m.display_name as author,
      (b.author=public.current_member_id() or public.is_admin()) as editable,
      coalesce(b.expires_at<=now(),false) as expired,
      (select choice from public.family_board_votes where item_id=b.id and member_id=public.current_member_id()) as mine,
      coalesce((select jsonb_agg(jsonb_build_object('label',label,'votes',
        (select count(*) from public.family_board_votes where item_id=b.id and choice=ord))
        order by ord) from unnest(b.choices) with ordinality as options(label,ord)),'[]'::jsonb) as options
    from public.family_board_items b join public.members m on m.id=b.author
    where b.family_id=public.current_family_id() and not b.archived
      and (b.kind<>'note' or b.expires_at is null or b.expires_at>now())
  ) items;
$$;

create or replace function public.add_board_item(p_id uuid,p_kind text,p_title text,p_options text[],p_hours integer)
returns void language plpgsql security definer set search_path=public as $$
declare
  me uuid := public.current_member_id();
  options text[];
begin
  if me is null then raise exception 'forbidden'; end if;
  select coalesce(array_agg(btrim(label) order by ord),'{}') into options
    from unnest(p_options) with ordinality as o(label,ord) where btrim(label)<>'';
  if p_kind not in ('shopping','note','poll') or coalesce(length(btrim(p_title)),0) not between 1 and 300
    or (p_hours is not null and p_hours not in (1,24,72,168))
    or (p_kind='poll' and (cardinality(options) not between 2 and 6
      or (select count(distinct lower(v)) from unnest(options) v)<>cardinality(options)
      or exists(select from unnest(options) v where length(v)>80))) then
    raise exception 'Проверь текст и варианты ответа';
  end if;
  insert into public.family_board_items(id,family_id,author,kind,title,choices,expires_at)
  values(p_id,public.current_family_id(),me,p_kind,btrim(p_title),
    case when p_kind='poll' then options else '{}' end,
    case when p_kind<>'shopping' then now()+make_interval(hours=>p_hours) end)
  on conflict do nothing;
  if not found and not exists(select from public.family_board_items
    where id=p_id and author=me and family_id=public.current_family_id() and title=btrim(p_title) and kind=p_kind)
    then raise exception 'forbidden'; end if;
end;
$$;

create or replace function public.change_board_item(p_id uuid,p_action text,p_choice integer default null)
returns void language plpgsql security definer set search_path=public as $$
declare
  me uuid := public.current_member_id();
  item public.family_board_items%rowtype;
begin
  select * into item from public.family_board_items
    where id=p_id and family_id=public.current_family_id() and not archived for update;
  if not found or me is null then raise exception 'Запись недоступна'; end if;
  if item.kind='shopping' and p_action in ('buy','restore') then
    update public.family_board_items set done=(p_action='buy') where id=p_id;
  elsif item.kind='poll' and p_action='vote' and p_choice between 1 and cardinality(item.choices)
    and (item.expires_at is null or item.expires_at>clock_timestamp()) then
    insert into public.family_board_votes(item_id,member_id,choice) values(p_id,me,p_choice)
      on conflict(item_id,member_id) do update set choice=excluded.choice;
  elsif item.author=me or public.is_admin() then
    if p_action='archive' then
      update public.family_board_items set archived=true where id=p_id;
    elsif item.kind='note' and p_action in ('pin','unpin') then
      update public.family_board_items set pinned=(p_action='pin') where id=p_id;
    elsif item.kind='poll' and p_action='close' then
      update public.family_board_items set expires_at=least(expires_at,now()) where id=p_id;
    else raise exception 'Действие недоступно'; end if;
  else raise exception 'forbidden'; end if;
end;
$$;
revoke execute on function public.family_board(),public.add_board_item(uuid,text,text,text[],integer),public.change_board_item(uuid,text,integer) from public,anon;
grant execute on function public.family_board(),public.add_board_item(uuid,text,text,text[],integer),public.change_board_item(uuid,text,integer) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0042_family_goals.sql
-- ═══════════════════════════════════════════════════════════════

-- Одна общая цель. Все движения монет остаются в неизменяемом журнале.
create table if not exists public.family_goals (
  id uuid primary key,
  family_id uuid not null references public.families(id),
  title text not null check(length(title) between 1 and 90),
  target integer not null check(target between 1 and 1000000),
  saved integer not null default 0 check(saved between 0 and target),
  revision integer not null default 0,
  state text not null default 'open' check(state in ('open','spent','cancelled')),
  closed_at timestamptz
);
create unique index if not exists family_one_goal on public.family_goals(family_id) where state='open';
create index if not exists family_goal_entries on public.ledger(ref_id,member_id) where ref_type='family_goal';
alter table public.family_goals enable row level security;
revoke all on public.family_goals from public,anon,authenticated;

create or replace function public.start_family_goal(p_id uuid,p_title text,p_target integer)
returns void language plpgsql security definer set search_path=public as $$
begin
  if public.is_admin() is not true or public.current_family_id() is null then raise exception 'forbidden'; end if;
  if coalesce(length(trim(p_title)),0) not between 1 and 90 or coalesce(p_target,0) not between 1 and 1000000
    then raise exception 'Проверь название и сумму'; end if;
  insert into public.family_goals(id,family_id,title,target)
    values(p_id,public.current_family_id(),trim(p_title),p_target);
exception when unique_violation then raise exception 'Цель уже создана. Обнови страницу';
end;
$$;

create or replace function public.change_family_goal(p_id uuid,p_revision integer,p_action text,p_amount integer)
returns void language plpgsql security definer set search_path=public as $$
declare
  me uuid := public.current_member_id();
  g public.family_goals%rowtype;
  entry record;
  delta integer;
begin
  select * into g from public.family_goals where id=p_id and family_id=public.current_family_id() for update;
  if not found or me is null then raise exception 'forbidden'; end if;
  if g.state<>'open' or g.revision is distinct from p_revision then
    raise exception 'Копилка изменилась. Проверь сумму ещё раз';
  end if;
  if p_action in ('give','take') then
    if coalesce(p_amount,0) not between 1 and 1000000 then raise exception 'Проверь сумму'; end if;
    if p_action='give' and p_amount>g.target-g.saved then raise exception 'Сумма больше остатка цели'; end if;
    if p_action='take' and p_amount > (select coalesce(-sum(coins),0) from public.ledger
      where ref_type='family_goal' and ref_id=g.id and member_id=me and family_id=g.family_id)
      then raise exception 'Можно вернуть только свой взнос'; end if;
    delta := case when p_action='give' then -p_amount else p_amount end;
    update public.members set coins=coins+delta where id=me and family_id=g.family_id and coins>=-delta and deleted_at is null;
    if not found then raise exception 'not_enough_coins'; end if;
    insert into public.ledger(family_id,member_id,coins,kind,ref_type,ref_id,note,created_by,idempotency_key)
    values(g.family_id,me,delta,'bank','family_goal',g.id,
      (case when delta<0 then 'Взнос · ' else 'Возврат · ' end)||g.title,me,'goal:'||g.id||':'||g.revision);
    update public.family_goals set saved=saved-delta,revision=revision+1 where id=g.id;
  elsif p_action in ('cancel','spend') and public.is_admin() is true then
    if p_action='spend' and g.saved<>g.target then raise exception 'Цель ещё не собрана'; end if;
    if p_action='cancel' then
      for entry in select member_id,-sum(coins)::integer as amount from public.ledger
        where ref_type='family_goal' and ref_id=g.id and family_id=g.family_id
        group by member_id having sum(coins)<0 order by member_id loop
        update public.members set coins=coins+entry.amount where id=entry.member_id and family_id=g.family_id;
        if not found then raise exception 'Не удалось вернуть взнос'; end if;
        insert into public.ledger(family_id,member_id,coins,kind,ref_type,ref_id,note,created_by,idempotency_key)
        values(g.family_id,entry.member_id,entry.amount,'bank','family_goal',g.id,'Отмена цели · '||g.title,me,
          'goal-refund:'||g.id||':'||entry.member_id);
      end loop;
    end if;
    update public.family_goals set state=case when p_action='cancel' then 'cancelled' else 'spent' end,
      closed_at=now(),revision=revision+1 where id=g.id;
  else raise exception 'forbidden'; end if;
end;
$$;

create or replace function public.family_savings()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('balance',m.coins,
    'goal',(select jsonb_build_object('id',g.id,'title',g.title,'target',g.target,'saved',g.saved,'revision',g.revision,
      'mine',(select coalesce(-sum(coins),0) from public.ledger
        where ref_type='family_goal' and ref_id=g.id and member_id=m.id and family_id=m.family_id))
      from public.family_goals g where g.family_id=m.family_id and g.state='open'),
    'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.closed_at desc) from
      (select title,saved,state,closed_at from public.family_goals
       where family_id=m.family_id and state<>'open' order by closed_at desc limit 20) h),'[]'::jsonb))
  from public.members m where m.id=public.current_member_id() and m.family_id=public.current_family_id();
$$;

create or replace function public.family_highlights()
returns jsonb language sql stable security definer set search_path=public as $$
  with family as (
    select id,timezone,date_trunc('week',now() at time zone timezone)::date as monday
    from public.families where id=public.current_family_id()
  ), weeks as (
    select f.id, monday-n*7 as start_day,(monday-n*7)::timestamp at time zone timezone as lo,
      (monday-n*7+7)::timestamp at time zone timezone as hi from family f cross join generate_series(0,1) n
  )
  select jsonb_agg(jsonb_build_object('start',w.start_day,
    'done',a.done,'mine',a.mine,'days',a.days,'coins',l.earned,'thanks',t.total)
    order by w.start_day desc)
  from weeks w
  cross join lateral (select count(*) done,count(*) filter(where case
      when a.personal_work_mode='together' then exists(select 1 from public.task_participants p
        where p.assignment_id=a.id and p.member_id=public.current_member_id() and p.finished_at is not null)
      else a.assignee_id=public.current_member_id() end) mine,
    count(distinct (decided_at at time zone f.timezone)::date) days
    from public.assignments a join family f on f.id=family_id where family_id=w.id and status='approved'
      and decided_at>=w.lo and decided_at<w.hi) a
  cross join lateral (select coalesce(sum(coins),0) earned from public.ledger where family_id=w.id
    and member_id=public.current_member_id() and kind='award' and coins>0 and created_at>=w.lo and created_at<w.hi) l
  cross join lateral (select count(*) total from public.feed where family_id=w.id and kind='task_thanks'
    and created_at>=w.lo and created_at<w.hi) t;
$$;
revoke execute on function public.start_family_goal(uuid,text,integer),public.change_family_goal(uuid,integer,text,integer),
  public.family_savings(),public.family_highlights() from public,anon;
grant execute on function public.start_family_goal(uuid,text,integer),public.change_family_goal(uuid,integer,text,integer),
  public.family_savings(),public.family_highlights() to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0043_family_pulse.sql
-- ═══════════════════════════════════════════════════════════════

-- Семейные номинации и собственная активность. Даты определяет часовой пояс семьи.
create or replace function public.family_pulse()
returns jsonb language sql stable security definer set search_path=public as $$
with ctx as (
  select f.id as fid, f.timezone as zone, public.current_member_id() as me,
    (now() at time zone f.timezone)::date as today,
    date_trunc('week',now() at time zone f.timezone)::date as monday
  from public.families f where f.id=public.current_family_id()
), people as (
  select m.id,m.display_name from public.members m join ctx on m.family_id=fid where m.deleted_at is null
), credit as (
  select m.id,(a.decided_at at time zone c.zone)::date as day,a.category,a.duration_minutes,
    a.personal_work_mode='together' as team,
    coalesce(p.finished_at,a.submitted_at,a.decided_at)<=a.due_at as punctual
  from ctx c join public.assignments a on a.family_id=c.fid
  left join public.task_participants p on p.assignment_id=a.id and a.personal_work_mode='together' and p.finished_at is not null
  join people m on m.id=case when a.personal_work_mode='together' then p.member_id else a.assignee_id end
  where a.status='approved' and a.decided_at>=((c.monday-63)::timestamp at time zone c.zone) and a.decided_at<=now()
), events as (
  select l.member_id as id,(l.created_at at time zone c.zone)::date as day,
    case when l.kind='award' then greatest(l.coins,0) else 0 end as coins,
    (l.ref_type='task_help' and l.kind='award') as helped,
    (l.ref_type='school_grade' and l.kind='bonus') as grade,false as thanked
  from ctx c join public.ledger l on l.family_id=c.fid
  where l.created_at>=((c.monday-63)::timestamp at time zone c.zone) and l.created_at<=now() and l.kind in ('award','bonus')
  union all
  select f.actor_id,(f.created_at at time zone c.zone)::date,0,false,false,true
  from ctx c join public.feed f on f.family_id=c.fid
  where f.kind='task_thanks' and f.created_at>=((c.monday-63)::timestamp at time zone c.zone) and f.created_at<=now()
), weeks as (
  select c.monday-7*i as start,c.me from ctx c cross join generate_series(0,8) i
), counts as (
  select w.start,m.id,m.display_name,w.me,
    count(a.day) as done,count(distinct a.day) as days,bool_or(a.team) as team,
    count(*) filter(where a.punctual) as timely
  from weeks w cross join people m left join credit a on a.id=m.id and a.day between w.start and w.start+6
  group by w.start,m.id,m.display_name,w.me
), awards as (
  select x.start,x.id,x.display_name,array_remove(array[
    case when x.days>=3 then 'bee' end,
    case when bool_or(e.helped) then 'helper' end,
    case when bool_or(e.thanked) then 'heart' end,
    case when x.done>prev.done and prev.done>0 then 'growth' end,
    case when x.team then 'team' end,
    case when x.id=x.me and bool_or(e.grade) then 'study' end,
    case when x.timely>=3 then 'clock' end
  ],null) as badges
  from counts x join counts prev on prev.id=x.id and prev.start=x.start-7
  left join events e on e.id=x.id and e.day between x.start and x.start+6
  group by x.start,x.id,x.display_name,x.days,x.done,prev.done,x.team,x.me,x.timely
), daily as (
  select c.today-i as day,
    (select count(*) from credit a where a.id=c.me and a.day=c.today-i) as done,
    (select coalesce(sum(e.coins),0) from events e where e.id=c.me and e.day=c.today-i) as coins
  from ctx c cross join generate_series(0,59) i
), categories as (
  select a.category,span,count(*) as tasks,sum(coalesce(a.duration_minutes,0)) as minutes,
    count(*) filter(where coalesce(a.duration_minutes,0)=0) as unknown
  from ctx c join credit a on a.id=c.me cross join unnest(array[7,30]) span
  where a.day>c.today-span group by a.category,span
)
select jsonb_build_object(
  'weeks',(select jsonb_agg(to_jsonb(r) order by r.start desc) from (
    select start,jsonb_agg(jsonb_build_object('name',display_name,'mine',id=c.me,'badges',badges)
      order by (id=c.me) desc,display_name,id) as members from awards group by start
  ) r),
  'daily',(select jsonb_agg(to_jsonb(d) order by day desc) from daily d),
  'categories',coalesce((select jsonb_agg(to_jsonb(k) order by minutes desc,category) from categories k),'[]'::jsonb)
) from ctx c;
$$;
revoke execute on function public.family_pulse() from public,anon;
grant execute on function public.family_pulse() to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0044_family_mail.sql
-- ═══════════════════════════════════════════════════════════════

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


-- ═══════════════════════════════════════════════════════════════
-- 0045_home_focus.sql
-- ═══════════════════════════════════════════════════════════════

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


-- ═══════════════════════════════════════════════════════════════
-- 0046_winter_adventure.sql
-- ═══════════════════════════════════════════════════════════════

-- Окошко общее, участие в задании отмечает каждый за себя.
create table if not exists public.winter_marks (
  family_id uuid not null references public.families(id) on delete cascade,
  season int not null,
  item int not null check (item between 1 and 36),
  participant uuid not null,
  primary key (family_id,season,item,participant)
);
create unique index if not exists winter_door on public.winter_marks(family_id,season,item) where item<=31;
alter table public.winter_marks enable row level security;
revoke all on public.winter_marks from public,anon,authenticated;

create or replace function public.winter_adventure(p_season int default null,p_item int default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := public.current_member_id();
  fam uuid := public.current_family_id();
  d date;
  y int;
  available int;
begin
  select (now() at time zone f.timezone)::date into d
    from public.families f join public.members m on m.family_id=f.id
    where f.id=fam and m.id=me and m.deleted_at is null;
  if d is null then raise exception 'forbidden'; end if;
  y := extract(year from d);
  available := case when extract(month from d)=12 then extract(day from d) else 0 end;
  if p_item is not null then
    if p_season is distinct from y or available=0 or
       not (p_item between 1 and available or p_item between 32 and 36)
      then raise exception 'Проверь дату праздника и обнови страницу'; end if;
    insert into public.winter_marks values(fam,y,p_item,me) on conflict do nothing;
  end if;
  return (
    with marks as (
      select season,item,count(*) as n,bool_or(participant=me) as mine
      from public.winter_marks where family_id=fam group by season,item
    ), totals as (
      select season,count(*) filter(where item<=31) as doors,
        count(*) filter(where item>31 and n>=2) as tasks
      from marks group by season
    )
    select jsonb_build_object('season',y,'day',available,
      'opened',coalesce((select jsonb_agg(item order by item) from marks where season=y and item<=31),'[]'),
      'team',coalesce((select jsonb_object_agg(item,jsonb_build_object('count',n,'mine',mine))
        from marks where season=y and item>31),'{}'),
      'cards',coalesce((select jsonb_agg(season+1 order by season desc) from totals where doors>=12 and tasks>=3),'[]'))
  );
end;
$$;
revoke all on function public.winter_adventure(int,int) from public,anon;
grant execute on function public.winter_adventure(int,int) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0047_winter_festival.sql
-- ═══════════════════════════════════════════════════════════════

-- Места хранятся для всех 31 дат, в том числе для ещё закрытых окошек.
create table if not exists public.winter_layout (
  family_id uuid references public.families(id) on delete cascade,
  season int,
  slots int[] not null check (cardinality(slots)=31),
  revision int not null default 0,
  primary key(family_id,season)
);
create table if not exists public.winter_wishes (
  family_id uuid references public.families(id) on delete cascade,
  season int,
  author uuid references public.members(id) on delete cascade,
  paper text not null check (paper in ('snow','berry','pine')),
  wish text not null check (length(wish) between 1 and 600),
  reply text check (length(reply) between 1 and 600),
  primary key(family_id,season,author)
);
alter table public.winter_layout enable row level security;
alter table public.winter_wishes enable row level security;
revoke all on public.winter_layout,public.winter_wishes from public,anon,authenticated;

create or replace function public.winter_festival(
  p_action text default 'read', p_year int default null,
  p_day int default null, p_slot int default null, p_revision int default null,
  p_author uuid default null, p_text text default null, p_paper text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := public.current_member_id();
  fam uuid := public.current_family_id();
  admin_user boolean;
  tz text;
  d date;
  y int;
  december boolean;
  holiday boolean;
  initial int[] := array(select 1+(i*13)%31 from generate_series(0,30) i);
  places int[];
  rev int;
  other int;
  msg text := btrim(p_text);
begin
  select f.timezone,m.role='admin' into tz,admin_user
    from public.members m join public.families f on f.id=m.family_id
    where m.id=me and m.family_id=fam and m.deleted_at is null;
  if tz is null then raise exception 'forbidden'; end if;
  d := (now() at time zone tz)::date;
  december := extract(month from d)=12;
  y := extract(year from d)::int - case when december then 0 else 1 end;
  holiday := d between make_date(y+1,1,1) and make_date(y+1,1,7);
  if p_action is distinct from 'read' and p_year is distinct from y then
    raise exception 'Обнови страницу праздника';
  end if;
  if p_action='move' then
    if not december or coalesce(p_slot,0) not between 1 and 31
      or coalesce(p_day,0) not between 1 and 31 or not exists(
        select 1 from public.winter_marks where family_id=fam and season=y and item=p_day)
      then raise exception 'Выбери открытую игрушку в декабре'; end if;
    insert into public.winter_layout(family_id,season,slots) values(fam,y,initial) on conflict do nothing;
    select slots,revision into places,rev from public.winter_layout
      where family_id=fam and season=y for update;
    if rev is distinct from p_revision then raise exception 'Ёлка изменилась. Выбери место ещё раз'; end if;
    other := array_position(places,p_slot);
    places[other] := places[p_day];
    places[p_day] := p_slot;
    update public.winter_layout set slots=places,revision=rev+1 where family_id=fam and season=y;
  elsif p_action='wish' then
    if admin_user or not december or coalesce(length(msg),0) not between 1 and 600
      or coalesce(p_paper,'') not in ('snow','berry','pine') then raise exception 'Проверь письмо и дату'; end if;
    insert into public.winter_wishes(family_id,season,author,paper,wish)
      values(fam,y,me,p_paper,msg) on conflict do nothing;
    if not found then raise exception 'Письмо уже отправлено'; end if;
  elsif p_action='reply' then
    if not admin_user or not (december or holiday) or coalesce(length(msg),0) not between 1 and 600
      then raise exception 'Ответ недоступен'; end if;
    update public.winter_wishes set reply=msg
      where family_id=fam and season=y and author=p_author and reply is null;
    if not found then raise exception 'Письмо недоступно или уже есть ответ'; end if;
  elsif p_action is distinct from 'read' then raise exception 'Неизвестное действие'; end if;

  select slots,revision into places,rev from public.winter_layout where family_id=fam and season=y;
  return jsonb_build_object(
    'year',y,'december',december,'holiday',holiday,'admin',admin_user,
    'remaining',greatest(0,extract(epoch from ((make_date(y+1,1,1)::timestamp at time zone tz)-now()))*1000),
    'slots',coalesce(places,initial),'revision',coalesce(rev,0),
    'owners',coalesce((select jsonb_object_agg(w.item,coalesce(m.display_name,'Участник семьи'))
      from public.winter_marks w left join public.members m on m.id=w.participant
      and m.family_id=fam and m.deleted_at is null
      where w.family_id=fam and w.season=y and w.item<=31),'{}'),
    'medals',coalesce((select jsonb_agg(distinct season+1 order by season+1 desc)
      from public.winter_marks where family_id=fam and season<extract(year from d)),'[]'),
    'letters',coalesce((select jsonb_agg(jsonb_build_object('id',w.author,'name',m.display_name,
      'paper',w.paper,'wish',w.wish,'reply',w.reply,'year',w.season) order by w.season desc,m.display_name)
      from public.winter_wishes w join public.members m on m.id=w.author and m.family_id=fam
      where w.family_id=fam and m.deleted_at is null and (admin_user or w.author=me)),'[]')
  );
end;
$$;
revoke all on function public.winter_festival(text,int,int,int,int,uuid,text,text) from public,anon;
grant execute on function public.winter_festival(text,int,int,int,int,uuid,text,text) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0048_winter_wish_author.sql
-- ═══════════════════════════════════════════════════════════════

create index if not exists winter_wish_author on public.winter_wishes(author);


-- ═══════════════════════════════════════════════════════════════
-- 0049_fox_house.sql
-- ═══════════════════════════════════════════════════════════════

-- Предметы открываются навсегда по числу съеденных угощений.
create table if not exists public.fox_room (
  family_id uuid primary key references public.families(id) on delete cascade,
  revision int not null default 0,
  furniture jsonb not null default '{"1":[22,73]}'::jsonb
);
create table if not exists public.fox_memories (
  family_id uuid references public.families(id) on delete cascade,
  taken date,
  picture jsonb not null,
  primary key(family_id,taken)
);
alter table public.fox_room enable row level security;
alter table public.fox_memories enable row level security;
revoke all on public.fox_room,public.fox_memories from public,anon,authenticated;

create or replace function public.fox_house(
  p_action text default 'read', p_revision int default null, p_item int default null,
  p_x int default null, p_y int default null, p_fed int default null,
  p_treat text default null, p_before date default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  fam uuid := public.current_family_id();
  local_time timestamp;
  current_room public.fox_room%rowtype;
  pet jsonb;
  eaten int;
  goals int[] := array[0,1,3,6,10,15,25,40];
  phase text;
  snapshot jsonb;
begin
  select now() at time zone f.timezone into local_time
    from public.families f join public.members m on m.family_id=f.id
    where f.id=fam and m.id=public.current_member_id() and m.deleted_at is null;
  if local_time is null then raise exception 'forbidden'; end if;
  phase := case when extract(hour from local_time) between 6 and 10 then 'morning'
    when extract(hour from local_time) between 11 and 17 then 'day'
    when extract(hour from local_time) between 18 and 21 then 'evening' else 'night' end;
  if p_action='read' then
    select * into current_room from public.fox_room where family_id=fam;
    current_room.revision := coalesce(current_room.revision,0);
    current_room.furniture := coalesce(current_room.furniture,'{"1":[22,73]}'::jsonb);
  else
    insert into public.fox_room(family_id) values(fam) on conflict do nothing;
    select * into current_room from public.fox_room where family_id=fam for update;
    if p_revision is distinct from current_room.revision then raise exception 'Домик изменился. Повтори действие'; end if;
    if p_action='feed' then
      if p_fed is null or coalesce(p_treat,'') not in ('apple','berry','bun') then raise exception 'Выбери угощение'; end if;
      perform 1 from public.camp_pet where family_id=fam for update;
      if coalesce((public.camp_companion()->>'fed')::int,0)<>p_fed then raise exception 'Искру уже покормили'; end if;
      perform public.feed_companion(p_fed);
    end if;
  end if;
  pet := public.camp_companion();
  eaten := (pet->>'fed')::int;
  if p_action in ('move','store') then
    if goals[p_item] is null or goals[p_item]>eaten then raise exception 'Предмет пока закрыт'; end if;
    if p_action='move' then
      if coalesce(p_x,0) not between 10 and 90 or coalesce(p_y,0) not between 18 and 85
        then raise exception 'Выбери место в комнате'; end if;
      current_room.furniture := jsonb_set(current_room.furniture,array[p_item::text],jsonb_build_array(p_x,p_y));
    else
      current_room.furniture := current_room.furniture - p_item::text;
    end if;
  elsif p_action is null or p_action not in ('read','photo','feed') then raise exception 'Неизвестное действие'; end if;
  snapshot := jsonb_build_object('date',local_time::date,'phase',phase,'fed',eaten,'items',current_room.furniture);
  if p_action='photo' then
    insert into public.fox_memories values(fam,local_time::date,snapshot) on conflict do nothing;
    if not found then raise exception 'Сегодня уже есть снимок'; end if;
  end if;
  if p_action<>'read' then
    update public.fox_room set furniture=current_room.furniture,revision=revision+1 where family_id=fam
      returning revision into current_room.revision;
  end if;
  return snapshot || jsonb_build_object('food',(pet->>'food')::int,'goals',goals,'revision',current_room.revision,
    'taken',exists(select 1 from public.fox_memories where family_id=fam and taken=local_time::date),
    'photos',coalesce((select jsonb_agg(picture order by taken desc) from
      (select taken,picture from public.fox_memories where family_id=fam and (p_before is null or taken<p_before)
        order by taken desc limit 6) recent),'[]'::jsonb));
end;
$$;
revoke all on function public.fox_house(text,int,int,int,int,int,text,date) from public,anon;
grant execute on function public.fox_house(text,int,int,int,int,int,text,date) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0050_companions_holidays.sql
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.member_familiars(
  member_id uuid primary key references public.members(id) on delete cascade,
  species text not null,
  names jsonb not null default '{}',
  revision int not null default 0
);
create table if not exists public.santa_pairs(
  family_id uuid references public.families(id) on delete cascade,
  season int, giver uuid, recipient uuid,
  wrap text, note text check(length(note) between 1 and 400),
  primary key(family_id,season,giver),
  unique(family_id,season,recipient), check(giver<>recipient)
);
create table if not exists public.family_anniversaries(
  family_id uuid references public.families(id) on delete cascade,
  id uuid default gen_random_uuid(), title text not null check(length(title) between 1 and 60),
  day date not null, primary key(family_id,id), unique(family_id,day,title)
);
alter table public.member_familiars enable row level security;
alter table public.santa_pairs enable row level security;
alter table public.family_anniversaries enable row level security;
revoke all on public.member_familiars,public.santa_pairs,public.family_anniversaries from public,anon,authenticated;

create or replace function public.my_familiar(p_species text default null,p_name text default null,p_revision int default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := public.current_member_id();
  pet public.member_familiars%rowtype;
begin
  if me is null then raise exception 'forbidden'; end if;
  if p_species is not null then
    if p_species not in ('rabbit','owl','squirrel','cat','penguin','none') or
       length(coalesce(btrim(p_name),''))>20 or p_revision is null then raise exception 'Проверь выбор спутника'; end if;
    insert into public.member_familiars(member_id,species) values(me,'none') on conflict do nothing;
    update public.member_familiars set species=p_species,
      names=case when p_species='none' then names else jsonb_set(names,array[p_species],to_jsonb(coalesce(btrim(p_name),''))) end,
      revision=revision+1 where member_id=me and revision=p_revision;
    if not found then raise exception 'Выбор уже изменился. Обнови страницу'; end if;
  end if;
  select * into pet from public.member_familiars where member_id=me;
  return jsonb_build_object('species',coalesce(pet.species,'none'),'names',coalesce(pet.names,'{}'),
    'revision',coalesce(pet.revision,0),'done',(select count(*) from public.assignments
      where family_id=public.current_family_id() and assignee_id=me and status='approved'));
end;
$$;

create or replace function public.holiday_book(
  p_action text default 'read',p_year int default null,p_text text default null,
  p_wrap text default null,p_day date default null,p_id uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := public.current_member_id();
  fam uuid := public.current_family_id();
  admin_user boolean;
  tz text;
  d date;
  y int;
  in_december boolean;
  players uuid[];
  drawn boolean;
  summary jsonb;
  msg text:=btrim(p_text);
begin
  select f.timezone,m.role='admin' into tz,admin_user
    from public.members m join public.families f on f.id=m.family_id
    where m.id=me and m.family_id=fam and m.deleted_at is null;
  if tz is null then raise exception 'forbidden'; end if;
  d:=(now() at time zone tz)::date;
  in_december:=extract(month from d)=12;
  y:=extract(year from d)::int-case when extract(month from d)=1 then 1 else 0 end;
  if p_action in ('join','leave','draw','send') then
    if not in_december or p_year is distinct from y then raise exception 'Жеребьёвка доступна в декабре'; end if;
    perform pg_advisory_xact_lock(hashtextextended('santa-'||fam::text,0));
    if p_action<>'send' and exists(select 1 from public.santa_pairs where family_id=fam and season=y and recipient is not null)
      then raise exception 'Жеребьёвка уже состоялась'; end if;
    if p_action='join' then
      insert into public.santa_pairs(family_id,season,giver) values(fam,y,me) on conflict do nothing;
    elsif p_action='leave' then
      delete from public.santa_pairs where family_id=fam and season=y and giver=me;
    elsif p_action='draw' then
      if not admin_user then raise exception 'Только администратор'; end if;
      select array_agg(giver order by random()) into players from public.santa_pairs s
        join public.members m on m.id=s.giver and m.family_id=s.family_id
        where s.family_id=fam and s.season=y and m.deleted_at is null and m.user_id is not null;
      if coalesce(cardinality(players),0)<2 then raise exception 'Нужны хотя бы два участника'; end if;
      for i in 1..cardinality(players) loop
        update public.santa_pairs set recipient=players[1+(i%cardinality(players))]
          where family_id=fam and season=y and giver=players[i];
      end loop;
    else
      if coalesce(p_wrap,'') not in ('mint','ruby','gold') or coalesce(length(msg),0) not between 1 and 400
        then raise exception 'Проверь упаковку и текст'; end if;
      update public.santa_pairs set note=msg,wrap=p_wrap where family_id=fam and season=y and giver=me
        and recipient is not null and note is null;
      if not found then raise exception 'Нет пары или подарок уже готов'; end if;
    end if;
  elsif p_action in ('add','remove') then
    if not admin_user then raise exception 'Только администратор'; end if;
    if p_action='add' then
      if coalesce(length(msg),0) not between 1 and 60 or p_day is null or not isfinite(p_day)
        then raise exception 'Заполни дату и название'; end if;
      insert into public.family_anniversaries(family_id,title,day)
        values(fam,msg,make_date(2000,extract(month from p_day)::int,extract(day from p_day)::int)) on conflict do nothing;
    else
      delete from public.family_anniversaries where family_id=fam and id=p_id;
    end if;
  elsif p_action is distinct from 'read' then raise exception 'Неизвестное действие'; end if;

  select exists(select 1 from public.santa_pairs where family_id=fam and season=y and recipient is not null) into drawn;
  select jsonb_build_object('total',count(*),'mine',count(*) filter(where assignee_id=me),
    'days',count(distinct (decided_at at time zone tz)::date),
    'thanks',(select count(*) from public.feed where family_id=fam and kind='task_thanks'
      and created_at>=make_date(y,1,1)::timestamp at time zone tz and created_at<make_date(y+1,1,1)::timestamp at time zone tz),
    'photos',(select count(*) from public.fox_memories where family_id=fam and taken between make_date(y,1,1) and make_date(y,12,31)))
    into summary from public.assignments where family_id=fam and status='approved'
      and decided_at>=make_date(y,1,1)::timestamp at time zone tz and decided_at<make_date(y+1,1,1)::timestamp at time zone tz;
  return jsonb_build_object('today',d,'year',y,'admin',admin_user,'drawn',drawn,'summary',summary,
    'count',(select count(*) from public.santa_pairs s join public.members m on m.id=s.giver and m.family_id=s.family_id
      where s.family_id=fam and season=y and m.deleted_at is null and m.user_id is not null),
    'joined',exists(select 1 from public.santa_pairs where family_id=fam and season=y and giver=me),
    'target',(select m.display_name from public.santa_pairs s join public.members m on m.id=s.recipient and m.family_id=fam
      where s.family_id=fam and s.season=y and s.giver=me and m.deleted_at is null),
    'sent',exists(select 1 from public.santa_pairs where family_id=fam and season=y and giver=me and note is not null),
    'gifts',coalesce((select jsonb_agg(jsonb_build_object('year',season+1,'wrap',wrap,'text',note) order by season desc)
      from public.santa_pairs where family_id=fam and recipient=me and note is not null and season<extract(year from d)),'[]'),
    'dates',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'day',to_char(day,'MM-DD')))
      from public.family_anniversaries where family_id=fam),'[]'),
    'birthdays',coalesce((select jsonb_agg(jsonb_build_object('name',display_name,'day',to_char(birth_date,'MM-DD')))
      from public.members where family_id=fam and deleted_at is null and birth_date is not null),'[]'));
end;
$$;
revoke all on function public.my_familiar(text,text,int),public.holiday_book(text,int,text,text,date,uuid) from public,anon;
grant execute on function public.my_familiar(text,text,int),public.holiday_book(text,int,text,text,date,uuid) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0051_wardrobe.sql
-- ═══════════════════════════════════════════════════════════════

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


-- ═══════════════════════════════════════════════════════════════
-- 0052_living_room.sql
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.room_visits(
  member_id uuid primary key references public.members(id) on delete cascade,
  visible boolean not null default false,
  revision int not null default 0
);
alter table public.room_visits enable row level security;
revoke all on public.room_visits from public,anon,authenticated;

create or replace function public.living_room(p_visible boolean default null,p_revision int default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid:=public.current_member_id();
  fam uuid:=public.current_family_id();
  d date;
  y int;
  pref public.room_visits%rowtype;
  guests jsonb;
  toys jsonb;
begin
  select (now() at time zone f.timezone)::date into d
    from public.members m join public.families f on m.family_id=f.id
    where m.id=me and m.family_id=fam and m.deleted_at is null;
  if d is null then raise exception 'forbidden'; end if;
  if p_visible is not null then
    insert into public.room_visits(member_id) values(me) on conflict do nothing;
    update public.room_visits set visible=p_visible,revision=revision+1
      where member_id=me and revision=p_revision returning * into pref;
    if not found then raise exception 'Настройка изменилась. Обнови гостиную'; end if;
  else
    select * into pref from public.room_visits where member_id=me;
  end if;
  select jsonb_agg(jsonb_build_object('kind',p.species,'look',
      (jsonb_build_object('scarf',case when a.n>=5 then 'mint' else 'none' end,
        'badge',case when a.n>=15 then 'star' else 'none' end,
        'coat',case when a.n>=30 then 'cape' else 'none' end,
        'hat',case when a.n>=30 then 'crown' else 'none' end)
       || coalesce(w.outfits->p.species->(w.worn->>p.species),'{}')) - 'sky' - 'spark')
      order by m.id) into guests
    from public.members m join public.room_visits v on v.member_id=m.id and v.visible
    join public.member_familiars p on p.member_id=m.id and p.species<>'none'
    left join public.member_wardrobes w on w.member_id=m.id
    cross join lateral (select count(*) n from public.assignments
      where family_id=fam and assignee_id=m.id and status='approved') a
    where m.family_id=fam and m.deleted_at is null and m.id<>me;
  y:=extract(year from d)::int-case when extract(month from d)=1 then 1 else 0 end;
  if extract(month from d)=12 or to_char(d,'MM-DD') between '01-01' and '01-07' then
    select jsonb_agg(jsonb_build_array(t.item,coalesce(l.slots[t.item],t.item)) order by t.item)
      into toys from public.winter_marks t left join public.winter_layout l
        on l.family_id=t.family_id and l.season=t.season
      where t.family_id=fam and t.season=y and t.item<=31;
    toys:=coalesce(toys,'[]');
  end if;
  return jsonb_build_object('visible',coalesce(pref.visible,false),'revision',coalesce(pref.revision,0),
    'guests',coalesce(guests,'[]'),'cards',public.winter_adventure()->'cards','toys',toys,'birthday',exists(
      select from public.members where family_id=fam and deleted_at is null
      and to_char(birth_date,'MM-DD')=to_char(d,'MM-DD')));
end;
$$;
revoke all on function public.living_room(boolean,int) from public,anon;
grant execute on function public.living_room(boolean,int) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0053_pet_bonds.sql
-- ═══════════════════════════════════════════════════════════════

alter table public.member_familiars add column if not exists room_token uuid not null default gen_random_uuid();
create table if not exists public.pet_bonds(
  family_id uuid references public.families(id) on delete cascade,
  a text not null, b text not null, hearts int not null check(hearts between 1 and 6),
  touched timestamptz not null default now(),
  primary key(family_id,a,b), check(a<b)
);
alter table public.pet_bonds enable row level security;
revoke all on public.pet_bonds from public,anon,authenticated;

-- Only the current species of an opted-in guest or the viewer's own pet.
create or replace function public.room_bonds(p_a text default null,p_b text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  fam uuid:=public.current_family_id();
  me uuid:=public.current_member_id();
  allowed text[];
begin
  if not exists(select from public.members where id=me and family_id=fam and deleted_at is null)
    then raise exception 'forbidden'; end if;
  select array['fox']||array(select p.room_token::text||':'||p.species from public.member_familiars p
    join public.members m on m.id=p.member_id left join public.room_visits v on v.member_id=m.id
    where m.family_id=fam and m.deleted_at is null and p.species<>'none' and (v.visible or m.id=me)) into allowed;
  if p_a is not null or p_b is not null then
    if p_a is null or p_b is null or p_a=p_b or not(p_a=any(allowed) and p_b=any(allowed))
      then raise exception 'Пара недоступна'; end if;
    insert into public.pet_bonds as old(family_id,a,b,hearts) values(fam,least(p_a,p_b),greatest(p_a,p_b),1)
      on conflict(family_id,a,b) do update set hearts=old.hearts+1,touched=now()
      where old.hearts<6 and old.touched<=now()-interval '5 seconds';
  end if;
  return coalesce((select jsonb_object_agg(a||'|'||b,hearts) from public.pet_bonds
    where family_id=fam and a=any(allowed) and b=any(allowed)),'{}');
end;
$$;
revoke all on function public.room_bonds(text,text) from public,anon;
grant execute on function public.room_bonds(text,text) to authenticated;

create or replace function public.living_room(p_visible boolean default null,p_revision int default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid:=public.current_member_id();
  fam uuid:=public.current_family_id();
  d date;
  y int;
  pref public.room_visits%rowtype;
  guests jsonb;
  toys jsonb;
begin
  select (now() at time zone f.timezone)::date into d
    from public.members m join public.families f on m.family_id=f.id
    where m.id=me and m.family_id=fam and m.deleted_at is null;
  if d is null then raise exception 'forbidden'; end if;
  if p_visible is not null then
    insert into public.room_visits(member_id) values(me) on conflict do nothing;
    update public.room_visits set visible=p_visible,revision=revision+1
      where member_id=me and revision=p_revision returning * into pref;
    if not found then raise exception 'Настройка изменилась. Обнови гостиную'; end if;
  else
    select * into pref from public.room_visits where member_id=me;
  end if;
  select jsonb_agg(jsonb_build_object('token',p.room_token::text||':'||p.species,'kind',p.species,'look',
      (jsonb_build_object('scarf',case when a.n>=5 then 'mint' else 'none' end,
        'badge',case when a.n>=15 then 'star' else 'none' end,
        'coat',case when a.n>=30 then 'cape' else 'none' end,
        'hat',case when a.n>=30 then 'crown' else 'none' end)
       || coalesce(w.outfits->p.species->(w.worn->>p.species),'{}')) - 'sky' - 'spark')
      order by m.id) into guests
    from public.members m join public.room_visits v on v.member_id=m.id and v.visible
    join public.member_familiars p on p.member_id=m.id and p.species<>'none'
    left join public.member_wardrobes w on w.member_id=m.id
    cross join lateral (select count(*) n from public.assignments
      where family_id=fam and assignee_id=m.id and status='approved') a
    where m.family_id=fam and m.deleted_at is null and m.id<>me;
  y:=extract(year from d)::int-case when extract(month from d)=1 then 1 else 0 end;
  if extract(month from d)=12 or to_char(d,'MM-DD') between '01-01' and '01-07' then
    select jsonb_agg(jsonb_build_array(t.item,coalesce(l.slots[t.item],t.item)) order by t.item)
      into toys from public.winter_marks t left join public.winter_layout l
        on l.family_id=t.family_id and l.season=t.season
      where t.family_id=fam and t.season=y and t.item<=31;
    toys:=coalesce(toys,'[]');
  end if;
  return jsonb_build_object(
    'mine',(select room_token::text||':'||species from public.member_familiars where member_id=me and species<>'none'),
    'win',(select max(decided_at) from public.assignments where family_id=fam and status='approved'
       and decided_at>=(d::timestamp at time zone (select timezone from public.families where id=fam))),
    'bonds',public.room_bonds(),
    'visible',coalesce(pref.visible,false),'revision',coalesce(pref.revision,0),
    'guests',coalesce(guests,'[]'),'cards',public.winter_adventure()->'cards','toys',toys,'birthday',exists(
      select from public.members where family_id=fam and deleted_at is null
      and to_char(birth_date,'MM-DD')=to_char(d,'MM-DD')));
end;
$$;
revoke all on function public.living_room(boolean,int) from public,anon;
grant execute on function public.living_room(boolean,int) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0054_family_home.sql
-- ═══════════════════════════════════════════════════════════════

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


-- ═══════════════════════════════════════════════════════════════
-- 0055_task_hub.sql
-- ═══════════════════════════════════════════════════════════════

-- Центр дел. Права проверяются заново при каждом открытии карточки.
alter table public.assignments add column if not exists home_effect text;
alter table public.task_templates add column if not exists cycle jsonb;
create table if not exists public.task_journal(
 id bigint generated always as identity primary key,
 task uuid not null references public.assignments on delete cascade,
 actor uuid references public.members on delete set null,
 stamp timestamptz not null default clock_timestamp(),
 kind text not null, body text, checked boolean default false
);
create index if not exists task_journal_task on public.task_journal(task,id);
alter table public.task_journal enable row level security;
revoke all on public.task_journal from public,anon,authenticated;

create or replace function public.hub_log() returns trigger language plpgsql security definer set search_path=public as $$
declare event text;
begin
 if tg_table_name='quest_home' then
   if new.task is distinct from old.task and old.task is not null then
     insert into public.task_journal(task,actor,kind) select id,old.member_id,'Остановлен таймер' from public.assignments where id=old.task;
   end if;
   if new.task is not null then
     insert into public.task_journal(task,actor,kind) values(new.task,new.member_id,
       case when new.paused is not null then 'Пауза' when old.paused is not null and old.task=new.task then 'Продолжение' else 'Запущен таймер' end);
   end if;
 else
   event:=case when tg_op='INSERT' then 'Создано'
     when new.status is distinct from old.status then case new.status when 'approved' then 'Выполнено'
     when 'submitted' then 'На проверке' when 'rejected' then 'Возвращено' when 'cancelled' then 'Отменено'
     when 'missed' then 'Пропущено' else 'Изменён статус' end
     when new.assignee_id is distinct from old.assignee_id then 'Изменён исполнитель'
     when new.due_date is distinct from old.due_date or new.due_at is distinct from old.due_at then 'Изменён срок'
     else 'Изменено' end;
   insert into public.task_journal(task,actor,kind) values(new.id,public.current_member_id(),event);
 end if;
 return new;
end $$;
drop trigger if exists hub_task_log on public.assignments;
create trigger hub_task_log after insert or update of title,status,assignee_id,due_date,due_at,description,home_effect on public.assignments
 for each row execute function public.hub_log();
drop trigger if exists hub_focus_log on public.quest_home;
create trigger hub_focus_log after update of task,paused,until_at on public.quest_home for each row execute function public.hub_log();

create or replace function public.hub_detail(p_id uuid,p_op text default 'read',p_value text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare a public.assignments; me uuid:=public.current_member_id();
begin
 select * into a from public.assignments where id=p_id and family_id=public.current_family_id()
 and (assignee_id=me or created_by=me or public.is_admin()) for update;
 if not found or me is null then raise exception 'Карточка недоступна'; end if;
 if p_op='effect' and a.status in ('pending','rejected') and (a.created_by=me or public.is_admin())
 and p_value in ('','home','dishes','garden','laundry','trash','cooking','pet','book','toys','bed','cleaning','upstairs') then
   update public.assignments set home_effect=nullif(p_value,'') where id=p_id;
 elsif p_op='toggle' and a.status in ('pending','rejected') then
   update public.task_journal set checked=not checked where task=p_id and id=p_value::bigint and kind='Шаг';
 elsif (p_op in ('Комментарий','Спасибо','Шаг') and length(trim(p_value)) between 1 and 500
   and (p_op<>'Шаг' or a.status in ('pending','rejected')))
   or (p_op='Фото' and a.assignee_id=me and a.status in ('pending','rejected','submitted')
     and length(p_value)<180000 and p_value ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/=]+$'
     and (select count(*) from public.task_journal where task=p_id and kind='Фото')<3) then
   insert into public.task_journal(task,actor,kind,body) values(p_id,me,p_op,trim(p_value));
 elsif p_op='remove' then
   delete from public.task_journal where task=p_id and actor=me and kind in ('Фото','Комментарий','Шаг') and id=p_value::bigint;
 elsif p_op is distinct from 'read' then raise exception 'Проверь действие, права или размер фото'; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',j.id,'name',m.display_name,'own',j.actor=me,
 'stamp',j.stamp,'kind',j.kind,'body',j.body,'checked',j.checked) order by j.id desc),'[]')
 from public.task_journal j left join public.members m on m.id=j.actor where j.task=p_id);
end $$;

create or replace function public.hub_start(p_id uuid,p_revision bigint,p_seconds int) returns void
language plpgsql security definer set search_path=public as $$
begin
 perform public.claim_assignment(p_id);
 perform public.change_focus(p_revision,p_id,'start',p_seconds);
end $$;

create or replace function public.hub_day(t public.task_templates,d date) returns boolean
language plpgsql stable set search_path=public as $$
declare c jsonb:=t.cycle; anchor date:=(c->>'start')::date; n int:=(c->>'interval')::int; last_day date;
begin
 if c is null then return t.recurrence='daily' or (t.recurrence='weekly' and (t.weekdays is null or extract(isodow from d)::int=any(t.weekdays)))
   or (t.recurrence='monthly' and extract(day from d)=1); end if;
 if d<anchor then return false; end if;
 case c->>'mode'
 when 'week' then return extract(isodow from d)::int=any(t.weekdays) and ((d-anchor)/7)%n=0;
 when 'month' then return extract(day from d)=extract(day from anchor);
 when 'year' then return to_char(d,'MMDD')=to_char(anchor,'MMDD');
 when 'after' then
   select max((a.decided_at at time zone f.timezone)::date) into last_day from public.assignments a
    join public.families f on f.id=a.family_id where a.template_id=t.id and a.status='approved';
   return d=coalesce(last_day+n,anchor);
 else return (d-anchor)%n=0;
 end case;
end $$;

create or replace function public.hub_owner(t public.task_templates,d date) returns uuid
language plpgsql stable set search_path=public as $$
declare c jsonb:=t.cycle; ids uuid[]; pos integer; today date;
begin
 if c is null then return t.assignee_id; end if;
 select array_agg(m.id order by i) into ids from jsonb_array_elements_text(c->'people') with ordinality x(id,i)
 join public.members m on m.id=x.id::uuid and m.family_id=t.family_id and m.deleted_at is null;
 if ids is null then return null; end if;
 select (now() at time zone timezone)::date into today from public.families where id=t.family_id;
 pos:=case when c->>'order'='weekday' then extract(isodow from d)::int-1
 else (select count(*) from public.assignments a where a.template_id=t.id and a.due_date<d) end;
 -- Учитываем ещё не созданные дни прогноза в пределах ближайшего года.
 if c->>'order'='turn' and d>today+1 and d<=today+366 then
   pos:=pos+(select count(*) from generate_series(1,d-today-1) i where public.hub_day(t,today+i)
     and not exists(select from public.assignments a where a.template_id=t.id and a.due_date=today+i));
 end if;
 for k in 0..cardinality(ids)-1 loop
   if not coalesce(ids[1+(pos+k)%cardinality(ids)]::text=c->>'away' and d<=(c->>'until')::date,false)
    then return ids[1+(pos+k)%cardinality(ids)]; end if;
 end loop;
 return null;
end $$;
create or replace function public.materialize_daily(
  p_family uuid default null,
  p_date date default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int := 0;
  v_family uuid := p_family;
begin
  if auth.uid() is not null then
    if not public.is_admin() or (p_family is not null and p_family <> public.current_family_id())
    then raise exception 'forbidden'; end if;
    v_family := public.current_family_id();
  end if;
  insert into public.assignments (family_id, template_id, title, category, assignee_id,
                                  created_by, kind, weight, approval, due_date, due_at, source, economy_daily, duration_minutes)
  select t.family_id, t.id, t.title, t.category, public.hub_owner(t,d.day),
         t.created_by, t.kind, t.base_weight, t.approval, d.day,
         -- Если день сегодняшний, а время дедлайна уже прошло (например, задачи
         -- создаются в 21:00, а «завтрак» был в 08:30) — создаём задачу БЕЗ дедлайна,
         -- иначе она родится сразу просроченной.
         case
           when t.economy_daily then ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone)
           when d.day = (now() at time zone f.timezone)::date
                and ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone) < now()
             then null
           else ((d.day + coalesce(t.due_time, time '23:59')) at time zone f.timezone)
         end,
         'template', t.economy_daily, t.duration_minutes
  from public.task_templates t
  join public.families f on f.id = t.family_id
  left join public.family_economy e on e.family_id = t.family_id
  cross join lateral (
    select coalesce(p_date, (now() at time zone f.timezone)::date) as day
  ) d
  where t.active
    and (v_family is null or t.family_id = v_family)
    and (not t.economy_daily or d.day >= e.starts_on)
    and (e.starts_on is null or d.day < e.starts_on or t.id not between
      '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid)
    and public.hub_day(t,d.day)
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.family_week(p_start date)
returns jsonb language sql stable security definer set search_path=public as $$
  with family as (
    select f.id,f.timezone,(now() at time zone f.timezone)::date as today
    from public.families f where f.id=public.current_family_id()
  ), schedule as (
    select a.id,a.due_date as day,a.due_at,a.duration_minutes,a.status,a.assignee_id,
      a.personal_work_mode='together' as team,
      case when a.assignee_id is null or a.assignee_id=public.current_member_id()
        or a.created_by=public.current_member_id() or public.is_admin() or a.personal_work_mode='together'
        then a.title else 'Личное дело' end as title,
      (select jsonb_agg(p.member_id) from public.task_participants p where p.assignment_id=a.id) as participants
    from family f join public.assignments a on a.family_id=f.id
    where a.due_date between p_start and p_start+6 and a.status not in ('cancelled','skipped')
    union all
    select t.id,d.day,((d.day+coalesce(t.due_time,time '23:59')) at time zone f.timezone),
      t.duration_minutes,'planned',public.hub_owner(t,d.day),false,
      case when public.hub_owner(t,d.day) is null or public.hub_owner(t,d.day)=public.current_member_id()
        or t.created_by=public.current_member_id() or public.is_admin() then t.title else 'Личное дело' end,null
    from family f join public.task_templates t on t.family_id=f.id
    left join public.family_economy e on e.family_id=f.id
    cross join lateral (select p_start+i as day from generate_series(0,6) i) d
    where d.day>f.today and t.active and (not t.economy_daily or d.day>=e.starts_on)
      and (e.starts_on is null or d.day<e.starts_on or t.id not between
        '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid)
      and public.hub_day(t,d.day)
      and not exists (select 1 from public.assignments a where a.template_id=t.id and a.due_date=d.day)
  )
  select jsonb_build_object('members',coalesce((select jsonb_agg(jsonb_build_object(
    'id',m.id,'name',m.display_name,'color',m.color) order by m.display_name)
    from public.members m join family f on m.family_id=f.id where m.deleted_at is null),'[]'::jsonb),
    'tasks',coalesce((select jsonb_agg(to_jsonb(s) order by day,due_at,title) from schedule s),'[]'::jsonb));
$$;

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
      when home_effect is not null then home_effect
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

create or replace function public.task_hub()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  f record;
  v_day date;
  v_result jsonb;
  v_can_edit_unowned boolean;
begin
  select * into m from public.members where user_id = auth.uid() and deleted_at is null limit 1;
  if not found then return '[]'::jsonb; end if;

  v_can_edit_unowned := public.can_cancel_tasks();
  select * into f from public.families where id = m.family_id;
  v_day := (now() at time zone f.timezone)::date;

  select coalesce(
           jsonb_agg(to_jsonb(x) - 'sort_due'
                     order by x.sort_due nulls last, x.weight desc),
           '[]'::jsonb)
    into v_result
  from (
    select a.created_by,a.created_at,a.template_id,a.home_effect,owner.display_name as author,
           case when h.paused is not null then 'paused' when h.until_at>now() then 'working'
                when h.task is not null then 'expired' end as focus,
           h.until_at,h.paused,a.id, a.title, a.duration_minutes, a.category, a.kind, a.weight, a.approval, a.status,
           a.due_at, a.due_date, a.coins_awarded, a.xp_awarded, a.source,
           a.submitted_at, a.decided_at, a.description, a.task_image, a.personal_work_mode,
           c.reason as cancellation_reason,
           case when a.status = 'rejected' then a.note end as review_reason,
           a.assignee_id, assignee.display_name as assignee_name, a.template_id is not null as fixed_day,
           a.economy_daily or coalesce(t.recurrence = 'daily', false) as keep_all_day,
           (a.status in ('pending', 'rejected') and
             (coalesce(a.created_by = m.id, false) or (a.created_by is null and v_can_edit_unowned))) as can_edit,
           (a.assignee_id is null and a.status = 'pending' and a.personal_work_mode is distinct from 'together') as in_pool,
           (a.assignee_id = m.id) as mine,
           case when a.due_at is not null and now() > a.due_at and a.status = 'pending'
                then true else false end as overdue,
           coalesce(a.due_at, a.created_at) as sort_due
    from public.assignments a
    left join public.quest_home h on h.member_id=a.assignee_id and h.task=a.id
    left join public.members owner on owner.id=a.created_by
    left join public.members assignee on assignee.id = a.assignee_id
    left join public.task_templates t on t.id = a.template_id
    left join public.assignment_cancellations c on c.assignment_id = a.id
    where a.family_id = m.family_id
      and (a.assignee_id=m.id or a.created_by=m.id or public.is_admin()
        or a.personal_work_mode='together' or (a.assignee_id is null and a.status='pending'))
      and (a.status in ('pending','rejected','submitted') or coalesce(a.due_date,a.decided_at::date,a.created_at::date)>=v_day-90)
  ) x;

  return jsonb_build_object('tasks',v_result,'load',coalesce((
    select jsonb_agg(to_jsonb(l)) from (
      select a.assignee_id as id,count(*) as n,coalesce(sum(a.duration_minutes),0) as mins,
        bool_or(a.duration_minutes is null) as unknown,
        count(*) filter(where h.paused is null and h.until_at>now()) as working
      from public.assignments a left join public.quest_home h on h.member_id=a.assignee_id and h.task=a.id
      where a.family_id=m.family_id and a.assignee_id is not null and a.status in ('pending','rejected')
        and (a.due_date=v_day or a.assignee_id=m.id or a.created_by=m.id or public.is_admin())
        and (a.due_date is null or a.due_date<=v_day) and a.personal_work_mode is distinct from 'together'
      group by a.assignee_id
    ) l
  ),'[]'),'series',coalesce((
    select jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'days',t.weekdays,'repeat',t.recurrence,
      'category',t.category,'time',t.due_time,'duration',t.duration_minutes,'approval',t.approval,
      'cycle',t.cycle,'locked',t.economy_daily or t.created_by is null,'owner',t.assignee_id) order by t.title)
    from public.task_templates t where t.family_id=m.family_id and t.active and t.recurrence<>'none'
    and (t.assignee_id=m.id or t.created_by=m.id or public.is_admin() or (t.assignee_id is null and t.cycle is null)
      or t.cycle->'people' ? m.id::text or t.cycle->'people'='[]'::jsonb)
    and (t.id not between '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid
      or not exists(select from public.family_economy where family_id=m.family_id and starts_on<=v_day))
  ),'[]'));

end;
$$;
create or replace function public.hub_series(p_id uuid,p_rule jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare fam uuid:=public.current_family_id(); today date; mins int:=(p_rule->>'duration')::int;
 days smallint[]; first_id uuid; start_day date:=(p_rule->>'start')::date;
begin
 if not public.is_admin() or fam is null then raise exception 'Недостаточно прав'; end if;
 if p_id is not null then
   perform 1 from public.task_templates where id=p_id and family_id=fam and active and not economy_daily and created_by is not null for update;
   if not found then raise exception 'Серия защищена'; end if;
   if p_rule is null then update public.task_templates set active=false where id=p_id; return; end if;
 end if;
 select (now() at time zone timezone)::date into today from public.families where id=fam;
 days:=array(select jsonb_array_elements_text(p_rule->'days')::smallint);
 first_id:=(p_rule->'people'->>0)::uuid;
 if not coalesce(length(trim(p_rule->>'title')) between 1 and 100 and length(p_rule->>'category') between 1 and 50
   and p_rule->>'mode' in ('interval','week','month','year','after') and start_day>=today and isfinite(start_day)
   and p_rule->>'order' in ('turn','weekday')
   and (coalesce(p_rule->>'away','')='' or ((p_rule->'people') ? (p_rule->>'away') and (p_rule->>'until')::date>=today and jsonb_array_length(p_rule->'people')>1))
   and (p_rule->>'interval')::int between 1 and 365 and p_rule->>'approval' in ('review','auto')
   and jsonb_typeof(p_rule->'people')='array' and jsonb_array_length(p_rule->'people')<=50
   and (p_rule->>'mode'<>'week' or (cardinality(days)>0 and days <@ array[1,2,3,4,5,6,7]::smallint[])),false)
   or exists(select from jsonb_array_elements_text(p_rule->'people') x where not exists(
     select from public.members where id=x::uuid and family_id=fam and deleted_at is null))
   or length(p_rule::text)>4000 then raise exception 'Проверь расписание и участников'; end if;
 if p_id is null then
   insert into public.task_templates(family_id,created_by,title) values(fam,public.current_member_id(),p_rule->>'title') returning id into p_id;
 end if;
 update public.task_templates set title=trim(p_rule->>'title'),category=p_rule->>'category',duration_minutes=mins,
   base_weight=public.coins_for_task_minutes(mins),approval=p_rule->>'approval',assignee_id=first_id,
   recurrence=case when p_rule->>'mode'='interval' and p_rule->>'interval'='1' then 'daily' else 'weekly' end,
   weekdays=days,due_time=(p_rule->>'time')::time,cycle=p_rule where id=p_id;
 if start_day=today then perform public.materialize_daily(fam,today); end if;
end $$;

revoke all on function public.hub_log(),public.hub_day(public.task_templates,date),public.hub_owner(public.task_templates,date) from public,anon,authenticated;
revoke all on function public.task_hub(),public.hub_detail(uuid,text,text),public.hub_start(uuid,bigint,int),public.hub_series(uuid,jsonb) from public,anon;
grant execute on function public.task_hub(),public.hub_detail(uuid,text,text),public.hub_start(uuid,bigint,int),public.hub_series(uuid,jsonb) to authenticated;

-- Вся группа подтверждается одной транзакцией с повторным расчётом наград.
create or replace function public.hub_approve(p_items jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare item jsonb;
begin
 if not public.can_cancel_tasks() or jsonb_array_length(p_items) not between 1 and 30 then raise exception 'Проверь выбор'; end if;
 for item in select value from jsonb_array_elements(p_items) order by value->>'id' loop
   perform public.camp_review_assignment((item->>'id')::uuid,(item->>'submitted_at')::timestamptz,item->'people',null);
 end loop;
end $$;
revoke all on function public.hub_approve(jsonb) from public,anon;
grant execute on function public.hub_approve(jsonb) to authenticated;

-- Дополнительный выбор сцены сохраняется вместе с делом, включая повтор запроса.
create or replace function public.hub_create(
  p_id uuid,p_title text,p_description text,p_category text,p_image text,p_mode text,
  p_date date,p_time time,p_assignee uuid,p_duration integer,p_effect text
) returns uuid language plpgsql security definer set search_path=public as $$
declare task uuid;
begin
 task:=public.create_timed_family_task(p_id,p_title,p_description,p_category,p_image,p_mode,p_date,p_time,p_assignee,p_duration);
 if exists(select from public.assignments where id=task and home_effect is null) then
   perform public.hub_detail(task,'effect',p_effect);
 end if;
 return task;
end $$;
revoke all on function public.hub_create(uuid,text,text,text,text,text,date,time,uuid,int,text) from public,anon;
grant execute on function public.hub_create(uuid,text,text,text,text,text,date,time,uuid,int,text) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0056_family_life.sql
-- ═══════════════════════════════════════════════════════════════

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


-- ═══════════════════════════════════════════════════════════════
-- 0057_family_days.sql
-- ═══════════════════════════════════════════════════════════════

-- Общие списки и согласованные действия. Клиент передаёт версию открытой записи.
create table if not exists public.family_days(
 id uuid primary key, family_id uuid not null references public.families on delete cascade,
 author uuid not null references public.members on delete cascade,
 kind text not null, title text not null, note text not null default '', day date,
 target uuid references public.members on delete cascade,
 details jsonb not null default '{}', state text not null default 'open',
 revision int not null default 0, stamp timestamptz not null default now(), deadline timestamptz
);
create index if not exists family_days_family on public.family_days(family_id,stamp desc);
alter table public.family_days enable row level security;
revoke all on public.family_days from public,anon,authenticated;

create table if not exists public.family_minutes(
 member_id uuid references public.members on delete cascade,
 task uuid references public.assignments on delete cascade,
 started timestamptz, seconds int not null default 0, primary key(member_id,task)
);
alter table public.family_minutes enable row level security;
revoke all on public.family_minutes from public,anon,authenticated;
create or replace function public.life_watch_timer() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if old.task is not null and old.paused is null then
   update public.family_minutes set seconds=seconds+greatest(0,extract(epoch from least(now(),old.until_at)-started)::int),
     started=null where member_id=old.member_id and task=old.task and started is not null;
 end if;
 if new.task is not null and new.paused is null then
   insert into public.family_minutes(member_id,task,started) values(new.member_id,new.task,now())
   on conflict(member_id,task) do update set started=now();
 end if;
 return null;
end $$;
drop trigger if exists life_clock on public.quest_home;
create trigger life_clock after update of task,paused,until_at on public.quest_home for each row execute function public.life_watch_timer();
revoke all on function public.life_watch_timer() from public,anon,authenticated;

create or replace function public.life_state(p_span int default 7) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare fam uuid:=public.current_family_id(); me uuid:=public.current_member_id(); today date; zone text;
begin
 select timezone,(now() at time zone timezone)::date into zone,today from public.families where id=fam;
 if me is null then raise exception 'Войди в семью'; end if;
 return jsonb_build_object('now',now(),'day',today,'items',coalesce((
 select jsonb_agg(to_jsonb(d)-'family_id' order by stamp desc) from public.family_days d where family_id=fam
 and (kind<>'offer' or me in (author,target))
 and (kind<>'capsule' or day<=today or author=me)
 and (state<>'closed' or stamp>now()-interval '30 days')),'[]'),
 'members',(select jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name,'role',m.role,
 'done',z.done,'minutes',z.minutes,'timed',z.timed,'unknown',z.unknown,'helped',
 (select count(*) from public.economy_help h join public.assignments a on a.id=h.assignment_id where h.helper_id=m.id
 and h.status='closed' and (a.decided_at at time zone zone)::date between today-least(366,greatest(1,p_span))+1 and today)))
 from public.members m cross join lateral (
 select count(*) done,coalesce(sum(case when f.seconds>=60 then round(f.seconds/60.0) else a.duration_minutes end),0) minutes,
 coalesce(sum(f.seconds),0) timed,count(*) filter(where coalesce(f.seconds,0)<60 and a.duration_minutes is null) unknown
 from public.assignments a left join public.family_minutes f on f.task=a.id and f.member_id=m.id
 where a.assignee_id=m.id and a.family_id=fam and a.status='approved'
 and (a.decided_at at time zone zone)::date between today-least(366,greatest(1,p_span))+1 and today
 )z where m.family_id=fam and m.deleted_at is null));
end $$;

create or replace function public.life_change(p_id uuid,p_op text,p_rev int,p_data jsonb default '{}')
returns void language plpgsql security definer set search_path=public as $$
declare me uuid:=public.current_member_id(); fam uuid:=public.current_family_id(); d public.family_days;
 today date; zone text; admin boolean:=public.is_admin(); owner boolean; msg text; dest text;
 audience uuid[]; important_for uuid[]:='{}'; minutes int; idx int; x jsonb; tid uuid; peer uuid; a public.assignments;
begin
 select timezone,(now() at time zone timezone)::date into zone,today from public.families where id=fam;
 if me is null or fam is null or p_id is null or p_data is null or jsonb_typeof(p_data)<>'object' or length(p_data::text)>10000
 then raise exception 'Проверь данные'; end if;
 if p_op='create' then
   d.id:=p_id; d.family_id:=fam; d.author:=me; d.kind:=p_data->>'kind'; d.title:=trim(p_data->>'title');
   d.day:=(p_data->>'day')::date; d.note:=coalesce(p_data->>'note',''); d.target:=(p_data->>'target')::uuid;
   d.state:='open';d.revision:=0;d.stamp:=now();
   if d.kind is null or d.kind not in ('mission','list','stock','menu','recipe','event','thanks','council','skill','capsule','room','wish','offer','limit','project','promise','story')
    or coalesce(length(d.title),0) not between 1 and 120 or length(d.note)>1800 or not isfinite(d.day)
    or (d.kind in ('event','capsule','menu','limit') and d.day is null)
    or (d.kind in ('offer','promise','thanks','limit','skill') and d.target is null)
    or (d.target is not null and not exists(select from public.members where family_id=fam and id=d.target and deleted_at is null))
    or (d.kind='limit' and not admin and d.target<>me)
    or (d.kind='capsule' and d.day<=today)
   then raise exception 'Укажи название, дату и участника'; end if;
   d.details:=jsonb_build_object('votes','[]'::jsonb,'members','[]'::jsonb,'value',left(p_data->>'value',80),'extra',left(p_data->>'extra',120));
   if d.kind in ('mission','project') then
     minutes:=coalesce((p_data->>'minutes')::int,15);
     if minutes not between 1 and 240 then raise exception 'Проверь длительность'; end if;
     select jsonb_agg(jsonb_build_object('text',left(trim(line),100))) into x
       from regexp_split_to_table(d.note,E'\n') line where trim(line)<>'';
     if x is null or jsonb_array_length(x)>30 then raise exception 'Добавь от 1 до 30 этапов'; end if;
     d.details:=d.details||jsonb_build_object('steps',x,'minutes',minutes,'members',jsonb_build_array(me));
   elsif d.kind='offer' then
     tid:=(p_data->>'task')::uuid; peer:=(p_data->>'other')::uuid;
     if d.target=me or not exists(select from public.assignments where id=tid and family_id=fam and assignee_id=me
       and status='pending' and personal_work_mode is distinct from 'together') or (peer is not null and not exists(
       select from public.assignments where id=peer and family_id=fam and assignee_id=d.target and status='pending'
       and personal_work_mode is distinct from 'together' and (created_by=me or admin)))
     then raise exception 'Проверь доступ к заданиям'; end if;
     select title into d.title from public.assignments where id=tid;
     d.details:=jsonb_build_object('task',tid,'other',peer,'otherTitle',(select title from public.assignments where id=peer));
   elsif d.kind='limit' then
     if coalesce((p_data->>'minutes')::int,-1) not between 0 and 1440 then raise exception 'Проверь лимит'; end if;
     d.details:=d.details||jsonb_build_object('minutes',(p_data->>'minutes')::int);
   end if;
   insert into public.family_days select d.* on conflict(id) do nothing;
   if not found then return; end if;
   msg:='Добавлено';
 else
   select * into d from public.family_days where id=p_id and family_id=fam and (kind<>'offer' or me in (author,target))
    and (kind<>'capsule' or day<=today or author=me) for update;
   if not found or d.revision is distinct from p_rev or d.state='closed' then raise exception 'Запись изменилась. Обнови список'; end if;
   owner:=admin or me=d.author;
   if p_op='close' and owner then d.state:='closed'; msg:='Завершено';
   elsif p_op='accept' and d.kind='offer' and d.state='open' and d.target=me then
     tid:=(d.details->>'task')::uuid; peer:=(d.details->>'other')::uuid;
     perform 1 from public.assignments where id in (tid,peer) order by id for update;
     for a in select * from public.assignments where id in (tid,peer) loop
       if a.family_id<>fam or a.assignee_id is distinct from (case when a.id=tid then d.author else me end)
        or a.status<>'pending' or a.personal_work_mode='together' or a.title is distinct from (case when a.id=tid then d.title else d.details->>'otherTitle' end)
        or exists(select from public.economy_help where assignment_id=a.id and status in ('open','accepted'))
        or exists(select from public.quest_home where task=a.id and (paused is not null or until_at>now()))
       then raise exception 'Дело изменилось, занято или уже выполняется'; end if;
     end loop;
     if (select count(*) from public.assignments where id in (tid,peer))<>(case when peer is null then 1 else 2 end)
       or not exists(select from public.members where id=d.author and deleted_at is null and family_id=fam)
     then raise exception 'Дело недоступно'; end if;
     update public.assignments set assignee_id=case when id=tid then me else d.author end where id in (tid,peer);
     d.state:='accepted';msg:='Передача принята';
   elsif p_op='decline' and d.kind in ('promise','offer') and d.target=me and d.state='open' then
     d.state:='declined';msg:='Предложение отклонено';
   elsif p_op='accept' and d.kind='promise' and d.target=me and d.state='open' then d.state:='accepted';msg:='Договорённость подтверждена';
   elsif p_op='vote' and d.kind in ('menu','recipe','event','wish','council','story') then
     x:=d.details->'votes';
     if x ? me::text then x:=x-me::text; msg:='Голос отозван'; else x:=x||jsonb_build_array(me);msg:='Новый голос';end if;
     d.details:=jsonb_set(d.details,'{votes}',x);
   elsif p_op='join' and d.kind in ('mission','project') and d.state in ('open','running') and not (d.details->'members' ? me::text) then
     d.details:=jsonb_set(d.details,'{members}',(d.details->'members')||jsonb_build_array(me));msg:='Новый участник';
   elsif p_op='start' and owner and d.kind='mission' and d.state='open' then
     d.deadline:=now()+make_interval(mins=>(d.details->>'minutes')::int);d.state:='running';msg:='Общий таймер запущен';
   elsif p_op in ('take','step','undo') and d.kind in ('mission','project') and d.state in ('open','running') and d.details->'members' ? me::text then
     idx:=(p_data->>'index')::int; x:=d.details->'steps'->idx;
     if x is null or idx<0 or (x->>'who' is not null and x->>'who'<>me::text and not owner)
       or (p_op='take' and x->>'who' is not null) or (p_op='undo')<>(x ? 'done') then raise exception 'Проверь этап';end if;
     if p_op='take' then x:=x||jsonb_build_object('who',me);msg:='Этап взят в работу';
     elsif p_op='undo' then x:=x-'done';msg:='Этап снова открыт';
     else x:=x||jsonb_build_object('who',me,'done',true);msg:='Этап выполнен';end if;
     d.details:=jsonb_set(d.details,array['steps',idx::text],x);
     if not exists(select from jsonb_array_elements(d.details->'steps') s where not (s ? 'done')) then d.state:='done';msg:='Все этапы выполнены!'; end if;
   elsif p_op='advance' and d.kind='skill' and admin and coalesce((d.details->>'level')::int,0)<5 then
     d.details:=d.details||jsonb_build_object('level',coalesce((d.details->>'level')::int,0)+1);msg:='Подтверждена новая ступень';
   elsif p_op='take' and d.kind='list' and d.state='open' and d.target is null then d.target:=me;msg:='Покупку взяли на себя';
   elsif p_op='state' and d.kind in ('stock','list','room') and p_data->>'state'=any(case d.kind
      when 'list' then array['open','bought','missing'] when 'stock' then array['open','low','out'] else array['open','clean','dirty'] end)
      and d.state<>p_data->>'state' then d.state:=p_data->>'state';msg:='Состояние обновлено';
   elsif p_op='edit' and (owner or d.kind in ('list','stock','menu','recipe')) and d.kind not in ('offer','mission','project','skill','limit')
     and length(trim(p_data->>'title')) between 1 and 120 and length(p_data->>'note')<=1800 then
     d.title:=trim(p_data->>'title');d.note:=p_data->>'note';msg:='Изменено';
   else raise exception 'Это действие недоступно';end if;
   update public.family_days set title=d.title,note=d.note,state=d.state,details=d.details,target=d.target,
     deadline=d.deadline,stamp=now(),revision=revision+1 where id=d.id;
 end if;
 if d.kind='offer' then audience:=array[d.author,d.target]; end if;
 if d.kind='capsule' then return; end if;
 if d.kind='mission' and p_op in ('create','start') then important_for:=null;
 else important_for:=array[d.author,d.target];end if;
 dest:=case d.kind when 'mission' then 'Уборка вместе' when 'project' then 'Проекты' when 'list' then 'Покупки'
 when 'stock' then 'Запасы' when 'recipe' then 'Рецепты' when 'menu' then 'Меню' when 'offer' then 'Обмен делами'
 when 'event' then 'Календарь' when 'limit' then 'План дня' when 'room' then 'Комнаты' when 'skill' then 'Навыки'
 when 'thanks' then 'Благодарность' when 'promise' then 'Договорённости' when 'story' then 'Наш мир'
 when 'wish' then 'Желания' else 'Семейный совет' end;
 perform public.life_emit(fam,me,'life:'||p_id||':'||p_op||':'||d.revision,dest||' · '||msg||
 case when d.kind in ('offer','limit','promise','event','thanks','skill') then '' else ' · '||d.title end,
 './#/life?tab='||d.kind,'other',important_for,audience);
end $$;
revoke all on function public.life_state(int),public.life_change(uuid,text,int,jsonb) from public,anon;
grant execute on function public.life_state(int),public.life_change(uuid,text,int,jsonb) to authenticated;

create or replace function public.life_distribute(p_plan jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare fam uuid:=public.current_family_id(); item jsonb; today date;
begin
 if not public.is_admin() or fam is null or jsonb_array_length(p_plan) not between 1 and 150 then raise exception 'Проверь план';end if;
 select (now() at time zone timezone)::date into today from public.families where id=fam;
 for item in select value from jsonb_array_elements(p_plan) order by value->>'task' loop
   update public.assignments set assignee_id=(item->>'member')::uuid
   where id=(item->>'task')::uuid and family_id=fam and assignee_id is null and status='pending'
   and personal_work_mode is distinct from 'together' and (due_date is null or due_date<=today)
   and exists(select from public.members where id=(item->>'member')::uuid and family_id=fam and deleted_at is null);
   if not found then raise exception 'Кто-то уже взял дело или изменился состав семьи. Обнови план'; end if;
 end loop;
end $$;
revoke all on function public.life_distribute(jsonb) from public,anon;
grant execute on function public.life_distribute(jsonb) to authenticated;

-- Персональные обзоры включаются самим участником.
alter table public.life_options add column if not exists morning time;
alter table public.life_options add column if not exists evening time;
create or replace function public.life_brief(p_save boolean default false,p_am time default null,p_pm time default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare me uuid:=public.current_member_id();
begin
 if me is null then raise exception 'Войди в семью'; end if;
 if p_save then
   insert into public.life_options(member_id,morning,evening) values(me,p_am,p_pm)
   on conflict(member_id) do update set morning=p_am,evening=p_pm;
 end if;
 return coalesce((select jsonb_build_object('am',morning,'pm',evening) from public.life_options where member_id=me),'{}');
end $$;
create or replace function public.life_summaries(p_stamp timestamptz default now()) returns integer
language plpgsql security definer set search_path=public as $$
declare n int;
begin
 insert into public.family_push_outbox(subscription_id,member_id,dedupe_key,title,body,url,important)
 select s.id,m.id,'overview:'||slot.typ||':'||local.d,'FamilyQuest · '||slot.label,
 'Осталось дел · '||tasks.n||' · по оценке '||tasks.minutes||' мин · выполнено сегодня '||tasks.done,
 './#/life?tab=plan',true
 from public.life_options opt join public.members m on m.id=opt.member_id and m.deleted_at is null
 join public.families f on f.id=m.family_id join public.push_subscriptions s on s.member_id=m.id
 left join public.member_family_push_preferences pref on pref.member_id=m.id
 cross join lateral (values('am','План дня',opt.morning),('pm','Итоги дня',opt.evening)) slot(typ,label,at_time)
 cross join lateral (select (p_stamp at time zone f.timezone)::date d, (p_stamp at time zone f.timezone)::time t) local
 cross join lateral (select count(*) filter(where status in ('pending','rejected')) n,
   coalesce(sum(duration_minutes) filter(where status in ('pending','rejected')),0) minutes,
   count(*) filter(where status='approved' and (decided_at at time zone f.timezone)::date=local.d) done
   from public.assignments where assignee_id=m.id and family_id=f.id and personal_work_mode is distinct from 'together'
   and (due_date<=local.d or due_date is null)) tasks
 where coalesce(pref.mode,'all')<>'digest' and local.t>=slot.at_time and local.t-slot.at_time<interval '5 minutes'
 and not coalesce(case when opt.quiet_from<opt.quiet_to then local.t>=opt.quiet_from and local.t<opt.quiet_to
 when opt.quiet_from>opt.quiet_to then local.t>=opt.quiet_from or local.t<opt.quiet_to else false end,false)
 on conflict(subscription_id,dedupe_key) do nothing;
 get diagnostics n=row_count;
 if n>0 then perform public.dispatch_family_push();end if;
 return n;
end $$;
revoke all on function public.life_summaries(timestamptz) from public,anon,authenticated;
revoke all on function public.life_brief(boolean,time,time) from public,anon;
grant execute on function public.life_brief(boolean,time,time) to authenticated;
do $$
begin
 if exists(select from pg_extension where extname='pg_cron') then
   perform cron.schedule('fq-life-overview','* * * * *','select public.life_summaries();');
 end if;
end $$;


-- ═══════════════════════════════════════════════════════════════
-- 0058_village.sql
-- ═══════════════════════════════════════════════════════════════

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


-- ═══════════════════════════════════════════════════════════════
-- 0059_family_media.sql
-- ═══════════════════════════════════════════════════════════════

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


-- ═══════════════════════════════════════════════════════════════
-- 0060_offline.sql
-- ═══════════════════════════════════════════════════════════════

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


-- ═══════════════════════════════════════════════════════════════
-- 0061_home_layout.sql
-- ═══════════════════════════════════════════════════════════════

-- Каждое помещение меняется независимо от урожая, кухни и соседних комнат.
create table if not exists public.home_layouts (
  family_id uuid references public.families(id) on delete cascade,
  zone smallint not null,
  revision integer not null,
  cells jsonb not null,
  primary key (family_id, zone)
);
alter table public.home_layouts enable row level security;
revoke all on public.home_layouts from public, anon, authenticated;

create or replace function public.home_layout(p_zone integer default null, p_revision integer default null, p_cells jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  fam uuid := public.current_family_id();
  cols integer := case when p_zone=5 then 6 else 4 end;
  cell jsonb;
  kind integer;
  previous jsonb;
  idx integer:=-1;
  moved integer[] := '{}';
begin
  if not exists(select from public.members where id=public.current_member_id()
      and family_id=fam and deleted_at is null) then raise exception 'forbidden'; end if;
  if p_zone is not null or p_cells is not null or p_revision is not null then
    if p_zone is null or p_zone not in (1,2,3,4,5,8,9,10,11,12) or p_revision is null
       or p_cells is null or jsonb_typeof(p_cells)<>'array' then raise exception 'Неверная планировка'; end if;
    if jsonb_array_length(p_cells)%cols<>0 or jsonb_array_length(p_cells)>cols*(case when p_zone=5 then 5 else 4 end)
       then raise exception 'Неверная площадь'; end if;
    for cell in select value from jsonb_array_elements(p_cells) loop
      idx:=idx+1;
      if cell='-1'::jsonb then continue; end if;
      if idx>=cols and p_cells->(idx-cols)='-1'::jsonb then raise exception 'Неверная форма'; end if;
      if jsonb_typeof(cell)<>'number' or cell::text !~ '^[0-9]{1,3}$' then raise exception 'Неверный предмет'; end if;
      if cell='0'::jsonb then continue; end if;
      kind := cell::integer%20;
      if cell::integer>=320 or kind not between 1 and 15 or
         (kind between 7 and 12 and p_zone<>5) or (kind>=13 and (p_zone<>1 or kind=any(moved)))
         then raise exception 'Неверный предмет'; end if;
      if kind>=13 then moved:=array_append(moved,kind); end if;
    end loop;
    if idx>=0 and not exists(select from jsonb_array_elements(p_cells) with ordinality t(v,i)
       where i>idx+1-cols and v<>'-1'::jsonb) then raise exception 'Неверная форма'; end if;
    insert into public.home_layouts values(fam,p_zone,0,'[]') on conflict do nothing;
    select cells into previous from public.home_layouts
      where family_id=fam and zone=p_zone and revision=p_revision for update;
    if not found then raise exception 'Планировка уже изменилась'; end if;
    if previous<>p_cells then
      update public.home_layouts set cells=p_cells,revision=revision+1 where family_id=fam and zone=p_zone;
      perform public.life_emit(fam,public.current_member_id(),'home_layout:'||p_zone,
        case when p_zone=5 then 'Изменилось обустройство двора' else 'Изменилась планировка комнаты' end,
        './#/den?view=house&zone='||p_zone,'other','{}'::uuid[]);
    end if;
  end if;
  return (select coalesce(jsonb_object_agg(zone,jsonb_build_object('revision',revision,'cells',cells)),'{}')
    from public.home_layouts where family_id=fam);
end $$;
revoke all on function public.home_layout(integer,integer,jsonb) from public,anon;
grant execute on function public.home_layout(integer,integer,jsonb) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0062_shared_home.sql
-- ═══════════════════════════════════════════════════════════════

-- В журнале только параметры сцены, без имён, токенов, заданий и координат кадров.
create table if not exists public.home_events(
 family_id uuid references public.families(id) on delete cascade,
 started bigint not null,
 place int not null,
 origin int not null,
 kind text not null,
 lead_slot int not null,
 action int not null,
 primary key(family_id,started)
);
alter table public.home_events enable row level security;
revoke all on public.home_events from public,anon,authenticated;

create or replace function public.home_tick(fam uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
 ms bigint:=floor(extract(epoch from now())*1000);
 stamp bigint:=ms/60000*60000;
 turn int:=(stamp/60000)::int;
 h int;
 prev public.home_events;
 dest int;
 mode text:='routine';
 job int:=0;
 areas int[];
 friends int;
begin
 select extract(hour from now() at time zone timezone) into h from public.families where id=fam;
 if h is null then return; end if;
 select * into prev from public.home_events where family_id=fam order by started desc limit 1;
 if prev.started>stamp-45000 then return; end if;
 select least(3,count(*)) into friends from public.members m join public.room_visits v on v.member_id=m.id
 join public.member_familiars p on p.member_id=m.id
 where m.family_id=fam and m.deleted_at is null and v.visible and p.species<>'none';
 select array_agg(zone order by zone) into areas from public.home_layouts
 where family_id=fam and jsonb_array_length(cells)>0 and exists(
   select from jsonb_array_elements_text(cells) with ordinality t(v,i)
   where (case when zone=5 then i=4 else i<=4 end) and v::int%20 in (0,12));
 if h<6 or h>=22 then
   dest:=3;
 elsif turn%3=0 and cardinality(areas)>0 then
   dest:=areas[1+(turn/6)%cardinality(areas)];
   mode:=case when friends>0 and turn%2=0 and exists(
     select from public.home_layouts l cross join lateral jsonb_array_elements_text(l.cells) with ordinality t(v,i)
     where l.family_id=fam and l.zone=dest and v::int%20 in (0,12)
       and (case when dest=5 then i=4 and ((l.cells->>2)::int%20 in (0,12) or (l.cells->>4)::int%20 in (0,12) or (l.cells->>9)::int%20 in (0,12))
       else i<=4 and ((i<4 and (l.cells->>(i::int))::int%20 in (0,12)) or (l.cells->>(i::int+3))::int%20 in (0,12)) end))
     then 'pair' else 'walk' end;
 elsif turn%3=1 and friends>0 then
   mode:='meet'; job:=(turn/3)%9;
   dest:=(array[4,12,1,11,1,2,2,9,14])[job+1];
 else
   dest:=case when turn%5=0 and h in (7,8,12,13,18,19) then 2
     else (array[1,2,4,5,6,8,9,10,11,12,13,14])[(turn+turn/12)%12+1] end;
 end if;
 insert into public.home_events values(fam,stamp,dest,coalesce(prev.place,1),mode,turn%(friends+1),job)
 on conflict do nothing;
 delete from public.home_events where family_id=fam and started<stamp-86400000;
end $$;

create or replace function public.home_heartbeat() returns void
language plpgsql security definer set search_path='' as $$
declare fam uuid;
begin
 for fam in select f.id from public.families f where exists(
   select from public.members m where m.family_id=f.id and m.deleted_at is null)
 loop perform public.home_tick(fam); end loop;
end $$;

create or replace function public.shared_home(p_since bigint default null,p_kind text default null,
 p_place int default null,p_actor int default 0,p_action int default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 fam uuid:=public.current_family_id();
 prev public.home_events;
 ms bigint;
 events jsonb;
begin
 if not exists(select from public.members where id=public.current_member_id() and family_id=fam and deleted_at is null)
 then raise exception 'forbidden'; end if;
 perform pg_advisory_xact_lock(hashtextextended(fam::text,62));
 perform public.home_tick(fam);
 select * into prev from public.home_events where family_id=fam order by started desc limit 1;
 ms:=floor(extract(epoch from clock_timestamp())*1000);
 if p_kind is not null then
   if p_since is distinct from prev.started then raise exception 'Сцена уже изменилась'; end if;
   if p_actor is null or p_actor not between 0 and 3 or p_place is null or p_place not between 1 and 14
     or p_kind not in ('call','all','walk','pair','meet') or p_action is null or p_action not between 0 and 17
     or (p_kind='meet' and (p_action>8 or p_place<>(array[4,12,1,11,1,2,2,9,14])[p_action+1]))
     or (p_kind in ('call','all') and p_action>0 and not (p_action=3 and p_place=7)
       and p_place<>(array[2,2,6,3,3,4,4,4,4,4,5,5,5,5,5,5,5])[p_action])
     or (p_kind in ('walk','pair') and p_action<>0)
     or (p_kind in ('walk','pair') and not exists(select from public.home_layouts
       where family_id=fam and zone=p_place and jsonb_array_length(cells)>0))
     or (p_place=7 and (select count(*) from public.assignments where family_id=fam and status='approved')<15)
     then raise exception 'Неверная сцена'; end if;
   if prev.kind in ('all','call','walk','pair','meet') and prev.started%60000<>0 and ms-prev.started<2000
     then raise exception 'Подожди пару секунд'; end if;
   insert into public.home_events values(fam,greatest(ms,prev.started+1),p_place,prev.place,p_kind,p_actor,p_action);
 end if;
 select jsonb_agg(to_jsonb(e) order by e.at desc) into events from (
  select started as at, place,origin,kind,lead_slot as actor,action from public.home_events
  where family_id=fam order by started desc limit 24
 ) e;
 return jsonb_build_object('now',floor(extract(epoch from clock_timestamp())*1000),'events',events,
   'layouts',(select jsonb_object_agg(zone,revision) from public.home_layouts where family_id=fam));
end $$;
revoke all on function public.home_tick(uuid),public.home_heartbeat(),public.shared_home(bigint,text,int,int,int) from public,anon,authenticated;
grant execute on function public.shared_home(bigint,text,int,int,int) to authenticated;

create or replace function public.home_recap() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(summary) order by summary.at desc),'[]') from (
   select min(started) as at, count(*) as total,
     count(*) filter(where kind in ('pair','meet')) as together,
     count(*) filter(where kind in ('walk','pair')) as walks,
     count(*) filter(where place=3 and kind='routine') as sleep
   from public.home_events where family_id=public.current_family_id()
     and started>=extract(epoch from now())*1000-86400000
     and exists(select from public.members where id=public.current_member_id()
       and family_id=public.current_family_id() and deleted_at is null)
   group by started/3600000
 ) summary
$$;
revoke all on function public.home_recap() from public,anon;
grant execute on function public.home_recap() to authenticated;
do $$
begin
 if exists(select from pg_extension where extname='pg_cron') then
   perform cron.schedule('fq-home-clock','* * * * *','select public.home_heartbeat();');
 end if;
end $$;


-- ═══════════════════════════════════════════════════════════════
-- 0063_pet_lives.sql
-- ═══════════════════════════════════════════════════════════════

-- Состояние доступно только через общий дом. Порядок как в commonGuests.
alter table public.home_events add column if not exists plan jsonb;
create table if not exists public.pet_lives(
 family_id uuid references public.families(id) on delete cascade,
 pet text not null,
 since_ms bigint not null default 0,
 zone int not null default 1,
 needs int[] not null default '{80,74,78,82,70,72,76,80,68}',
 visits int[] not null default array_fill(0,array[14]),
 encounters jsonb not null default '{}',
 memories jsonb not null default '[]',
 companion text,
 reason text not null default 'habit',
 scene int,
 primary key(family_id,pet)
);
alter table public.pet_lives enable row level security;
revoke all on public.pet_lives from public,anon,authenticated;

create or replace function public.pet_roster(fam uuid) returns text[]
language sql stable security definer set search_path='' as $$
 select array['fox']||array(
   select (p.room_token::text||':'||p.species) collate "C" as tag
   from public.members m join public.member_familiars p on p.member_id=m.id
   join public.room_visits v on v.member_id=m.id
   where m.family_id=fam and m.deleted_at is null and v.visible and p.species<>'none'
   order by tag limit 3)
$$;
revoke all on function public.pet_roster(uuid) from public,anon,authenticated;

create or replace function public.live_pets() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 fam uuid:=new.family_id;
 tags text[]:=public.pet_roster(fam);
 n int:=cardinality(tags);
 turn_no int:=floor(new.started/60000)::int;
 autonomous boolean:=new.started%60000=0;
 local_hour int;
 lead_i int:=new.lead_slot%n+1;
 other_i int:=lead_i%n+1;
 dest int:=new.place;
 mode text:=new.kind;
 job int:=new.action;
 m public.pet_lives;
 meters int[];
 preference int;
 species text;
 completed boolean;
 social boolean;
 why text;
 places int[]:='{}';
 origins int[]:='{}';
 partner text;
 lowest int:=101;
 need int;
 focus_need int:=0;
 best int:=-1;
 score int;
begin
 select extract(hour from to_timestamp(new.started/1000.0) at time zone timezone) into local_hour
 from public.families where id=fam;
 -- Сначала учитываем только закончившееся занятие, один раз. После отсутствия нет штрафов.
 for i in 1..n loop
   insert into public.pet_lives(family_id,pet,needs)
    values(fam,tags[i],array[84-i*5,78-i*4,85-i*3,80,72+i,64+i,80,83,67+i])
    on conflict do nothing;
   select * into m from public.pet_lives where family_id=fam and pet=tags[i] for update;
   if m.since_ms>=new.started then return null; end if;
   completed:=m.since_ms>0 and new.started-m.since_ms between 40000 and 150000;
   social:=m.companion is not null and m.companion=any(tags);
   if completed then
     for k in 1..9 loop
       if m.reason='night' and k not in (1,8) then continue; end if;
       m.needs[k]:=greatest(20,least(100,m.needs[k]+case k
         when 1 then case when m.zone=3 or m.scene=2 then 26 when m.zone=1 then 9 else -3 end
         when 2 then case when m.zone in (2,12,13) or m.scene=8 then 28 else -3 end
         when 3 then case when m.zone in (9,10) or m.scene=10 then 27 else -2 end
         when 4 then case when social or m.zone in (1,4,5,14) then 12 else -1 end
         when 5 then case when social then 24 when n=1 then 0 else -2 end
         when 6 then case when m.zone in (4,5,6,14) then 23 else -2 end
         when 7 then case when m.zone in (8,11,12,14) then 20 else -2 end
         when 8 then case when m.zone in (1,3,13) then 19 else -2 end
         when 9 then case when m.reason='habit' or m.zone in (2,6,9,11) then 18 else -2 end end));
     end loop;
     m.visits[m.zone]:=least(1000000,m.visits[m.zone]+1);
     if social then
       m.encounters:=jsonb_set(m.encounters,array[m.companion],to_jsonb(1+coalesce((m.encounters->>m.companion)::int,0)));
     end if;
     if m.memories->0->>'zone' is distinct from m.zone::text or social or m.scene is not null then
       m.memories:=jsonb_build_array(jsonb_build_object('at',m.since_ms,'zone',m.zone,'scene',m.scene,'company',social))||(m.memories-5);
     end if;
     update public.pet_lives set needs=m.needs,visits=m.visits,memories=m.memories,encounters=m.encounters
       where family_id=fam and pet=tags[i];
   end if;
   origins:=array_append(origins,m.zone);
   need:=array_position(m.needs,(select min(x) from unnest(m.needs) x));
   if m.needs[need]<lowest then lowest:=m.needs[need];focus_need:=need;
     if autonomous and mode='routine' then lead_i:=i; end if;
   end if;
 end loop;
 if autonomous and local_hour between 6 and 21 then
   if mode='routine' and lowest<=44 and n>1 and focus_need in (1,2,4,5) then
     mode:='meet';
     job:=case focus_need when 1 then 2 when 2 then 9 else 12 end;
     dest:=case when job=9 then 2 else 1 end;
   elsif mode='meet' and (turn_no/3)%2=0 then
     job:=9+((turn_no/6)%4);
     dest:=(array[2,2,11,1])[job-8];
   end if;
 end if;
 -- Встречи чередуются с выбором привычного напарника.
 other_i:=lead_i%n+1;
 if n>2 and autonomous and mode in ('meet','pair') then
   select * into m from public.pet_lives where family_id=fam and pet=tags[lead_i];
   for j in 1..n loop
     if j=lead_i then continue; end if;
     score:=coalesce((m.encounters->>tags[j])::int,0);
     if turn_no%2=1 then score:=1000000-score; end if;
     if score>best then best:=score; other_i:=j; end if;
   end loop;
 end if;
 for i in 1..n loop
   select * into m from public.pet_lives where family_id=fam and pet=tags[i];
   species:=case when i=1 then 'fox' else split_part(tags[i],':',2) end;
   preference:=case species when 'fox' then 2 when 'owl' then 11 when 'rabbit' then 4
       when 'penguin' then 9 when 'cat' then 1 else 14 end;
   meters:=m.needs;
   need:=array_position(meters,(select min(x) from unnest(meters) x));
   partner:=null;
   why:='choice';
   if mode in ('meet','pair') and n>1 and i in (lead_i,other_i) then
     partner:=tags[case when i=lead_i then other_i else lead_i end];
   end if;
   if mode='meet' and (job=5 or partner is not null) then
     m.zone:=dest; why:=case when job in (2,8,9,12) then 'care' else 'friends' end;
   elsif mode='all' or (mode='call' and i=lead_i) then
     m.zone:=dest;
   elsif mode='call' then
     m.zone:=origins[i];
   elsif mode in ('walk','pair') and (i=lead_i or partner is not null) then
     m.zone:=dest; why:='explore';
   elsif local_hour<6 or local_hour>=22 then
     m.zone:=3; why:='night';
   elsif meters[need]<54 then
     m.zone:=(array[3,2,10,1,13,4,11,1,preference])[need];
     why:=(array['rest','meal','wash','mood','company','play','learn','cozy','habit'])[need];
   elsif local_hour in (7,12,19) and turn_no%5=0 then
     m.zone:=2; why:='meal';
   elsif (turn_no+i)%4=0 then
     m.zone:=preference; why:='habit';
   elsif (turn_no+i)%5=0 and (select max(x) from unnest(m.visits) x)>2 then
     select ord::int into m.zone from unnest(m.visits) with ordinality t(x,ord)
       where ord<>3 order by x desc,ord limit 1;
     why:='favorite';
   else
     m.zone:=(array[1,2,4,5,6,8,9,10,11,12,13,14])[1+(turn_no+i*5)%12];
     why:='explore';
   end if;
   if mode='meet' and job<>5 and partner is null and m.zone=dest then
     m.zone:=case when dest=1 then 11 else 1 end;why:='cozy';
   end if;
   places:=array_append(places,m.zone);
   update public.pet_lives set since_ms=new.started,zone=m.zone,companion=partner,reason=why,
     scene=case when mode='meet' and (partner is not null or job=5) then job end
   where family_id=fam and pet=tags[i];
 end loop;
 update public.home_events set place=places[lead_i],origin=origins[lead_i],kind=mode,lead_slot=lead_i-1,
   action=case when mode='meet' and job>8 then (array[6,6,3,4])[job-8] else job end,
   plan=jsonb_build_object('zones',places,'origins',origins,'other',other_i-1,'job',job)
   where family_id=fam and started=new.started;
 return null;
end $$;
revoke all on function public.live_pets() from public,anon,authenticated;
drop trigger if exists pet_life_event on public.home_events;
create trigger pet_life_event after insert on public.home_events for each row execute function public.live_pets();

create or replace function public.shared_home(p_since bigint default null,p_kind text default null,
 p_place int default null,p_actor int default 0,p_action int default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 fam uuid:=public.current_family_id();
 prev public.home_events;
 tags text[];
 minds jsonb;
 ms bigint;
 events jsonb;
begin
 if not exists(select from public.members where id=public.current_member_id() and family_id=fam and deleted_at is null)
 then raise exception 'forbidden'; end if;
 perform pg_advisory_xact_lock(hashtextextended(fam::text,62));
 perform public.home_tick(fam);
 select * into prev from public.home_events where family_id=fam order by started desc limit 1;
 ms:=floor(extract(epoch from clock_timestamp())*1000);
 if p_kind is not null then
   if p_since is distinct from prev.started then raise exception 'Сцена уже изменилась'; end if;
   tags:=public.pet_roster(fam);
   if p_actor is null or p_actor not between 0 and cardinality(tags)-1 or p_place is null or p_place not between 1 and 14
     or (cardinality(tags)<2 and (p_kind='pair' or (p_kind='meet' and p_action<>5)))
     or p_kind not in ('call','all','walk','pair','meet') or p_action is null or p_action not between 0 and 17
     or (p_kind='meet' and (p_action>12 or p_place<>(array[4,12,1,11,1,2,2,9,14,2,2,11,1])[p_action+1]))
     or (p_kind in ('call','all') and p_action>0 and not (p_action=3 and p_place=7)
       and p_place<>(array[2,2,6,3,3,4,4,4,4,4,5,5,5,5,5,5,5])[p_action])
     or (p_kind in ('walk','pair') and p_action<>0)
     or (p_kind in ('walk','pair') and not exists(select from public.home_layouts
       where family_id=fam and zone=p_place and jsonb_array_length(cells)>0))
     or (p_place=7 and (select count(*) from public.assignments where family_id=fam and status='approved')<15)
     then raise exception 'Неверная сцена'; end if;
   if prev.kind in ('all','call','walk','pair','meet') and prev.started%60000<>0 and ms-prev.started<2000
     then raise exception 'Подожди пару секунд'; end if;
   insert into public.home_events values(fam,greatest(ms,prev.started+1),p_place,prev.place,p_kind,p_actor,p_action);
 end if;
 select jsonb_agg(to_jsonb(e) order by e.at desc) into events from (
  select started as at, place,origin,kind,lead_slot as actor,action,plan from public.home_events
  where family_id=fam order by started desc limit 24
 ) e;
 tags:=public.pet_roster(fam);
 select jsonb_agg(jsonb_build_object('needs',m.needs,'visits',m.visits,'reason',m.reason,
   'zone',m.zone,'memories',m.memories,'together',array(select coalesce((m.encounters->>tag)::int,0)
     from unnest(tags) tag)) order by slot) into minds
 from unnest(tags) with ordinality t(tag,slot) left join public.pet_lives m
 on m.pet=t.tag and m.family_id=fam;
 return jsonb_build_object('minds',minds,'now',floor(extract(epoch from clock_timestamp())*1000),'events',events,
   'layouts',(select jsonb_object_agg(zone,revision) from public.home_layouts where family_id=fam));
end $$;
revoke all on function public.home_tick(uuid),public.home_heartbeat(),public.shared_home(bigint,text,int,int,int) from public,anon,authenticated;
grant execute on function public.shared_home(bigint,text,int,int,int) to authenticated;


-- ═══════════════════════════════════════════════════════════════
-- 0064_pet_workshop.sql
-- ═══════════════════════════════════════════════════════════════

-- Четыре проекта по 64 единицы. В общий план попадают только суммарные числа.
create table if not exists public.pet_workshops(
 family_id uuid primary key references public.families on delete cascade,
 shifts int not null default 0,
 bonus int not null default 0,
 pending_ms bigint
);
create table if not exists public.pet_materials(
 assignment_id uuid primary key,
 family_id uuid not null references public.families on delete cascade
);
alter table public.pet_workshops enable row level security;
alter table public.pet_materials enable row level security;
revoke all on public.pet_workshops,public.pet_materials from public,anon,authenticated;

-- Материалы за первое одобрение. Возврат и повторная проверка не создают новую порцию.
create or replace function public.pet_material_award() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and old.status='approved' then return null; end if;
 if exists(select from public.pet_workshops where family_id=new.family_id and shifts+bonus>=256) then return null; end if;
 insert into public.pet_materials values(new.id,new.family_id) on conflict do nothing;
 if found then
   insert into public.pet_workshops(family_id,bonus) values(new.family_id,4)
   on conflict(family_id) do update set bonus=least(256-pet_workshops.shifts,pet_workshops.bonus+4);
 end if;
 return null;
end $$;
revoke all on function public.pet_material_award() from public,anon,authenticated;
drop trigger if exists pet_material_credit on public.assignments;
create trigger pet_material_credit after insert or update of status on public.assignments
 for each row when (new.status='approved') execute function public.pet_material_award();

-- До расчёта маршрутов выбираем место. После вставки учитываем только состоявшуюся смену.
create or replace function public.pet_workshop_event() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 w public.pet_workshops;
 local_time timestamp;
 total int;
 project int;
 scheduled boolean:=false;
begin
 if tg_when='BEFORE' then
   insert into public.pet_workshops(family_id) values(new.family_id) on conflict do nothing;
   select * into w from public.pet_workshops where family_id=new.family_id for update;
   total:=w.shifts+w.bonus;
   if total<256 and new.started%60000=0 then
     select to_timestamp(new.started/1000.0) at time zone timezone into local_time
     from public.families where id=new.family_id;
     if extract(hour from local_time) between 6 and 21 and extract(minute from local_time) in (0,30) then
       new.kind:='all'; new.action:=0; new.place:=13+(total/64)%2;
       new.plan:='{"shift":true}';
     end if;
   end if;
   return new;
 end if;
 scheduled:=coalesce((new.plan->>'shift')::boolean,false);
 update public.pet_workshops set
   shifts=least(256-bonus,shifts+case when new.started-pending_ms between 40000 and 150000 then 1 else 0 end),
   pending_ms=case when scheduled then new.started end
 where family_id=new.family_id returning * into w;
 total:=w.shifts+w.bonus;
 if total<256 and new.kind='all' and new.action=0 and new.place=13+(total/64)%2 then
   project:=total/64;
 end if;
 update public.home_events set plan=plan||jsonb_build_object('workshop',
   jsonb_build_object('shifts',w.shifts,'bonus',w.bonus,'working',project,'scheduled',scheduled))
 where family_id=new.family_id and started=new.started;
 return null;
end $$;
revoke all on function public.pet_workshop_event() from public,anon,authenticated;
drop trigger if exists workshop_route on public.home_events;
drop trigger if exists workshop_progress on public.home_events;
create trigger workshop_route before insert on public.home_events for each row execute function public.pet_workshop_event();
-- PostgreSQL запускает однотипные триггеры по имени, workshop_progress следует за pet_life_event.
create trigger workshop_progress after insert on public.home_events for each row execute function public.pet_workshop_event();


-- ═══════════════════════════════════════════════════════════════
-- 0065_living_land.sql
-- ═══════════════════════════════════════════════════════════════

-- Общие грядки, праздничный двор и очередь строек за беседкой.
create table if not exists public.family_land(
 family_id uuid primary key references public.families on delete cascade,
 revision integer not null default 0,
 plots jsonb not null default '[null,null,null]',
 festive_year int not null default 0,
 festive int not null default 0,
 completed int[] not null default '{}',
 project int,
 points int not null default 0,
 voting bigint,
 pending bigint
);
create table if not exists public.land_votes(
 family_id uuid references public.families on delete cascade,
 member_id uuid references public.members on delete cascade,
 choice int not null check(choice between 0 and 7),
 primary key(family_id,member_id)
);
alter table public.family_land enable row level security;
alter table public.land_votes enable row level security;
revoke all on public.family_land,public.land_votes from public,anon,authenticated;

-- Игровая погода на полчаса. Время года и часы определяет календарь семьи.
create or replace function public.land_sky(ms bigint,tz text) returns jsonb
language sql stable set search_path='' as $$
 with stamp as (select to_timestamp(ms/1000.0) at time zone tz as dt),
 periods as (select extract(month from dt)::int%12/3 season,extract(hour from dt)::int hr,
   floor(ms/1800000)::bigint slot,dt from stamp),
 sky as (select *,case when season=0 then array[1,2,2,4,0,3,5,0,2,1,4,0,3]
   else array[0,1,6,6,4,0,3,5,1,0,6,4,0] end cycle from periods)
 select jsonb_build_object('weather',cycle[1+(slot%13)::int],'previous',cycle[1+((slot+12)%13)::int],
   'season',season,'hour',hr,'minute',extract(minute from dt)::int,'year',extract(year from dt+interval '1 month')::int,
   'newyear',to_char(dt,'MMDDHH24')='010100','phase',(ms%1800000)/1800000.0)
 from sky
$$;
revoke all on function public.land_sky(bigint,text) from public,anon,authenticated;

-- Автоуход завершает три шага за полчаса. Ручной уход ускоряет созревание.
create or replace function public.plot_state(p jsonb,ms bigint) returns jsonb
language plpgsql immutable set search_path='' as $$
declare
 age bigint:=greatest(0,ms-(p->>'at')::bigint);
 manual int:=coalesce((p->>'care')::int,0);
 care int:=manual | case when age>=1800000 then 7 when age>=1200000 then 3 when age>=600000 then 1 else 0 end;
 span int:=3600000-600000*((manual&1)+((manual>>1)&1)+((manual>>2)&1));
begin
 if p->>'seed' is null then return 'null'::jsonb; end if;
 return p||jsonb_build_object('done',care,'stage',least(4,age*4/span),'seconds',greatest(0,(span-age+999)/1000));
end $$;
revoke all on function public.plot_state(jsonb,bigint) from public,anon,authenticated;

-- Даже без зрителей питомцы поливают, пропалывают и подкармливают по очереди.
create or replace function public.land_tick() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 f uuid:=new.family_id;
 s public.family_land;
 sky jsonb;
 hr int;
 mn int;
 weather int;
 cue text;
 dest int;
 active int;
 winner int;
begin
 if tg_when='AFTER' then
   if new.plan ? 'nature' then
     update public.home_events set plan=jsonb_set(plan||new.plan,'{workshop,working}','null')
       where family_id=f and started=new.started;
   end if;
   return null;
 end if;
 if new.started%60000<>0 then
   -- Короткая ручная перебивка отменяет начатую смену, как в мастерской.
   update public.family_land set pending=null where family_id=f and pending is not null and new.started-pending<40000;
   return new;
 end if;
 select public.land_sky(new.started,timezone) into sky from public.families where id=f;
 hr:=(sky->>'hour')::int; mn:=(sky->>'minute')::int; weather:=(sky->>'weather')::int;
 insert into public.family_land(family_id) values(f) on conflict do nothing;
 select * into s from public.family_land where family_id=f for update;
 if s.pending is not null then
   if new.started-s.pending between 40000 and 150000 then s.points:=s.points+1; end if;
   s.pending:=null;
   if s.points>=16 then
     s.completed:=array_append(s.completed,s.project); s.points:=0; s.project:=null;
   end if;
   update public.family_land set pending=null,completed=s.completed,project=s.project,points=s.points,revision=revision+1 where family_id=f;
 end if;
 if s.project is null and cardinality(s.completed)<8 and exists(
   select from public.pet_workshops where family_id=f and shifts+bonus>=256) then
   if s.voting is null then
     s.voting:=new.started;
     update public.family_land set voting=s.voting,revision=revision+1 where family_id=f;
   end if;
   select count(*) into active from public.members where family_id=f and deleted_at is null;
   if new.started-s.voting>=86400000 or active<=(select count(*) from public.land_votes v
       join public.members m on m.id=v.member_id and m.family_id=f and m.deleted_at is null where v.family_id=f) then
     select k into winner from generate_series(0,7) k where not k=any(s.completed)
       order by (select count(*) from public.land_votes v join public.members m on m.id=v.member_id
          where m.deleted_at is null and m.family_id=f and v.family_id=f and choice=k) desc,k limit 1;
     delete from public.land_votes where family_id=f;
     s.project:=winner;
     update public.family_land set project=winner,voting=null,revision=revision+1 where family_id=f;
   end if;
 end if;
 if mn in (0,30) and exists(select from public.pet_workshops where family_id=f and shifts+bonus<256) then return new; end if;
 if (sky->>'newyear')::boolean and mn<10 then
   cue:='salute';dest:=5;
 elsif hr between 6 and 21 then
   if mn in (15,45) and s.project is not null then
     cue:='park';dest:=13;
     update public.family_land set pending=new.started where family_id=f;
   elsif mn%10=5 and exists(select from jsonb_array_elements(s.plots) p where p->>'seed' is not null and
       (public.plot_state(p,new.started)->>'stage')::int<4) then cue:='tend';dest:=6;
   elsif mn%10=3 then
     cue:=case when hr>=19 then 'lights' when hr>=17 then 'hedgehog'
       when mn=3 then 'bird' when mn=13 then 'squirrel' else 'butterfly' end;
     dest:=case when cue in ('bird','squirrel') then 14 else 6 end;
   elsif mn%10=7 then
     cue:=case when weather=6 then (array['umbrella','shelter','splash'])[1+(mn/10)%3]
       when weather=2 then (array['snowman','shovel','fire'])[1+(mn/10)%3]
       when (sky->>'previous')::int=6 then 'splash'
       when weather=0 and (sky->>'season')::int=2 then case when mn<30 then 'sunbathe' else 'shade' end
       when weather in (3,5) then 'fire' else 'shade' end;
     dest:=case cue when 'fire' then 1 when 'shelter' then 13 when 'shade' then 6 else 5 end;
   end if;
 end if;
 if cue is not null then
   new.kind:='all';new.place:=dest;new.action:=0;
   new.plan:=jsonb_build_object('nature',cue,'site',s.project);
 end if;
 return new;
end $$;
revoke all on function public.land_tick() from public,anon,authenticated;
drop trigger if exists nature_route on public.home_events;
drop trigger if exists zz_land_scene on public.home_events;
create trigger nature_route before insert on public.home_events for each row execute function public.land_tick();
create trigger zz_land_scene after insert on public.home_events for each row execute function public.land_tick();

create or replace function public.living_land(p_action text default 'read',p_index int default 0,
 p_value int default 0,p_revision int default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 f uuid:=public.current_family_id();
 viewer uuid:=public.current_member_id();
 s public.family_land;
 tz text;
 sky jsonb;
 ms bigint;
 year_no int;
 p jsonb;
 bit_no int;
 cue text;
 dest int;
 last_event bigint;
 votes int[];
begin
 select a.timezone into tz from public.families a join public.members m on a.id=m.family_id
   where m.id=viewer and m.deleted_at is null and a.id=f;
 if tz is null then raise exception 'forbidden'; end if;
 if p_action is distinct from 'read' then
   perform pg_advisory_xact_lock(hashtextextended(f::text,62));
 end if;
 select * into s from public.family_land where family_id=f;
 if not found then
   insert into public.family_land(family_id) values(f) on conflict do nothing;
 end if;
 if p_action='read' then select * into s from public.family_land where family_id=f;
 else select * into s from public.family_land where family_id=f for update; end if;
 ms:=floor(extract(epoch from clock_timestamp())*1000);
 sky:=public.land_sky(ms,tz);
 year_no:=(sky->>'year')::int;
 if s.festive_year<>year_no then s.festive:=0; end if;
 if p_action is distinct from 'read' then
   if p_revision is distinct from s.revision then raise exception 'Участок уже изменился'; end if;
   if p_index is null or p_value is null then raise exception 'Неверные параметры'; end if;
   if p_action in ('plant','care','collect') and p_index between 0 and 2 then
     p:=public.plot_state(s.plots->p_index,ms);
     if p_action='plant' and p='null'::jsonb and p_value between 0 and 2 then
       p:=jsonb_build_object('seed',p_value,'at',ms,'care',0);
     elsif p_action='care' and p_value between 0 and 2 and (p->>'stage')::int<4 then
       bit_no:=1<<p_value;
       if ((p->>'done')::int&bit_no)<>0 then raise exception 'Уже сделано'; end if;
       p:=jsonb_set(s.plots->p_index,'{care}',to_jsonb((p->>'care')::int|bit_no));
     elsif p_action='collect' and (p->>'stage')::int=4 then
       insert into public.family_homes(family_id,harvest,revision) values(f,1,1)
       on conflict(family_id) do update set harvest=family_homes.harvest+1,revision=family_homes.revision+1;
       p:='null'::jsonb;
     else raise exception 'Проверь грядку'; end if;
     s.plots:=jsonb_set(s.plots,array[p_index::text],p);
   elsif p_action='vote' and s.voting is not null and p_index between 0 and 7 and not p_index=any(s.completed) then
     insert into public.land_votes values(f,viewer,p_index)
     on conflict(family_id,member_id) do update set choice=excluded.choice;
   elsif p_action='party' and p_index between 0 and 6 and p_index<=s.festive then
     cue:=(array['facade','tree','garland','table','gifts','toast','salute'])[p_index+1];
     dest:=case when p_index=3 then 2 else 5 end;
     s.festive:=greatest(s.festive,p_index+1);
   elsif p_action='watch' and p_index between 0 and 13 then
     cue:=(array['bird','butterfly','squirrel','hedgehog','lights','umbrella','shelter','fire','snowman','shovel','splash','sunbathe','shade','tend'])[p_index+1];
     dest:=(array[14,6,14,6,6,5,13,1,5,5,5,5,6,6])[p_index+1];
   else raise exception 'Недоступное действие'; end if;
   if cue is not null then
     select max(started) into last_event from public.home_events where family_id=f;
     if last_event%60000<>0 and ms-last_event<2000 then raise exception 'Подожди пару секунд'; end if;
     if ms%60000=0 then ms:=ms+1; end if;
     insert into public.home_events(family_id,started,place,origin,kind,lead_slot,action,plan)
       values(f,ms,dest,1,'all',0,0,jsonb_build_object('nature',cue));
   end if;
   update public.family_land set revision=revision+1,plots=s.plots,festive_year=year_no,festive=s.festive
     where family_id=f returning * into s;
 end if;
 select array(select (select count(*)::int from public.land_votes v join public.members m on m.id=v.member_id
   where v.family_id=f and m.family_id=f and m.deleted_at is null and v.choice=k) from generate_series(0,7) k) into votes;
 return jsonb_build_object('revision',s.revision,'sky',sky,'festive',s.festive,'year',year_no,
   'plots',(select jsonb_agg(public.plot_state(v,ms) order by n) from jsonb_array_elements(s.plots) with ordinality t(v,n)),
   'completed',s.completed,'project',s.project,'points',s.points,'votes',votes,
   'mine',(select choice from public.land_votes where family_id=f and member_id=viewer),
   'deadline',s.voting+86400000);
end $$;
revoke all on function public.living_land(text,int,int,int) from public,anon,authenticated;
grant execute on function public.living_land(text,int,int,int) to authenticated;
