// Проверка миграций на реальном Postgres (PGlite, WASM).
// Supabase-специфику подменяем минимальными заглушками: auth.users, auth.uid(), роли.
// Запуск: npm run test:sql  (по файлам) или npm run test:bundle (готовый apply_all.sql)
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const db = new PGlite()

/** true — проверяем ровно тот файл, который вставляют в Supabase SQL Editor. */
const USE_BUNDLE = process.argv.includes('--bundle') || process.env.FQ_TEST_BUNDLE === '1'

const FAMILY = '11111111-1111-1111-1111-111111111111'
const PAPA = '22222222-2222-2222-2222-222222222201'
const MAMA = '22222222-2222-2222-2222-222222222202'
const ALYOSHA = '22222222-2222-2222-2222-222222222203'
const PAPA_USER = 'aaaaaaaa-0000-0000-0000-000000000001'
const ALYOSHA_USER = 'aaaaaaaa-0000-0000-0000-000000000002'

let failed = 0
function check(name, ok, detail = '') {
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
}

async function one(sql, params = []) {
  const res = await db.query(sql, params)
  return res.rows[0]
}

async function apply(file) {
  const raw = readFileSync(join(root, 'supabase', 'migrations', file), 'utf8')
  const sql = raw.replace(/create extension if not exists pgcrypto;/gi, '-- pgcrypto: в Supabase есть')
  await db.exec(sql)
  console.log(`  · применён ${file}`)
}

/** PGlite не умеет расширения — вырезаем только их подключение. */
function stripExtensions(sql) {
  return sql
    .replace(/create extension if not exists pgcrypto;/gi, '-- pgcrypto: в Supabase есть')
    .replace(/create extension if not exists pg_cron;/gi, '-- pg_cron: в Supabase включается отдельно')
}

async function applyAll() {
  if (!USE_BUNDLE) {
    await apply('0001_schema.sql')
    await apply('0002_rls.sql')
    await apply('0003_engine.sql')
    await apply('0005_seed.sql')
    await apply('0006_push.sql')
    await apply('0007_expedition_cancellations.sql')
    await apply('0008_expedition_review.sql')
    await apply('0009_expedition_rewards.sql')
    await apply('0010_period_economy.sql')
    await apply('0011_period_prizes.sql')
    await apply('0012_economy_help.sql')
    await apply('0013_personal_tasks.sql')
    await apply('0014_together_tasks.sql')
    await apply('0015_task_management.sql')
    await apply('0016_password_access.sql')
    await apply('0017_team_credit.sql')
    await apply('0018_levels_profiles.sql')
    await apply('0019_prize_gifts.sql')
    await apply('0020_personal_reminders.sql')
    await apply('0021_team_achievements.sql')
    await apply('0022_family_comparison_categories.sql')
    await apply('0023_priced_tasks_editing.sql')
    await apply('0024_recurring_task_rewards.sql')
    await apply('0025_family_push_delivery.sql')
    await apply('0026_family_action_notifications.sql')
    await apply('0027_push_sender_permissions.sql')
    await apply('0028_winter_camp.sql')
    await apply('0029_family_route_album.sql')
    await apply('0030_camp_quick_review.sql')
    await apply('0031_family_push_preferences.sql')
    await apply('0032_level_style.sql')
    await apply('0033_return_assignment.sql')
    await apply('0034_task_time_and_rewards.sql')
    await apply('0035_task_price_corrections.sql')
    await apply('0036_monthly_camp.sql')
    await apply('0037_legacy_task_price_corrections.sql')
    await apply('0038_camp_decor.sql')
    await apply('0039_monthly_camp_decor.sql')
    await apply('0040_family_adventure.sql')
    await apply('0041_family_board.sql')
    await apply('0042_family_goals.sql')
    await apply('0043_family_pulse.sql')
    await apply('0044_family_mail.sql')
    await apply('0045_home_focus.sql')
    await apply('0046_winter_adventure.sql')
    await apply('0047_winter_festival.sql')
    await apply('0048_winter_wish_author.sql')
    await apply('0049_fox_house.sql')
    await apply('0050_companions_holidays.sql')
    await apply('0051_wardrobe.sql')
    await apply('0052_living_room.sql')
    await apply('0053_pet_bonds.sql')
    await apply('0054_family_home.sql')
    await apply('0055_task_hub.sql')
    await apply('0056_family_life.sql')
    await apply('0057_family_days.sql')
    await apply('0058_village.sql')
    await apply('0059_family_media.sql')
    await apply('0060_offline.sql')
    await apply('0061_home_layout.sql')
    await apply('0062_shared_home.sql')
    await apply('0063_pet_lives.sql')
    await apply('0064_pet_workshop.sql')
    await apply('0065_living_land.sql')
    return
  }

  const raw = readFileSync(join(root, 'supabase', 'apply_all.sql'), 'utf8')
  await db.exec(stripExtensions(raw))
  console.log('  · применён supabase/apply_all.sql (тот же файл, что вставляется в Supabase)')

  // Живая база обычно получает файл повторно после каждой доработки.
  // Второй прогон ловит «cannot change return type of existing function»
  // и прочие нарушения идемпотентности.
  await db.exec(stripExtensions(raw))
  console.log('  · применён повторно — проверка идемпотентности пройдена')
}

try {
  console.log('Готовим окружение Supabase…')
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create role supabase_auth_admin;
    create schema if not exists auth;
    create table auth.users (
      id uuid primary key,
      email text,
      raw_user_meta_data jsonb default '{}'::jsonb,
      created_at timestamptz default now()
    );
    create or replace function auth.uid() returns uuid
      language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
  `)

  console.log('Применяем миграции…')
  await applyAll()
  // Старые сценарии проверяем до переключения, новые — ниже с отдельной датой.
  await db.query('update public.family_economy set starts_on = current_date + 14')
  await db.query("delete from public.assignments where economy_daily")
  await db.query(`update public.assignments set status = 'pending', decided_at = null
    where status = 'skipped' and assignee_id is null
      and template_id between '33333333-3333-3333-3333-333333333301'::uuid and '33333333-3333-3333-3333-333333333320'::uuid`)

  // ── схема и сид ──────────────────────────────────────────────────────────
  const tables = await one(
    `select count(*)::int as n from information_schema.tables where table_schema = 'public'`,
  )
  check('схема создана', tables.n >= 14, `${tables.n} таблиц`)

  const seed = await one(`
    select (select count(*) from public.members)::int as members,
           (select count(*) from public.task_templates)::int as templates,
           (select count(*) from public.levels)::int as levels,
           (select count(*) from public.rewards)::int as rewards,
           (select count(*) from public.achievements)::int as achievements
  `)
  check(
    'стартовые данные на месте',
    seed.members === 3 && seed.templates >= 20 && seed.levels === 25 && seed.rewards === 22 && seed.achievements === 7,
    `участников ${seed.members}, шаблонов ${seed.templates}, уровней ${seed.levels}, призов ${seed.rewards}`,
  )

  // ── регистрация по инвайту ───────────────────────────────────────────────
  const invite = await one(
    `select code from public.invites where member_id = $1 and used_at is null limit 1`,
    [PAPA],
  )
  check('есть приглашение для папы', Boolean(invite?.code), invite?.code ?? 'нет')

  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
    [PAPA_USER, 'papa@family.local', JSON.stringify({ invite: invite.code, login: 'papa' })],
  )
  const linked = await one(`select user_id, role, login from public.members where id = $1`, [PAPA])
  check('триггер привязал аккаунт к карточке', linked.user_id === PAPA_USER, `роль ${linked.role}`)
  check('приглашение помечено использованным', (await one(
    `select used_at from public.invites where code = $1`, [invite.code],
  )).used_at !== null)

  // дальше работаем «как папа»
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [PAPA_USER])

  const profile = await one(`select public.my_profile() as p`)
  check('my_profile возвращает профиль', profile.p?.display_name === 'Папа', `уровень: ${profile.p?.level?.name}`)

  // ── начисление за квест ─────────────────────────────────────────────────
  const quest = await one(
    `select public.create_oneoff_assignment('Тест-квест', $1, 25, 'кухня', now() + interval '2 hours', 'auto') as id`,
    [PAPA],
  )
  check('разовая задача создана', Boolean(quest.id))

  const done = await one(`select public.complete_assignment($1) as r`, [quest.id])
  check('квест закрыт с начислением', done.r.status === 'approved' && done.r.coins === 25, `+${done.r.coins} монет, +${done.r.xp} опыта`)

  const after = await one(`select coins, xp_total from public.members where id = $1`, [PAPA])
  check('баланс участника вырос', after.coins === 25 && after.xp_total === 25)

  const ledger = await one(`select count(*)::int as n, sum(coins)::int as coins from public.ledger`)
  check('журнал содержит одну запись', ledger.n === 1 && ledger.coins === 25)

  let rejectedDouble = false
  try {
    await db.query(`select public.complete_assignment($1)`, [quest.id])
  } catch {
    rejectedDouble = true
  }
  check('повторное закрытие запрещено', rejectedDouble)

  const streak = await one(`select current, last_day from public.streaks where member_id = $1`, [PAPA])
  check('серия началась', streak.current === 1)

  // ── задача «долг» и проверка родителем ──────────────────────────────────
  const duty = await one(
    `insert into public.assignments(family_id,assignee_id,title,kind,weight,source) values('11111111-1111-1111-1111-111111111111',$1,'Старое личное дело','duty',0,'manual') returning id`,
    [PAPA],
  )
  const dutyDone = await one(`select public.complete_assignment($1) as r`, [duty.id])
  check('долг закрывается без баллов', dutyDone.r.status === 'approved' && dutyDone.r.coins === 0)

  // приглашаем Алёшу (ребёнок) — на нём проверим одобрение родителем
  const alyoshaInvite = await one(`select public.create_invite($1) as code`, [ALYOSHA])
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
    [ALYOSHA_USER, 'alyosha@family.local', JSON.stringify({ invite: alyoshaInvite.code })],
  )
  const alyoshaLinked = await one(`select user_id from public.members where id = $1`, [ALYOSHA])
  check('второй аккаунт привязан', alyoshaLinked.user_id === ALYOSHA_USER)

  const review = await one(
    `select public.create_oneoff_assignment('Проверяемая', $1, 30, 'уборка', now() + interval '1 hour', 'review') as id`,
    [ALYOSHA],
  )
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ALYOSHA_USER])
  const submitted = await one(`select public.complete_assignment($1) as r`, [review.id])
  check('задача на проверке не начисляет', submitted.r.status === 'submitted' && submitted.r.coins === 0)

  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [PAPA_USER])
  await db.query('select public.reject_assignment($1, $2)', [review.id, 'Убери молоко в холодильник'])
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ALYOSHA_USER])
  const returnedTasks = await one(
    'select public.my_today((select due_date from public.assignments where id = $1)) as tasks',
    [review.id],
  )
  check('участник видит комментарий к возвращённому делу', returnedTasks.tasks.some(
    (t) => t.id === review.id && t.status === 'rejected' && t.review_reason === 'Убери молоко в холодильник',
  ))
  const resubmitted = await one('select public.complete_assignment($1) as r', [review.id])
  check('после доработки дело снова на проверке без начисления',
    resubmitted.r.status === 'submitted' && resubmitted.r.coins === 0)
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [PAPA_USER])
  const approved = await one(`select public.approve_assignment($1) as r`, [review.id])
  check('одобрение начисляет баллы', approved.r.status === 'approved' && approved.r.coins === 30)

  const ids = await one(`select public.my_today() as t`)
  check('my_today отдаёт список', Array.isArray(ids.t), `${ids.t.length} задач`)

  const queue = await one(`select public.admin_queue() as q`)
  check('admin_queue работает', Array.isArray(queue.q?.members) && queue.q.members.length === 3)

  // ── просрочка и cron-функции ────────────────────────────────────────────
  const overdue = await one(
    `select public.create_oneoff_assignment('Просроченная', $1, 10, 'дом', now() - interval '2 hours', 'auto') as id`,
    [PAPA],
  )
  const closed = await one(`select public.close_overdue() as n`)
  const overdueStatus = await one(`select status from public.assignments where id = $1`, [overdue.id])
  check('просрочка закрывается', closed.n >= 1 && overdueStatus.status === 'missed', `закрыто: ${closed.n}`)

  const tomorrow = await one(`select public.materialize_daily(null, current_date + 3) as n`)
  check('материализация на завтра', tomorrow.n > 0, `создано ${tomorrow.n}`)

  const repeat = await one(`select public.materialize_daily(null, current_date + 3) as n`)
  check('повторная материализация не дублирует', repeat.n === 0)

  // ── общая очередь: кто первый взял ──────────────────────────────────────
  const poolTask = await one(
    `select id from public.assignments where assignee_id is null and status = 'pending' limit 1`,
  )
  check('в общей очереди есть свободные задачи', Boolean(poolTask?.id))

  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [PAPA_USER])
  const claimed = await one(`select public.claim_assignment($1) as r`, [poolTask.id])
  check('задачу можно взять из очереди', claimed.r?.mine === true)

  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ALYOSHA_USER])
  let takenErr = false
  try {
    await db.query(`select public.claim_assignment($1)`, [poolTask.id])
  } catch (e) {
    takenErr = String(e.message).includes('already_taken')
  }
  check('второй человек взять не может', takenErr)

  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [PAPA_USER])
  await db.query(`select public.release_assignment($1)`, [poolTask.id])
  const released = await one(`select assignee_id from public.assignments where id = $1`, [poolTask.id])
  check('отказ возвращает задачу в очередь', released.assignee_id === null)

  const autoTask = await one(
    `select id from public.assignments
      where assignee_id is null and status = 'pending' and approval = 'auto' and kind = 'quest'
      limit 1`,
  )
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ALYOSHA_USER])
  const autoDone = await one(`select public.complete_assignment($1) as r`, [autoTask.id])
  const autoOwner = await one(`select assignee_id from public.assignments where id = $1`, [autoTask.id])
  check(
    'выполнение свободной задачи закрепляет её за выполнившим',
    autoOwner.assignee_id === ALYOSHA && autoDone.r.status === 'approved',
  )

  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [PAPA_USER])

  // ── призы ───────────────────────────────────────────────────────────────
  const reward = await one(`select id, price_coins from public.rewards where period_type is null order by price_coins limit 1`)
  let notEnough = false
  try {
    const balance = await one(`select coins from public.members where id = $1`, [PAPA])
    if (balance.coins < reward.price_coins) {
      await db.query(`select public.redeem_reward($1)`, [reward.id])
    } else {
      throw new Error('хватает монет')
    }
  } catch (e) {
    notEnough = String(e.message).includes('not_enough_coins')
  }
  check('нельзя купить приз без монет', notEnough)

  await db.query(`update public.members set coins = 500 where id = $1`, [PAPA])
  const redeemed = await one(`select public.redeem_reward($1) as r`, [reward.id])
  const balanceAfter = await one(`select coins from public.members where id = $1`, [PAPA])
  check('обмен списывает монеты', redeemed.r.coins_spent === reward.price_coins && balanceAfter.coins === 500 - reward.price_coins)

  // ── право владельца и обратная операция ─────────────────────────────────
  const fullCancel = await one('select public.cancel_assignment($1, $2) as r', [quest.id, 'Дело больше не нужно'])
  check('Папа отменяет выполненную задачу с полным списанием',
    fullCancel.r.coins_awarded === 25 && fullCancel.r.coins_reversed === 25
      && fullCancel.r.balance_after === balanceAfter.coins - 25)

  const reviewXp = (await one('select xp_total from public.members where id = $1', [ALYOSHA])).xp_total
  await db.query('update public.members set coins = 5 where id = $1', [ALYOSHA])
  const partialCancel = await one('select public.cancel_assignment($1, $2) as r', [review.id, 'Частичная компенсация'])
  const repeatCancel = await one('select public.cancel_assignment($1, $2) as r', [review.id, 'Повтор'])
  const adjustment = await one(
    "select count(*)::int as n, sum(coins)::int as coins from public.ledger where ref_id = $1 and kind = 'adjust'",
    [review.id],
  )
  check('частичное списание доводит баланс до нуля и сохраняет опыт',
    partialCancel.r.coins_awarded === 30 && partialCancel.r.coins_reversed === 5
      && partialCancel.r.balance_after === 0 && partialCancel.r.award_entry_id !== null
      && (await one('select xp_total from public.members where id = $1', [ALYOSHA])).xp_total === reviewXp)
  check('повтор отмены сохраняет причину и единственную проводку',
    repeatCancel.r.reason === 'Частичная компенсация' && adjustment.n === 1 && adjustment.coins === -5)
  const zeroCancel = await one('select public.cancel_assignment($1, $2) as r', [autoTask.id, 'Баланс ноль'])
  check('отмена при нулевом балансе остаётся в истории',
    zeroCancel.r.coins_awarded > 0 && zeroCancel.r.balance_after === 0 && zeroCancel.r.coins_reversed === 0)
  const unearned = await one('select public.cancel_assignment($1, $2) as r', [poolTask.id, 'Свободная задача'])
  check('отмена свободной задачи не начисляет и не списывает монеты',
    unearned.r.member_id === null && unearned.r.coins_reversed === 0 && unearned.r.balance_after === null)

  const cancelledDay = await one('select due_date::text as day from public.assignments where id = $1', [review.id])
  const dated = await one('select public.admin_tasks_on($1) as tasks', [cancelledDay.day])
  check('админ находит отменённую задачу по дате', dated.tasks.some((t) => t.id === review.id && t.status === 'cancelled'))
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ALYOSHA_USER])
  const myCancelled = await one('select public.my_today($1) as tasks', [cancelledDay.day])
  check('участник видит причину собственной отмены', myCancelled.tasks.some(
    (t) => t.id === review.id && t.status === 'cancelled' && t.cancellation_reason === 'Частичная компенсация',
  ))
  await db.query("update public.members set role = 'admin' where id = $1", [ALYOSHA])
  await db.query('set role authenticated')
  let nonOwnerDenied = 0
  for (const statement of [
    "select public.cancel_assignment($1, 'Проверка прав')",
    'select public.waive_assignment($1)',
  ]) {
    try {
      await db.query(statement, [duty.id])
    } catch (e) {
      if (String(e.message).includes('forbidden')) nonOwnerDenied++
    }
  }
  check('другой администратор не может отменить задачу ни одним RPC', nonOwnerDenied === 2)
  await db.query('reset role')
  await db.query("update public.members set role = 'child' where id = $1", [ALYOSHA])
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [PAPA_USER])

  // ── новый участник ──────────────────────────────────────────────────────
  const created = await one(`select public.create_member('Тестовый', 'child', 'testik', '2018-01-01') as r`)
  check('участник создан с кодом', Boolean(created.r?.code) && created.r.login === 'testik')

  // ── push-подписки ───────────────────────────────────────────────────────
  const subscribed = await one(
    `select public.push_subscribe($1, $2, $3, $4) as r`,
    ['https://push.example/abc', 'p256dh-key', 'auth-secret', 'test-agent'],
  )
  check('подписка на уведомления сохраняется', subscribed.r?.ok === true)

  const pushState = await one(`select public.my_push_state() as s`)
  check('my_push_state видит одну подписку', pushState.s?.count === 1)

  const unsubscribed = await one(`select public.push_unsubscribe($1) as r`, [
    'https://push.example/abc',
  ])
  const pushStateAfter = await one(`select public.my_push_state() as s`)
  check(
    'отписка удаляет подписку',
    unsubscribed.r?.ok === true && pushStateAfter.s?.count === 0,
  )

  const tickSkip = await one(`select public.push_tick() as r`)
  check(
    'push_tick без настроенного адреса функций ничего не ломает',
    tickSkip.r?.skipped === true,
  )

  // ── RLS: ребёнок не видит чужое и не правит баллы ───────────────────────
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ALYOSHA_USER])

  const allAssignments = await one(`select count(*)::int as n from public.assignments`)
  const alyoshaTotal = await one(
    `select count(*)::int as n from public.assignments where assignee_id = $1`,
    [ALYOSHA],
  )
  const poolTotal = await one(
    `select count(*)::int as n from public.assignments where assignee_id is null`,
  )
  check(
    'проверка RLS осмысленна (есть чужие задачи)',
    allAssignments.n > alyoshaTotal.n + poolTotal.n,
    `всего ${allAssignments.n}, у Алёши ${alyoshaTotal.n}, в очереди ${poolTotal.n}`,
  )

  await db.query(`set role authenticated`)

  const visible = await one(`select count(*)::int as n from public.assignments`)
  check(
    'RLS: видны свои задачи и общая очередь',
    visible.n === alyoshaTotal.n + poolTotal.n,
    `${visible.n} из ${allAssignments.n}`,
  )

  let changeBalanceDenied = false
  try {
    await db.query('update public.members set coins = 9999 where id = $1', [ALYOSHA])
  } catch (e) {
    changeBalanceDenied = e.code === '42501'
  }
  check('RLS: нельзя поднять себе монеты', changeBalanceDenied)
  const myHistory = await one('select count(*)::int as n from public.assignment_cancellations')
  check('участнику доступен только собственный журнал отмен', myHistory.n === 2)

  const foreignLedger = await db.query(
    `select * from public.ledger where member_id = $1`,
    [PAPA],
  )
  check('RLS: чужой журнал не виден', foreignLedger.rows.length === 0)

  await db.query(`reset role`)

  // ── каталог и подарки за достижения ────────────────────────────────────
  async function asUser(id) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  }
  async function denied(sql, args, reason) {
    try {
      await db.query(sql, args)
      return false
    } catch (e) {
      return String(e.message).includes(reason)
    }
  }
  const saveSql = 'select public.save_reward($1, $2, null, $3, $4, $5, $6, $7, $8) as id'
  const bookArgs = [null, 'Книга в награду', 'micro', 3, 2, true, 'book', false]
  check('участник не меняет общий каталог', await denied(saveSql, bookArgs, 'forbidden'))
  await asUser(PAPA_USER)
  const newBook = await one(saveSql, bookArgs)
  const purchase = await one('select public.redeem_reward($1) as value', [newBook.id])
  await one(saveSql, [newBook.id, 'Новое название', 'micro', 3, 2, false, 'ticket', false])
  const adminCatalog = await one('select public.admin_rewards() as value')
  check('админ сохраняет иллюстрацию и скрывает приз, не возвращая истраченный остаток',
    adminCatalog.value.catalog.some((item) => item.id === newBook.id && !item.active && item.illustration === 'ticket' && item.stock === 1))
  check('обмен сохраняет исходное название и картинку', (await one('select public.my_rewards() as value'))
    .value.redemptions.some((item) => item.id === purchase.value.redemption_id && item.title === 'Книга в награду' && item.illustration === 'book'))
  await one('select public.deliver_redemption($1)', [purchase.value.redemption_id])
  check('администратор отмечает выдачу обмена', (await one('select public.my_rewards() as value'))
    .value.redemptions.some((item) => item.id === purchase.value.redemption_id && item.status === 'delivered'))

  const proposeSql = 'select public.propose_achievement_gift($1, $2, null, $3, $4, $5, $6) as id'
  const actionSql = 'select public.act_on_achievement_gift($1, $2) as status'
  const giftForLevel = await one('select idx from public.levels order by xp_threshold limit 1')
  await asUser(ALYOSHA_USER)
  const levelGift = await one(proposeSql, [PAPA, 'Подарок Папе', 'gamepad', 'level', giftForLevel.idx, null])
  check('участник предлагает подарок другому и выбирает иконку',
    (await one('select public.achievement_gift_board() as b')).b.gifts
      .some((item) => item.id === levelGift.id && item.illustration === 'gamepad' && item.status === 'pending'))
  check('нельзя предложить подарок себе', await denied(
    proposeSql, [ALYOSHA, 'Себе', 'chest', 'level', giftForLevel.idx, null], 'bad_gift_recipient',
  ))
  check('участник не может утвердить предложение', await denied(actionSql, [levelGift.id, 'approved'], 'forbidden'))
  await asUser(PAPA_USER)
  check('даже достигнутый уровень требует одобрения', await denied(actionSql, [levelGift.id, 'claim'], 'gift_not_ready'))
  await one(actionSql, [levelGift.id, 'approved'])
  const wallet = await one('select coins from public.members where id = $1', [PAPA])
  await one(actionSql, [levelGift.id, 'claim'])
  const secondClaim = await one(actionSql, [levelGift.id, 'claim'])
  check('приз за уровень получают один раз и без монет', secondClaim.status === 'claimed'
    && (await one('select coins from public.members where id = $1', [PAPA])).coins === wallet.coins)
  await one(actionSql, [levelGift.id, 'deliver'])
  check('выдача подарка фиксируется', (await one(actionSql, [levelGift.id, 'deliver'])).status === 'delivered')

  const monthGift = await one(proposeSql, [ALYOSHA, 'Идеальный январь', 'film', 'perfect_month', null, '2020-01-01'])
  const yearGift = await one(proposeSql, [ALYOSHA, 'Идеальный год', 'board', 'perfect_year', null, '2020-01-01'])
  const liveMonth = await one("select date_trunc('month', now() at time zone 'Europe/Moscow')::date::text as day")
  const ongoingGift = await one(proposeSql, [ALYOSHA, 'Текущий месяц', 'chest', 'perfect_month', null, liveMonth.day])
  for (const gift of [monthGift, yearGift, ongoingGift]) await one(actionSql, [gift.id, 'approved'])
  await asUser(ALYOSHA_USER)
  check('пустой месяц не считается идеальным', await denied(actionSql, [monthGift.id, 'claim'], 'gift_not_ready'))
  const template = await one('select id from public.task_templates order by id limit 1')
  await db.query(
    `insert into public.assignments (family_id, template_id, assignee_id, title, kind, weight, status, due_date, due_at, decided_at)
       select $1, $2, $3, 'Обязательное дело', 'duty', 0, 'approved', d::date, d + interval '12 hours', d + interval '1 hour'
       from generate_series(date '2020-01-02', date '2020-11-02', interval '1 month') as d`,
    [FAMILY, template.id, ALYOSHA],
  )
  check('незавершённый или неполный год не даёт приз', await denied(actionSql, [yearGift.id, 'claim'], 'gift_not_ready'))
  await db.query(
    `insert into public.assignments (family_id, template_id, assignee_id, title, kind, weight, status, due_date, due_at, decided_at)
       values ($1, $2, $3, 'Декабрьское дело', 'duty', 0, 'approved', '2020-12-02', '2020-12-02 12:00+00', '2020-12-02 01:00+00'),
              ($1, $2, $3, 'Отменённое дело', 'duty', 0, 'cancelled', '2020-01-03', '2020-01-03 12:00+00', null),
              ($1, null, $3, 'Дело текущего месяца', 'duty', 0, 'approved', $4::date, now() + interval '1 hour', now())`,
    [FAMILY, template.id, ALYOSHA, liveMonth.day],
  )
  const lateDuty = await one(
    `insert into public.assignments (family_id, assignee_id, title, kind, weight, status, due_date, decided_at)
       values ($1, $2, 'Опоздание без указанного часа', 'duty', 0, 'approved', '2020-01-04', '2020-01-05 02:00+00')
       returning id`, [FAMILY, ALYOSHA],
  )
  check('выполнение после окончания дня лишает месяца идеала',
    await denied(actionSql, [monthGift.id, 'claim'], 'gift_not_ready'))
  await asUser(PAPA_USER)
  await one('select public.cancel_assignment($1, $2)', [lateDuty.id, 'Проверка отмены'])
  await asUser(ALYOSHA_USER)
  check('отменённое дело не портит идеальный месяц', (await one(actionSql, [monthGift.id, 'claim'])).status === 'claimed')
  check('12 идеальных месяцев дают приз за год', (await one(actionSql, [yearGift.id, 'claim'])).status === 'claimed')
  check('приз за месяц доступен только после его окончания', await denied(actionSql, [ongoingGift.id, 'claim'], 'gift_not_ready'))

  // ── новая экономика: расписание, порог недели и Красная кнопка ───────────
  await asUser(PAPA_USER)
  const week = await one(`select
    (date_trunc('week', now() at time zone 'Europe/Moscow')::date - 7)::text as first,
    (now() at time zone 'Europe/Moscow')::date::text as today`)
  await db.query('update public.family_economy set starts_on = $1 where family_id = $2', [week.first, FAMILY])
  const plan = await one('select public.admin_daily_economy() as p')
  const sharedDaily = plan.p.rules.filter(rule => rule.economy_daily)
  check('исходные цены ежедневных дел ждут оценки длительности', sharedDaily.length === 10
    && sharedDaily.reduce((sum,rule) => sum + rule.base_weight,0) === 62
    && sharedDaily.every(rule => rule.duration_minutes === null))
  await db.exec('begin')
  const timedRule = sharedDaily.find(rule => rule.title === 'Вынести мусор')
  await one('select public.save_timed_daily_rule($1,$2,$3,30,$4,$5,true)',
    [timedRule.id,timedRule.title,timedRule.due_time,timedRule.approval,timedRule.assignee_id])
  const timedDay = await one('select ($1::date + 41)::text as day', [week.today])
  await one('select public.materialize_daily($1,$2) as n', [FAMILY,timedDay.day])
  const timedDailyTask = await one('select duration_minutes,weight from public.assignments where template_id=$1 and due_date=$2',
    [timedRule.id,timedDay.day])
  check('ежедневный шаблон переносит в задачу 30 минут и 4 монеты',
    timedDailyTask.duration_minutes === 30 && timedDailyTask.weight === 4)
  await db.exec('rollback')
  const retail = (await one('select public.my_rewards() as b')).b.rewards
  check('обычные призы доступны за монеты, изменена цена только аквапарка',
    retail.some(r => r.title === 'Выбор фильма на вечер' && r.period_type === null && r.price_coins === 40)
    && retail.some(r => r.illustration === 'kazan' && r.period_type === null && r.price_coins === 430)
    && retail.some(r => r.illustration === 'water_park' && r.period_type === null && r.price_coins === 500))
  await db.query("insert into public.rewards(family_id,title,tier,price_coins,period_type) values "
    + "($1,'Недельный тестовый приз 1','micro',65,'week'),($1,'Недельный тестовый приз 2','micro',65,'week'),"
    + "($1,'Месячный тестовый приз','medium',180,'month'),($1,'Квартальный тестовый приз','global',430,'quarter'),"
    + "($1,'Годовой тестовый приз','global',950,'year')",[FAMILY])
  const verificationDay = await one('select ($1::date + 40)::text as day', [week.today])
  const generated = await one('select public.materialize_daily($1,$2) as n', [FAMILY, verificationDay.day])
  const again = await one('select public.materialize_daily($1,$2) as n', [FAMILY, verificationDay.day])
  const dailySlots = await one('select count(*)::int as n from public.assignments where family_id=$1 and due_date=$2 and economy_daily',
    [FAMILY, verificationDay.day])
  check('новый день создаётся без дублей', generated.n >= 10 && again.n === 0 && dailySlots.n === 10,
    `создано ${generated.n}, повтор ${again.n}, ежедневных окон ${dailySlots.n}`)
  for (let offset = 0; offset < 7; offset++) {
    await one('select public.materialize_daily($1,$2::date + $3::integer)', [FAMILY, week.first, offset])
  }
  await db.query(`with rows as (
      select a.id, row_number() over (partition by due_date order by id) as slot
      from public.assignments a where family_id = $1 and economy_daily
      and due_date >= $2::date and due_date < $2::date+7
    )
    update public.assignments a set status = 'approved', assignee_id = $3, decided_at = a.due_at - interval '1 minute'
    from rows where rows.id = a.id and rows.slot <= case when a.due_date = $2::date then 7 else 8 end`,
    [FAMILY, week.first, PAPA])
  const beforeWeek = await one("select public.reward_period_progress($1,'week') as p", [PAPA])
  const lastPostcard = async () => (await one('select public.my_route_album() as album')).album
    .find(card => card.week_start === week.first)
  check('при результате ниже 80% открытка не появляется', !(await lastPostcard()))
  const prizes = await db.query("select id from public.rewards where period_type='week' order by id")
  check('55 из 70 дел дают монеты, но не недельный выбор', beforeWeek.p.done === 55 && beforeWeek.p.planned === 70
    && !beforeWeek.p.eligible && await denied('select public.redeem_reward($1)', [prizes.rows[0].id], 'reward_period_locked'))
  const required = await one("select id from public.assignments where economy_daily and due_date = $1 and status='pending' order by id limit 1", [week.first])
  await db.query("update public.assignments set status='approved', assignee_id=$2, decided_at=due_at-interval '1 minute' where id=$1", [required.id,PAPA])
  const afterWeek = await one("select public.reward_period_progress($1,'week') as p", [PAPA])
  check('56 из 70 дел и личный вклад открывают недельный приз', afterWeek.p.done === 56 && afterWeek.p.eligible)
  const postcard = await lastPostcard()
  check('завершённый недельный маршрут даёт одну открытку с делами и днями участника',
    postcard?.done === 56 && postcard.planned === 70
    && postcard.members.some(member => member.tasks === 56 && member.days === 7))
  await db.exec('begin')
  const teamNames = await one('select a.display_name as finisher, p.display_name as pending from public.members a, public.members p where a.id=$1 and p.id=$2', [ALYOSHA,PAPA])
  await db.query("update public.assignments set personal_work_mode='together' where id=$1", [required.id])
  await db.query(
    'insert into public.task_participants(assignment_id,member_id,finished_at) values ($1,$2,now()), ($1,$3,null) on conflict (assignment_id,member_id) do update set finished_at=excluded.finished_at',
    [required.id,ALYOSHA,PAPA],
  )
  const teamPostcard = await lastPostcard()
  await db.exec('rollback')
  check('совместное дело считается один раз и идёт только в зачёт завершившему участнику',
    teamPostcard?.done === postcard?.done
    && teamPostcard?.members.some(member => member.name === teamNames.finisher && member.tasks === 1 && member.days === 1)
    && teamPostcard?.members.some(member => member.name === teamNames.pending && member.tasks === 55 && member.days === 7))
  const waiting = await one("select id from public.assignments where economy_daily and due_date = $1 and status='pending' limit 1", [week.first])
  await db.query("update public.assignments set status='submitted', submitted_at=due_at-interval '1 minute' where id=$1", [waiting.id])
  const withReview = await one("select public.reward_period_progress($1,'week') as p", [PAPA])
  check('недельный приз ждёт своевременную проверку', withReview.p.done === 56 && withReview.p.waiting === 1 && !withReview.p.eligible)
  check('открытка ждёт своевременные дела на проверке', !(await lastPostcard()))
  await db.query("update public.assignments set status='pending', submitted_at=null where id=$1", [waiting.id])
  const bonus = await one('select public.settle_my_economy_bonus() as n')
  const duplicateBonus = await one('select public.settle_my_economy_bonus() as n')
  check('дневной бонус +4 начисляется за каждый подходящий день один раз', bonus.n === 28 && duplicateBonus.n === 0)
  const buyWeek = await one('select public.redeem_reward($1) as result', [prizes.rows[0].id])
  const savedWeek = await one('select period_type, period_start::text as start from public.redemptions where id=$1', [buyWeek.result.redemption_id])
  check('один выбор за неделю в одном кошельке', buyWeek.result.coins_spent === 65 && savedWeek.period_type === 'week'
    && savedWeek.start === week.first && await denied('select public.redeem_reward($1)', [prizes.rows[1].id], 'reward_period_used'))
  check('школьный приз предназначен только Лёше',
    await denied('select public.redeem_reward($1)', ['92000000-0000-4000-8000-000000000009'], 'forbidden'))
  await asUser(ALYOSHA_USER)
  check('взрослый приз скрыт и защищён на сервере',
    !(await one('select public.my_rewards() as b')).b.rewards.some((r) => r.illustration === 'adult_drink')
    && await denied('select public.redeem_reward($1)', ['92000000-0000-4000-8000-000000000014'], 'forbidden'))
  check('участник не получает недельный приз без личного вклада',
    !(await one("select public.reward_period_progress($1,'week') as p", [ALYOSHA])).p.eligible)
  const idea = await one("select public.propose_period_reward('Пикник',null,'week','meal') as id")
  check('участник предлагает приз, но не публикует', await denied('select public.decide_period_reward($1,true)', [idea.id], 'forbidden'))
  await asUser(PAPA_USER)
  const ideaReward = await one('select public.decide_period_reward($1,true) as id', [idea.id])
  check('Папа публикует предложенный приз один раз',
    (await one('select public.decide_period_reward($1,true) as id', [idea.id])).id === ideaReward.id)

  const redTask = await one(`insert into public.assignments
    (family_id,assignee_id,title,category,kind,weight,approval,due_date,due_at,economy_daily)
    values ($1,$2,'Приготовить еду вместе','кухня','quest',8,'auto',$3,now()+interval '1 hour',true)
    returning id`, [FAMILY, ALYOSHA, week.today])
  await db.query('update public.members set coins=53 where id=$1', [ALYOSHA])
  await asUser(ALYOSHA_USER)
  await one("select public.request_economy_help($1,'Нужна помощь с готовкой',false)", [redTask.id])
  check('запрос сам по себе ничего не списывает',
    (await one('select coins from public.members where id=$1',[ALYOSHA])).coins === 53)
  check('нельзя подтвердить собственную помощь',
    await denied('select public.accept_economy_help($1)',[redTask.id],'forbidden'))
  await asUser(PAPA_USER)
  await db.query('update public.members set coins=51 where id=$1', [ALYOSHA])
  const charge = await one('select public.accept_economy_help($1) as n', [redTask.id])
  const repeatedCharge = await one('select public.accept_economy_help($1) as n', [redTask.id])
  const helperWallet = await one('select coins from public.members where id=$1',[PAPA])
  const helpBalance = await one('select coins from public.members where id=$1',[ALYOSHA])
  check('подтверждение берёт текущий баланс 51 → 25, повтор не списывает снова',
    charge.n === 26 && repeatedCharge.n === 26 && helpBalance.coins === 25)
  await asUser(ALYOSHA_USER)
  const helped = await one('select public.complete_assignment($1) as r', [redTask.id])
  check('за дело на 8 монет автор получает 5, помощник 3',
    helped.r.coins === 5 && (await one('select coins from public.members where id=$1',[PAPA])).coins === helperWallet.coins + 3)
  await asUser(PAPA_USER)
  await one("select public.cancel_assignment($1,'Отмена дела с помощью')", [redTask.id])
  check('при отмене дела компенсация учитывает и долю помощника',
    (await one("select coins from public.ledger where idempotency_key='cancel-help-award:' || $1::text",[redTask.id])).coins === -3)

  const refundTask = await one(`insert into public.assignments (family_id,assignee_id,title,weight)
    values ($1,$2,'Второй запрос',8) returning id`, [FAMILY,ALYOSHA])
  await db.query('update public.members set coins=10 where id=$1',[ALYOSHA])
  await asUser(ALYOSHA_USER)
  await one("select public.request_economy_help($1,'Помоги',false)", [refundTask.id])
  await asUser(PAPA_USER)
  await one('select public.accept_economy_help($1)',[refundTask.id])
  await one('select public.close_economy_help($1,true)',[refundTask.id])
  await one('select public.close_economy_help($1,true)',[refundTask.id])
  check('возврат платы заносится в журнал один раз', (await one('select coins from public.members where id=$1',[ALYOSHA])).coins === 10)

  const waiverTask = await one(`insert into public.assignments (family_id,assignee_id,title,weight)
    values ($1,$2,'Освобождение',8) returning id`, [FAMILY,ALYOSHA])
  await one(`insert into public.redemptions (member_id,reward_id,coins_spent,reward_special)
    values ($1,'92000000-0000-4000-8000-000000000005',0,'waiver') returning id`, [ALYOSHA])
  await one('select public.apply_economy_waiver($1)',[waiverTask.id])
  await one('select public.apply_economy_waiver($1)',[waiverTask.id])
  check('месячное освобождение расходует право, а не баланс',
    (await one('select status from public.assignments where id=$1',[waiverTask.id])).status === 'cancelled'
    && (await one('select coins from public.members where id=$1',[ALYOSHA])).coins === 10)

  const voucherTask = await one(`insert into public.assignments (family_id,assignee_id,title,weight)
    values ($1,$2,'Помощь за месячный приз',8) returning id`, [FAMILY,ALYOSHA])
  const helpVoucher = await one(`insert into public.redemptions (member_id,reward_id,coins_spent,reward_special)
    values ($1,'92000000-0000-4000-8000-000000000006',180,'help') returning id`, [ALYOSHA])
  await asUser(ALYOSHA_USER)
  await one("select public.request_economy_help($1,'Нужна помощь',true)",[voucherTask.id])
  await asUser(PAPA_USER)
  const voucherCharge = await one('select public.accept_economy_help($1) as coins',[voucherTask.id])
  check('месячная помощь расходует одно право и не списывает кошелёк', voucherCharge.coins === 0
    && (await one('select used_at from public.redemptions where id=$1',[helpVoucher.id])).used_at !== null
    && (await one('select coins from public.members where id=$1',[ALYOSHA])).coins === 10)
  await one('select public.close_economy_help($1,true)',[voucherTask.id])
  await one('select public.deliver_redemption($1)',[helpVoucher.id])
  check('после выполнения заказа то же право нельзя применить к помощи',
    (await one('select used_at from public.redemptions where id=$1',[helpVoucher.id])).used_at !== null)

  const zeroTask = await one(`insert into public.assignments (family_id,assignee_id,title,weight)
    values ($1,$2,'Помощь при нулевом балансе',8) returning id`, [FAMILY,ALYOSHA])
  await db.query('update public.members set coins=0 where id=$1',[ALYOSHA])
  await asUser(ALYOSHA_USER)
  await one("select public.request_economy_help($1,'Нужна помощь',false)",[zeroTask.id])
  await asUser(PAPA_USER)
  const zeroCharge = await one('select public.accept_economy_help($1) as coins',[zeroTask.id])
  check('помощь при нуле фиксирует нулевое списание', zeroCharge.coins === 0
    && (await one('select balance_after from public.economy_help where assignment_id=$1',[zeroTask.id])).balance_after === 0)

  const yearWindow = await one("select public.reward_period_progress($1,'year') as p",[PAPA])
  await db.query("update public.family_economy set starts_on=$1 where family_id=$2",[yearWindow.p.start,FAMILY])
  await db.query('update public.members set coins=4000 where id=$1',[PAPA])
  // Закрытая неделя из предыдущего сценария может пересекаться с прошлым месяцем.
  await db.query('update public.assignments set economy_daily=false where family_id=$1 and economy_daily',[FAMILY])
  for (const [period, price] of [['month',180],['quarter',430],['year',950]]) {
    const window = await one('select public.reward_period_progress($1,$2) as p',[PAPA,period])
    await db.query(`insert into public.assignments (family_id,assignee_id,title,kind,weight,status,due_date,decided_at,economy_daily)
      select $1,$2,'Ежедневное дело периода','quest',4,'approved',d::date,d + interval '10 hours',true
      from generate_series($3::date,$4::date,interval '1 day') d
      where not exists (select 1 from public.assignments a where a.family_id=$1 and a.economy_daily
        and a.assignee_id=$2 and a.due_date=d::date and a.status='approved')`, [FAMILY,PAPA,window.p.start,window.p.end])
    const available = await db.query("select id from public.rewards where period_type=$1 and special is null order by price_coins,id",[period])
    const picked = await one('select public.redeem_reward($1) as r',[available.rows[0].id])
    const saved = await one('select period_type, period_start::text as start from public.redemptions where id=$1',[picked.r.redemption_id])
    check(`выбор периода ${period} хранит отдельное право и цену`, picked.r.coins_spent === price
      && saved.start === window.p.start && saved.period_type === period
      && await denied('select public.redeem_reward($1)',[available.rows.at(-1).id],'reward_period_used'))
  }

  // ── личные дела ─────────────────────────────────────────────────────────
  const mamaUser = 'aaaaaaaa-0000-0000-0000-000000000003'
  const mamaInvite = await one('select public.create_invite($1) as code', [MAMA])
  await db.query('insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3)',
    [mamaUser, 'mama@family.local', JSON.stringify({ login: 'mama', invite: mamaInvite.code })])
  const planDate = await one('select ($1::date + 2)::text as upcoming, ($1::date - 1)::text as past', [week.today])
  const createPersonal = 'select public.create_personal_task($1,$2,$3,$4,$5,$6,$7,$8) as id'
  const personalToday = ['93000000-0000-4000-8000-000000000001', '  Полить цветы  ', '', 'дом', 'garden', 'self', week.today, null]
  const personalPlan = ['93000000-0000-4000-8000-000000000002', 'Разобрать книги', 'Нужна помощь с верхней полкой', 'развитие', 'book', 'help', planDate.upcoming, '18:30']

  await db.query('set role authenticated')
  await asUser(ALYOSHA_USER)
  const initialCoins = (await one('select public.my_profile() as profile')).profile.coins
  await db.query('reset role')
  await db.query('update public.family_economy set starts_on=$1::date+1 where family_id=$2',[week.today,FAMILY])
  await db.query('set role authenticated')
  const own = await one(createPersonal, personalToday)
  const future = await one(createPersonal, personalPlan)
  const personalList = (await one('select public.my_today(null) as items')).items
  const ownEntry = personalList.find((task) => task.id === own.id)
  check('Лёша сохраняет личное дело с иллюстрацией и оценкой 4',
    ownEntry?.title === 'Полить цветы' && ownEntry.task_image === 'garden' && ownEntry.personal_work_mode === 'self'
    && ownEntry.mine && !ownEntry.in_pool && ownEntry.weight === 4 && ownEntry.due_at === null)
  check('повтор отправки возвращает то же дело, подмена параметров отклоняется',
    (await one(createPersonal, personalToday)).id === own.id
    && await denied(createPersonal, [personalToday[0], 'Другое название', ...personalToday.slice(2)], 'personal_task_conflict'))
  const upcoming = (await one('select public.my_planned_tasks() as items')).items
  const upcomingEntry = upcoming.find((task) => task.id === future.id)
  check('будущее дело с помощью отображается в плане и попадает в выбранный день',
    !personalList.some((task) => task.id === future.id) && upcomingEntry?.due_date === planDate.upcoming
    && upcomingEntry.task_image === 'book' && upcomingEntry.personal_work_mode === 'help'
    && new Date(upcomingEntry.due_at).toISOString() === planDate.upcoming + 'T15:30:00.000Z'
    && (await one('select public.my_today($1) as items', [planDate.upcoming])).items.some((task) => task.id === future.id)
    && await denied('select public.complete_assignment($1)', [future.id], 'task_future'))
  check('запрещено планировать в прошлом и сохранять неизвестную картинку',
    await denied(createPersonal, ['93000000-0000-4000-8000-000000000003', ...personalToday.slice(1, 6), planDate.past, null], 'personal_task_past_date')
    && await denied(createPersonal, [...personalToday.slice(0, 4), 'unknown', ...personalToday.slice(5)], 'invalid_personal_task'))
  check('личное дело нельзя отменить самому или отправить в общую очередь',
    await denied("select public.cancel_assignment($1,'Проверка')", [own.id], 'forbidden')
    && await denied('select public.release_assignment($1)', [own.id], 'personal_task_private')
    && await denied('select public.admin_personal_help()', [], 'forbidden'))
  const completedPersonal = (await one('select public.complete_assignment($1) as done', [own.id])).done
  check('личное дело ждёт проверки без начисления монет',
    completedPersonal.status === 'submitted' && completedPersonal.coins === 0
    && (await one('select public.my_profile() as profile')).profile.coins === initialCoins)

  await asUser(mamaUser)
  const mamaTask = await one(createPersonal, ['93000000-0000-4000-8000-000000000004', ...personalToday.slice(1)])
  check('Мама может создавать свои дела, но не может отменять и не видит чужой план',
    (await one('select public.my_today(null) as items')).items.some((task) => task.id === mamaTask.id)
    && !(await one('select public.my_planned_tasks() as items')).items.some((task) => task.id === future.id)
    && await denied("select public.cancel_assignment($1,'Проверка')", [mamaTask.id], 'forbidden'))
  check('Мама не подтверждает личные дела и не видит их в очереди проверок',
    await denied('select public.approve_assignment($1)', [own.id], 'forbidden')
    && !(await one('select public.admin_queue() as q')).q.submitted.some((task) => task.id === own.id))
  await asUser(PAPA_USER)
  const approvedPersonal = (await one('select public.approve_assignment($1) as done', [own.id])).done
  check('Папа подтверждает личное дело с наградой', approvedPersonal.status === 'approved' && approvedPersonal.coins === 4)
  await db.query('reset role')
  await db.query('update public.family_economy set starts_on=$1 where family_id=$2',[week.first,FAMILY])
  await db.query('set role authenticated')
  const papaTask = await one(createPersonal, ['93000000-0000-4000-8000-000000000005', ...personalToday.slice(1)])
  const helpList = (await one('select public.admin_personal_help() as items')).items
  const request = helpList.find((task) => task.id === future.id)
  check('Папа может создавать свои дела и видит будущие просьбы с картинкой',
    (await one('select public.my_today(null) as items')).items.some((task) => task.id === papaTask.id)
    && request?.task_image === 'book' && request.description === personalPlan[2]
    && !helpList.some((task) => task.id === own.id))
  const personalCancellation = (await one("select public.cancel_assignment($1,'Перенесём на другую неделю') as result", [future.id])).result
  check('Папа отменяет запланированное дело, просьба исчезает из очереди помощи',
    personalCancellation.coins_reversed === 0
    && !(await one('select public.admin_personal_help() as items')).items.some((task) => task.id === future.id))
  await asUser(ALYOSHA_USER)
  const cancelledPlan = (await one('select public.my_planned_tasks() as items')).items.find((task) => task.id === future.id)
  check('автор видит причину отмены в своём плане',
    cancelledPlan?.status === 'cancelled' && cancelledPlan.cancellation_reason === 'Перенесём на другую неделю')
  await db.query('reset role')
  check('метка помощи не создаёт платный запрос Красной кнопки',
    (await one('select count(*)::int as n from public.economy_help where assignment_id=$1', [future.id])).n === 0)

  // ── совместные дела, передача автором и доступность до конца дня ──────────
  const createFamily = 'select public.create_family_task($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as id'
  const editFamily = 'select public.edit_family_task($1,$2,$3,$4,$5,null)'
  const teamInput = ['93000000-0000-4000-8000-000000000011', 'Совместное дело', null, 'дом', 'home', 'together', week.today, null, ALYOSHA, 7]
  await db.query('set role authenticated')
  await asUser(ALYOSHA_USER)
  check('участник не может назначить себе монеты', await denied(createFamily, teamInput, 'task_reward_owner_only'))
  const handoff = await one(createFamily, ['93000000-0000-4000-8000-000000000012', 'Передать задание', null, 'дом', 'home', 'self', week.today, null, PAPA, 4])
  await asUser(PAPA_USER)
  check('назначенное дело видно выбранному исполнителю',
    (await one('select public.my_today(null) as list')).list.some((task) =>
      task.id === handoff.id && task.mine && task.status === 'pending' && task.personal_work_mode === 'self'))
  await asUser(ALYOSHA_USER)
  await one(editFamily, [handoff.id, 'Обновлённое описание', planDate.upcoming, '18:15', null])
  check('автор видит своё перенесённое дело и отдаёт его в общий список',
    (await one('select public.my_planned_tasks() as list')).list.some((task) => task.id === handoff.id && task.assignee_id === null && task.description === 'Обновлённое описание'))
  await asUser(mamaUser)
  check('посторонний участник не меняет срок и исполнителя дела',
    await denied(editFamily, [handoff.id, '', week.today, null, MAMA], 'forbidden'))
  await asUser(PAPA_USER)
  const team = await one(createFamily, teamInput)
  check('приглашение не закрывает совместное дело для других',
    (await one('select public.my_together_tasks() as list')).list.find((t) => t.id === team.id).participants.length === 1)
  await one('select public.claim_assignment($1)', [team.id])
  await asUser(ALYOSHA_USER)
  await one('select public.claim_assignment($1)', [team.id])
  const childFinish = (await one('select public.complete_assignment($1) as r', [team.id])).r
  check('первая отметка сохраняет участие, дело остаётся открытым', childFinish.status === 'pending' && childFinish.coins === 0)
  await asUser(mamaUser)
  await one('select public.claim_assignment($1)', [team.id])
  await one("select public.change_team_participation($1,'leave')", [team.id])
  await asUser(PAPA_USER)
  check('стоимость нельзя менять после первой отметки', await denied('select public.set_together_reward($1,9)', [team.id], 'team_reward_locked'))
  const finalTeam = (await one('select public.complete_assignment($1) as r', [team.id])).r
  check('последняя отметка завершает дело и каждому выплачивается полная стоимость',
    finalTeam.status === 'approved' && finalTeam.coins === 7
    && (await one('select public.my_together_tasks() as list')).list.find((t) => t.id === team.id).participants.length === 2)
  await asUser(ALYOSHA_USER)
  check('повтор отметки возвращает прежний результат',
    (await one('select public.complete_assignment($1) as r', [team.id])).r.coins === 7)
  await asUser(mamaUser)
  check('завершённое дело закрыто для присоединения',
    await denied('select public.claim_assignment($1)', [team.id], 'not_pending'))
  await db.query('reset role')
  const teamCoins = (await db.query("select member_id, coins from public.ledger where ref_id=$1 and ref_type='team_task' and kind='award' order by member_id", [team.id])).rows
  check('две проводки за совместное дело, вышедшему награды нет',
    teamCoins.length === 2 && teamCoins[0].member_id === PAPA && teamCoins[0].coins === 7 && teamCoins[1].member_id === ALYOSHA && teamCoins[1].coins === 7)
  await asUser(PAPA_USER)
  const undoTeam = (await one("select public.cancel_assignment($1,'Исправление тестовой выдачи') as r", [team.id])).r
  check('отмена совместного дела отражает списание по каждому',
    undoTeam.coins_reversed === 14 && undoTeam.participant_adjustments.length === 2)
  const allDay = await one(`insert into public.assignments (family_id, assignee_id, title,kind,weight,approval,due_date,due_at,economy_daily)
    values($1,$2,'Дело на весь день','quest',4,'auto',$3,now()-interval '2 hours',true) returning id`, [FAMILY,PAPA,week.today])
  await one('select public.close_overdue()')
  check('ежедневное дело остаётся открытым после указанного часа',
    (await one('select status from public.assignments where id=$1',[allDay.id])).status === 'pending'
    && (await one('select public.complete_assignment($1) as r',[allDay.id])).r.coins === 4)

  const passwordTarget = 'select public.admin_password_target($1,$2) as uid'
  await db.query('set role authenticated')
  check('клиент не может вызвать серверный поиск учётной записи для сброса',
    await denied(passwordTarget, [PAPA_USER, ALYOSHA], 'permission denied'))
  await db.query('reset role')
  await db.query('set role service_role')
  check('сброс пароля разрешён только владельцу семьи и только для другого участника',
    (await one(passwordTarget, [PAPA_USER, ALYOSHA])).uid === ALYOSHA_USER
    && await denied(passwordTarget, [mamaUser, ALYOSHA], 'forbidden')
    && await denied(passwordTarget, [PAPA_USER, PAPA], 'forbidden'))
  await db.query('reset role')

  const missed = await one(`insert into public.assignments(family_id,assignee_id,title,kind,weight,approval,due_date,
    personal_work_mode,status,decided_at) values($1,$2,'Историческое совместное дело','quest',7,'auto',$3,'together','approved',now())
    returning id`, [FAMILY,ALYOSHA,week.today])
  await asUser(ALYOSHA_USER)
  check('завершённое участие записывает только Папа',
    await denied('select public.record_together_completion($1,$2)', [missed.id,ALYOSHA], 'forbidden'))
  await asUser(PAPA_USER)
  const correction = (await one('select public.record_together_completion($1,$2) as r',[missed.id,ALYOSHA])).r
  const repeated = (await one('select public.record_together_completion($1,$2) as r',[missed.id,ALYOSHA])).r
  check('поправка за совместное дело начисляет полную награду один раз',
    correction.coins === 7 && correction.xp > 0 && repeated.coins === 0 && repeated.xp === 0)
  const memberPage = (await one("select public.family_profile('alyosha') as r")).r
  check('профиль семьи показывает подтверждённое дело и опыт без баланса или почты',
    memberPage.history.some((item) => item.id === missed.id && item.coins === 7 && item.xp === correction.xp)
    && !('coins' in memberPage) && !('email' in memberPage))
  check('в каталоге 25 уровней и рамки пяти вех',
    (await one("select count(*)::int as n from public.levels where reward_label like '%рамка'")).n === 5)

  await one("select public.set_profile_like('alyosha',true)")
  await one("select public.set_profile_like('alyosha',true)")
  await one("select public.send_profile_wish('alyosha','Проверочное пожелание')")
  const socialPage = (await one("select public.family_profile('alyosha') as r")).r
  check('лайк одного человека учитывается один раз, пожелание видно в профиле',
    socialPage.liked && socialPage.likes === 1 && socialPage.wishes[0].message === 'Проверочное пожелание')
  await one("select public.set_profile_like('alyosha',false)")

  const giftRequest = 'aaaaaaaa-0000-4000-8000-000000000987'
  await one("select public.gift_profile_coins('alyosha',1,$1)",[giftRequest])
  await one("select public.gift_profile_coins('alyosha',1,$1)",[giftRequest])
  check('нельзя повторить перевод с изменённой суммой',
    await denied("select public.gift_profile_coins('alyosha',2,$1)",[giftRequest],'gift_request_conflict'))
  await db.query('reset role')
  const gifts = await one("select count(*)::int as n, sum(coins)::int as net, sum(xp)::int as xp from public.ledger where ref_type='profile_gift'")
  check('перевод проводит один дебет и один кредит без опыта',gifts.n === 2 && gifts.net === 0 && gifts.xp === 0)
  const parentPrize = await one(`insert into public.redemptions(member_id,reward_id,status,coins_spent)
    values($1,'92000000-0000-4000-8000-000000000001','approved',0) returning id`,[PAPA])
  await asUser(ALYOSHA_USER)
  check('участник не может передать чужой приз',
    await denied("select public.gift_profile_prize('mama',$1)",[parentPrize.id],'gift_prize_unavailable'))
  const reminder = await one("select public.add_personal_reminder('Закрыть окно',current_date+2,'18:00') as id")
  await asUser(PAPA_USER)
  check('даже Папе недоступно чужое личное напоминание',
    !(await one('select public.my_reminders() as r')).r.items.some((item) => item.id === reminder.id)
    && await denied('select public.update_personal_reminder($1,true)',[reminder.id],'reminder_not_found'))
  await one("select public.gift_profile_prize('alyosha',$1)",[parentPrize.id])
  check('после передачи приз остаётся в истории отправителя',
    (await one('select public.my_rewards() as r')).r.redemptions.some((item) => item.id === parentPrize.id && item.gift_direction === 'out' && !item.can_gift))
  await asUser(ALYOSHA_USER)
  check('получатель видит приз и не может передать его повторно',
    (await one('select public.my_rewards() as r')).r.redemptions.some((item) => item.id === parentPrize.id && item.gift_direction === 'in' && !item.can_gift)
    && await denied("select public.gift_profile_prize('mama',$1)",[parentPrize.id],'gift_prize_unavailable'))
  await one('select public.update_personal_reminder($1,false)',[reminder.id])
  check('личное напоминание можно отметить выполненным',
    (await one('select public.my_reminders() as r')).r.items.some((item) => item.id === reminder.id && item.done_at))
  await one('select public.update_personal_reminder($1,true)',[reminder.id])
  check('владелец может удалить напоминание',
    !(await one('select public.my_reminders() as r')).r.items.some((item) => item.id === reminder.id))
  await db.query('reset role')

  await db.exec(`
    create schema if not exists net;
    create table net.mock_delivery(body jsonb);
    create table net._http_response(id bigint,status_code integer,content text,timed_out boolean);
    create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer)
      returns bigint language plpgsql as $$ begin
        insert into net.mock_delivery values(body);
        return 1;
      end; $$;
    insert into public.app_settings(key,value)
    values('push_function','{"url":"https://example.test/push","jwt":"test","secret":"test"}') on conflict(key) do update set value=excluded.value;
  `)
  const dueReminder = await one("insert into public.personal_reminders(member_id,title,due_at) values($1,'Тест очереди',now()-interval '1 minute') returning id",[ALYOSHA])
  await one("insert into public.personal_reminders(member_id,title,due_at,done_at) values($1,'Выполнено',now()-interval '1 minute',now())",[ALYOSHA])
  await asUser(ALYOSHA_USER)
  await one("select public.push_subscribe('https://fcm.googleapis.com/fcm/send/mock','public','auth','test')")
  const device = (await one("select public.push_test_device('https://fcm.googleapis.com/fcm/send/mock') as r")).r
  check('проверка ставит в очередь ровно выбранное устройство', device.queued === true
    && (await one("select public.push_test_device('https://fcm.googleapis.com/fcm/send/mock') as r")).r.error)
  await asUser(PAPA_USER)
  check('проверка чужого устройства запрещена',
    await denied("select public.push_test_device('https://fcm.googleapis.com/fcm/send/mock')",[],'push_device_not_registered'))
  await db.query('reset role')
  await one('select public.push_tick()')
  await one('select public.push_tick()')
  const reminderQueue = await one(`select count(*)::int as n from net.mock_delivery d
    cross join lateral jsonb_array_elements(d.body->'items') i
    where i->>'url'='./#/reminders' and not(i ? 'endpoint') and i->>'member_id'=$1`,[ALYOSHA])
  check('due-напоминание отправляется только владельцу и только однажды',
    reminderQueue.n === 1 && (await one('select queued_at from public.personal_reminders where id=$1',[dueReminder.id])).queued_at)

  const badgeMember = await one("insert into public.members(family_id,login,display_name) values($1,'team_badge_test','Тест значка') returning id",[FAMILY])
  const badgeAssignee = await one("insert into public.members(family_id,login,display_name) values($1,'team_badge_assignee','Тест назначения') returning id",[FAMILY])
  const badgeTask = await one(`insert into public.assignments(family_id,assignee_id,title,kind,weight,approval,
    due_date,personal_work_mode,status) values($1,$2,'Дело для значка','quest',0,'auto',$3,'together','pending') returning id`,
    [FAMILY,badgeAssignee.id,week.today])
  await one('insert into public.task_participants(assignment_id,member_id,finished_at) values($1,$2,now())',[badgeTask.id,badgeMember.id])
  const achievement = "select unlocked_at,progress from public.member_achievements where member_id=$1 and code='first_task'"
  await one('select public.check_achievements($1)',[badgeMember.id])
  check('пока совместное дело открыто, значок за него остаётся закрыт',
    (await one(achievement,[badgeMember.id])).unlocked_at === null)
  await one("update public.assignments set status='approved',decided_at=now() where id=$1",[badgeTask.id])
  await one('select public.check_achievements($1)',[badgeAssignee.id])
  await apply('0021_team_achievements.sql')
  await apply('0021_team_achievements.sql')
  const unlocked = await one(achievement,[badgeMember.id])
  const badgeFeed = await one("select count(*)::int as n from public.feed where actor_id=$1 and kind='achievement' and payload->>'code'='first_task'",[badgeMember.id])
  check('Первый шаг восстанавливается завершившему свою часть один раз, без начисления монет',
    Boolean(unlocked.unlocked_at) && unlocked.progress === 1 && badgeFeed.n === 1
    && (await one('select coins from public.members where id=$1',[badgeMember.id])).coins === 0)
  check('назначение без завершения своей части не открывает значок',
    (await one(achievement,[badgeAssignee.id])).unlocked_at === null)

  await asUser(PAPA_USER)
  await db.query('set role authenticated')
  const comparison = (await one('select public.family_comparison() as r')).r
  const badgePerson = comparison.find((person) => person.id === badgeMember.id)
  const waitingPerson = comparison.find((person) => person.id === badgeAssignee.id)
  check('сравнение показывает завершённое участие и полученный значок',
    badgePerson.completed_tasks === 1 && badgePerson.badges.some((badge) => badge.code === 'first_task')
    && waitingPerson.completed_tasks === 0 && waitingPerson.badges.length === 0)
  check('сравнение содержит монеты, опыт и уровень каждого',
    comparison.every((person) => Number.isInteger(person.coins) && Number.isInteger(person.xp_total)
      && Number.isInteger(person.level) && Number.isInteger(person.completed_tasks)))
  await db.query('reset role')
  await one("insert into public.families(id,name) values('ffffffff-1111-4111-8111-111111111111','Чужая семья')")
  await one("insert into public.members(family_id,login,display_name) values('ffffffff-1111-4111-8111-111111111111','comparison_outsider','Чужой')")
  await one('update public.members set deleted_at=now() where id=$1',[badgeAssignee.id])
  await db.query('set role authenticated')
  check('сравнение скрывает чужую семью и удалённых участников',
    !(await one('select public.family_comparison() as r')).r.some((person) =>
      person.login === 'comparison_outsider' || person.id === badgeAssignee.id))
  const yard = await one(createFamily,['93000000-0000-4000-8000-000000000022','Дело на участке',null,'участок','yard','self',week.today,null,PAPA,4])
  const shop = await one(createFamily,['93000000-0000-4000-8000-000000000023','Дело в магазине',null,'магазин','shop','self',week.today,null,PAPA,4])
  const categoryTasks = (await one('select public.my_today(null) as r')).r
  check('Участок и Магазин сохраняются с новыми пиктограммами',
    categoryTasks.some((task) => task.id === yard.id && task.category === 'участок' && task.task_image === 'yard')
    && categoryTasks.some((task) => task.id === shop.id && task.category === 'магазин' && task.task_image === 'shop'))
  await db.query('reset role')
  await db.query('set role anon')
  check('сравнение доступно только после входа',
    await denied('select public.family_comparison()',[],'permission denied'))
  await db.query('reset role')

  await asUser(PAPA_USER)
  await db.query('set role authenticated')
  check('повторяющиеся дела имеют положительную оценку',
    (await one('select count(*)::int as n from public.task_templates where active and base_weight=0')).n === 0)
  check('нельзя создать новое дело с нулевой оценкой',
    await denied(createFamily,['93000000-0000-4000-8000-000000000024','Нулевое дело',null,'дом','home','self',week.today,null,PAPA,0],'invalid_personal_task'))
  check('разовая задача в админке тоже требует положительную оценку',
    await denied("select public.create_oneoff_assignment('Нулевое', $1, 0, 'дом', null, 'review')",[PAPA],'task_reward_required'))
  await db.query('reset role')
  const pricingTask = await one(
    "insert into public.assignments(family_id,assignee_id,created_by,title,kind,weight,approval,personal_work_mode,status,due_date,submitted_at) values($1,$2,$2,'Дело для оценки','duty',0,'review','self','submitted',$3,now()) returning id",
    [FAMILY,MAMA,week.today])
  await asUser(PAPA_USER)
  const updateDetails = 'select public.update_family_task_details($1,$2,$3,$4,$5,$6,$7,$8,$9)'
  await one(updateDetails,[pricingTask.id,'Оценённое дело','Описание','магазин','shop',week.today,null,MAMA,4])
  const details = (await one('select public.task_edit_details($1) as r',[pricingTask.id])).r
  check('Папа редактирует чужое дело на проверке и ставит цену',
    details.title === 'Оценённое дело' && details.category === 'магазин' && details.weight === 4 && details.kind === 'quest')
  await asUser(mamaUser)
  check('автор не меняет награду и не редактирует дело на проверке',
    await denied(updateDetails,[pricingTask.id,'Оценённое дело','Описание','магазин','shop',week.today,null,MAMA,8],'not_pending'))
  await asUser(PAPA_USER)
  const priceApproval = (await one('select public.approve_assignment($1) as r',[pricingTask.id])).r
  check('после оценки Папой личное дело начисляет монеты',priceApproval.coins > 0 && priceApproval.coins <= 4)
  check('повтор одобрения не начисляет монеты повторно',
    await denied('select public.approve_assignment($1)',[pricingTask.id],'not_awaiting'))
  await one(updateDetails,[pricingTask.id,'Уточнённое название','Описание','магазин','shop',week.today,null,MAMA,4])
  check('цену закрытого дела нельзя переписать',
    await denied(updateDetails,[pricingTask.id,'Уточнённое название','Описание','магазин','shop',week.today,null,MAMA,8],'completed_task_reward_locked'))
  await db.query('reset role')
  check('оценка и одобрение дают одну запись журнала',
    (await one("select count(*)::int as n from public.ledger where ref_id=$1 and kind='award'",[pricingTask.id])).n === 1)

  // Рассылка каждому зарегистрированному устройству и восстановление после ошибок.
  await asUser(PAPA_USER)
  await one("select public.push_subscribe('https://fcm.googleapis.com/fcm/send/papa','public','auth','test')")
  await asUser(mamaUser)
  await one("select public.push_subscribe('https://fcm.googleapis.com/fcm/send/mama','public','auth','test')")
  await asUser(PAPA_USER)
  await db.query('reset role')
  await db.exec("insert into public.push_subscriptions(member_id,endpoint,p256dh,auth) select id,'https://fcm.googleapis.com/fcm/send/outsider','public','auth' from public.members where login='comparison_outsider'")
  await db.exec("delete from public.family_push_outbox; delete from net._http_response;")
  const noticeDay = await one("select (now() at time zone 'Europe/Moscow')::date::text as today")
  const noticesTaskArgs = ['93000000-0000-4000-8000-000000000025','Уведомление о новом деле',null,'дом','home','self',noticeDay.today,null,PAPA,4]
  const noticeTask = await one(createFamily,noticesTaskArgs)
  const deviceCount = (await one('select count(*)::int as n from public.push_subscriptions s join public.members m on m.id=s.member_id where m.family_id=$1 and m.deleted_at is null',[FAMILY])).n
  check('новое дело отправляет уведомление на каждое устройство своей семьи',
    deviceCount >= 3 && (await one('select count(*)::int as n from public.family_push_outbox')).n === deviceCount)
  await one(createFamily,noticesTaskArgs)
  check('повтор сохранения дела не дублирует уведомления',
    (await one('select count(*)::int as n from public.family_push_outbox')).n === deviceCount)
  await one(updateDetails,[noticeTask.id,'Изменённое дело','Описание','магазин','shop',noticeDay.today,null,PAPA,4])
  await one('select public.complete_assignment($1)',[noticeTask.id])
  await one('select public.approve_assignment($1)',[noticeTask.id])
  check('редактирование, отправка и одобрение создают сообщения',
    (await one("select count(distinct body)::int as n from public.family_push_outbox where body like 'отредактировал%' or body like 'отправил на проверку%' or body like 'подтвердил выполнение%'")).n === 3)
  const messagesBeforeReminder = (await one('select count(*)::int as n from public.family_push_outbox')).n
  await one("select public.add_personal_reminder('Личное напоминание',current_date+3,'18:00')")
  check('личное напоминание не рассылается семье',
    (await one('select count(*)::int as n from public.family_push_outbox')).n === messagesBeforeReminder)
  const likesBefore = (await one('select count(*)::int as n from public.family_push_outbox')).n
  await one("select public.set_profile_like('alyosha',true)")
  await one("select public.set_profile_like('alyosha',true)")
  check('лайк порождает одно событие с доставкой всем устройствам',
    (await one('select count(*)::int as n from public.family_push_outbox')).n === likesBefore+deviceCount)

  await db.exec(`insert into net._http_response values(1,200,'{"sent":1,"errors":[]}',false)`)
  await one('select public.dispatch_family_push()')
  check('успешная отправка подтверждается результатом HTTP',
    (await one("select count(*)::int as n from public.family_push_outbox where finished_at is null")).n === 0)
  const sentBeforeRetry = (await one('select count(*)::int as n from net.mock_delivery')).n
  await one('select public.dispatch_family_push()')
  check('подтверждённые уведомления повторно не отправляются',
    (await one('select count(*)::int as n from net.mock_delivery')).n === sentBeforeRetry)
  await db.exec('delete from net._http_response')
  await one("select public.send_profile_wish('alyosha','Проверка временной ошибки')")
  await db.exec(`insert into net._http_response values(1,503,'{}',false)`)
  await one('select public.dispatch_family_push()')
  check('ошибка HTTP сохраняет событие для повторной отправки',
    (await one("select count(*)::int as n from public.family_push_outbox where finished_at is null and outcome='retry' and request_id is null and attempts=1")).n === deviceCount)
  await db.exec('delete from net._http_response; update public.family_push_outbox set next_attempt_at=now() where finished_at is null')
  await one('select public.dispatch_family_push()')
  check('повторная попытка использует ту же очередь',
    (await one('select count(*)::int as n from public.family_push_outbox where attempts=2 and finished_at is null')).n === deviceCount)
  await db.exec(`insert into net._http_response values(1,200,'{"sent":1,"errors":[]}',false)`)
  await one('select public.dispatch_family_push()')
  await db.exec(`create or replace function net.http_post(url text,body jsonb,headers jsonb,timeout_milliseconds integer)
    returns bigint language plpgsql as $$ begin raise exception 'test delivery offline'; end; $$;`)
  await one("select public.send_profile_wish('alyosha','Действие при недоступном отправителе')")
  check('сбой отправителя не мешает игровому действию и сохраняет очередь',
    (await one('select count(*)::int as n from public.family_push_outbox where attempts=0 and finished_at is null')).n === deviceCount)
  await db.query('set role authenticated')
  check('участник не читает очередь устройств и не вызывает служебную рассылку',
    await denied('select * from public.family_push_outbox',[],'permission denied')
    && await denied('select public.dispatch_family_push()',[],'permission denied'))
  await db.query('reset role')

  check('серверный отправитель может прочитать подписки и удалить истёкшие',
    (await one("select has_table_privilege('service_role','public.push_subscriptions','SELECT') and has_table_privilege('service_role','public.push_subscriptions','DELETE') as allowed")).allowed)

  await db.query('set role authenticated')
  await asUser(PAPA_USER)
  const campStart = (await one('select public.my_camp() as camp')).camp
  const priorWeek = (await one("select public.my_rewards()->'periods'->0 as period")).period
  check('лагерь считает текущую неделю отдельно от закрытого призового периода',
    campStart.week.start > priorWeek.end && campStart.week.ratio === 80 && !campStart.week.eligible)
  const goalReward = (await one("select public.my_rewards()->'rewards'->0->>'id' as id")).id
  const beforeGoal = (await one("select (public.my_profile()->>'coins')::int as coins")).coins
  await one('select public.set_my_reward_goal($1)',[goalReward])
  await one('select public.set_my_reward_goal($1)',[goalReward])
  check('цель сохраняется без покупки и списания монет',
    (await one('select public.my_camp() as camp')).camp.goal_id === goalReward
    && (await one("select (public.my_profile()->>'coins')::int as coins")).coins === beforeGoal)
  await asUser(ALYOSHA_USER)
  check('цель другого участника недоступна, скрытый приз выбрать целью нельзя',
    (await one('select public.my_camp() as camp')).camp.goal_id === null
    && await denied('select * from public.member_reward_goals',[],'permission denied')
    && await denied('select public.set_my_reward_goal($1)',['92000000-0000-4000-8000-000000000014'],'Этот приз недоступен'))
  await asUser(PAPA_USER)
  await one('select public.set_my_reward_goal(null)')
  check('снятие цели очищает сохранённый выбор',
    (await one('select public.my_camp() as camp')).camp.goal_id === null)
  await db.query('reset role')

  // Маршрут не начисляет монеты, а один участник может заменить свой голос.
  await db.query('set role authenticated')
  await asUser(PAPA_USER)
  const ballot = (await one('select public.my_route_ballot() as ballot')).ballot
  const [first, second] = ballot.options.map(option => option.theme)
  const vote = 'select public.vote_family_route($1,$2) as ballot'
  const coinsBeforeVote = (await one("select public.my_profile()->>'coins' as balance")).balance
  const voteOne = (await one(vote,[ballot.week_start,first])).ballot
  const voteTwo = (await one(vote,[ballot.week_start,second])).ballot
  check('смена темы заменяет голос и не начисляет монеты',
    voteOne.my_vote === first && voteOne.options[0].votes === 1
    && voteTwo.my_vote === second && voteTwo.options[0].votes === 0 && voteTwo.options[1].votes === 1
    && (await one("select public.my_profile()->>'coins' as balance")).balance === coinsBeforeVote)
  check('прошлую неделю, тему вне списка и прямую запись голосов сервер блокирует',
    await denied(vote,[week.first,first],'Голосование за эту неделю закрыто')
    && await denied(vote,[ballot.week_start,'extra'],'Этой темы нет в голосовании')
    && await denied('select * from public.family_route_votes',[],'permission denied'))
  await asUser(ALYOSHA_USER)
  const independentVote = (await one(vote,[ballot.week_start,first])).ballot
  await db.query('reset role')
  check('семейные голоса суммируются, при равном счёте побеждает первый вариант',
    independentVote.my_vote === first && independentVote.options.every(option => option.votes === 1)
    && (await one('select public.family_route_theme($1,$2) as theme',[FAMILY,ballot.week_start])).theme === first
    && (await one("select public.family_route_theme((select family_id from public.members where login='comparison_outsider'),$1) as theme",[ballot.week_start])).theme === first)

  await asUser(PAPA_USER)
  const quick = await one(createFamily,['93000000-0000-4000-8000-000000000033','Быстрая проверка',null,'дом','home','self',noticeDay.today,null,ALYOSHA,8])
  await db.query("update public.assignments set economy_daily=true, due_at=now()+interval '1 hour' where id=$1",[quick.id])
  await db.query("insert into public.economy_help(assignment_id,family_id,requester_id,helper_id,reason,status) values($1,$2,$3,$4,'Нужна помощь','accepted')",[quick.id,FAMILY,ALYOSHA,MAMA])
  await db.query('set role authenticated')
  await asUser(ALYOSHA_USER)
  await one('select public.complete_assignment($1)',[quick.id])
  check('Лёша не видит быструю проверку и не может одобрить дело',
    await denied('select public.camp_review_queue()',[],'forbidden')
    && await denied('select public.camp_review_assignment($1,null,null)',[quick.id],'forbidden'))
  await asUser(PAPA_USER)
  const quickQueue = async id => (await one('select public.camp_review_queue() as queue')).queue.find(item => item.id === id)
  const preview = await quickQueue(quick.id)
  const campReviewSql = 'select public.camp_review_assignment($1,$2,$3,$4) as result'
  check('предпросмотр показывает исполнителя и помощника с их долями',
    preview.people.length === 2 && preview.people[0].member_id === ALYOSHA && preview.people[0].coins === 5
    && preview.people[1].member_id === MAMA && preview.people[1].coins === 3)
  const stalePeople = preview.people.map(person => ({...person, coins: 0}))
  check('устаревший расчёт не позволяет одобрить дело',
    await denied(campReviewSql,[quick.id,preview.submitted_at,JSON.stringify(stalePeople),null],'Расчёт награды изменился'))
  const checked = (await one(campReviewSql,[quick.id,preview.submitted_at,JSON.stringify(preview.people),null])).result
  check('одобрение из Лагеря начисляет показанные монеты только один раз',
    checked.status === 'approved' && checked.coins === 5 && checked.people[1].coins === 3
    && await denied(campReviewSql,[quick.id,preview.submitted_at,JSON.stringify(preview.people),null],'Дело уже изменилось'))
  await db.query('reset role')
  const credits = await db.query("select coins from public.ledger where ref_id=$1 and kind='award' order by coins",[quick.id])
  check('обе доли записаны в журнал', credits.rows.map(row => row.coins).join(',') === '3,5')
  const rework = await one(createFamily,['93000000-0000-4000-8000-000000000034','Нужна доработка',null,'дом','home','self',noticeDay.today,null,ALYOSHA,4])
  await db.query('set role authenticated')
  await asUser(ALYOSHA_USER)
  await one('select public.complete_assignment($1)',[rework.id])
  await asUser(PAPA_USER)
  const returnPreview = await quickQueue(rework.id)
  check('возврат из Лагеря сохраняет причину',
    (await one(campReviewSql,[rework.id,returnPreview.submitted_at,JSON.stringify(returnPreview.people),'Убери ещё со стола'])).result.status === 'rejected')
  check('существующий участник по умолчанию получает все действия',
    (await one('select public.my_family_push_mode() as mode')).mode === 'all')
  check('неизвестный режим пушей отклоняется',
    await denied("select public.set_my_family_push_mode('off')",[],'Выбери один из трёх'))
  await one("select public.set_my_family_push_mode('important')")
  await asUser(mamaUser)
  await one("select public.set_my_family_push_mode('digest')")
  check('режим хранится отдельно у каждого участника',
    (await one('select public.my_family_push_mode() as mode')).mode === 'digest')
  await asUser(ALYOSHA_USER)
  check('режим другого участника не меняется и таблицы закрыты',
    (await one('select public.my_family_push_mode() as mode')).mode === 'all'
    && await denied('select * from public.member_family_push_preferences',[],'permission denied')
    && await denied('select public.enqueue_family_push_digests()',[],'permission denied'))
  await db.query('reset role')
  await db.exec('delete from public.family_push_outbox; delete from public.family_push_digest_events;')
  const pushModeProbe = "select public.queue_family_action($1,$2,$3,$4,'./#/today','task',$5::uuid[])"
  await one(pushModeProbe,[FAMILY,ALYOSHA,'probe-ordinary','Тестовое обычное событие',[]])
  await one(pushModeProbe,[FAMILY,ALYOSHA,'probe-important','Тестовое важное событие',[PAPA]])
  const instant = (await db.query("select member_id,body from public.family_push_outbox order by member_id,body")).rows
  check('все действия, важные и сводка разделяют получателей',
    instant.some(row => row.member_id === PAPA && row.body === 'Тестовое важное событие')
    && !instant.some(row => row.member_id === PAPA && row.body === 'Тестовое обычное событие')
    && instant.filter(row => row.member_id === ALYOSHA).length === 2
    && !instant.some(row => row.member_id === MAMA))
  const digest = await one('select min(send_after) as due, count(*)::int as items from public.family_push_digest_events where member_id=$1',[MAMA])
  const deviceTotal = (await one('select count(*)::int as n from public.push_subscriptions where member_id=$1',[MAMA])).n
  check('сводка о двух событиях уходит только после 20:00 и по одному сообщению на устройство',
    digest.items === 2 && deviceTotal > 0
    && (await one("select public.enqueue_family_push_digests($1::timestamptz-interval '1 minute') as n",[digest.due])).n === 0
    && (await one("select public.enqueue_family_push_digests($1) as n",[digest.due])).n === deviceTotal
    && (await one("select public.enqueue_family_push_digests($1) as n",[digest.due])).n === 0
    && (await one("select count(*)::int as n from public.family_push_outbox where member_id=$1 and digest and body='Событий: 2 · Дела: 2'",[MAMA])).n === deviceTotal)
  check('вечерняя граница сводки учитывает часовой пояс семьи',
    (await one("select public.family_push_digest_time('2026-12-04 17:00+00','Europe/Moscow') = '2026-12-05 17:00+00'::timestamptz as ok")).ok)
  const announce = "select public.announce_family_release($1,'test-release','Что нового') as n"
  check('пуш об обновлении поступает во всех режимах и ведёт в подробности',
    (await one(announce,[FAMILY])).n === deviceCount
    && (await one("select count(*)::int as n from public.family_push_outbox where release_notice and url='./#/whats-new'")).n === deviceCount
    && (await one("select count(*)::int as n from public.family_push_outbox where release_notice and member_id=$1",[MAMA])).n === deviceTotal)
  await db.query("delete from public.family_push_outbox where release_notice")
  check('повторная публикация уведомления уже объявленной версии пропускается даже после очистки очереди',
    (await one(announce,[FAMILY])).n === 0)
  await db.query('set role authenticated')
  check('участник не может отправить семейное объявление от имени сайта',
    await denied(announce,[FAMILY],'permission denied'))
  await db.query('reset role')

  await asUser(PAPA_USER)
  const styleThreshold = (await one("select xp_required from public.level_style_catalog where code='frame_copper'")).xp_required
  await db.query('update public.members set xp_total=$1 where id=$2',[styleThreshold - 1,PAPA])
  const outsiderStyleId = (await one("select id from public.members where login='comparison_outsider'")).id
  const styleBefore = await one('select coins,avatar_url from public.members where id=$1',[PAPA])
  const styleSql = 'select public.set_my_level_style($1,$2) as selected'
  await db.query('set role authenticated')
  const levelStyle = (await one('select public.my_level_style() as style')).style
  check('оформление открывается по самостоятельным порогам опыта',
    new Set(levelStyle.catalog.map(item=>item.kind)).size === 3
    && levelStyle.catalog.some(item=>item.code==='frame_copper' && item.xp_required===100 && !Object.hasOwn(item,'level')))
  check('до порога и в чужой категории награду применить нельзя',
    await denied(styleSql,['frame','frame_copper'],'ещё не открыто')
    && await denied(styleSql,['frame','flag_first'],'ещё не открыто')
    && await denied('select public.effective_level_style($1)',[PAPA],'permission denied'))
  await db.query('reset role')
  await db.query('update public.members set xp_total=$1 where id=$2',[styleThreshold,PAPA])
  await db.query('set role authenticated')
  await one(styleSql,['camp','camp_lantern'])
  await one(styleSql,['flag','flag_first'])
  const chosen = (await one(styleSql,['frame','frame_copper'])).selected
  check('на точном пороге открывается рамка, три элемента сохраняются независимо',
    chosen.frame==='frame_copper' && chosen.flag==='flag_first' && chosen.camp==='camp_lantern')
  await asUser(ALYOSHA_USER)
  const sharedStyles = (await one('select public.family_level_styles() as styles')).styles
  check('семье видны флаг и рамка, но не личный лагерь и не участники другой семьи',
    sharedStyles[PAPA]?.frame==='frame_copper' && sharedStyles[PAPA]?.flag==='flag_first'
    && !Object.hasOwn(sharedStyles[PAPA],'camp') && !Object.hasOwn(sharedStyles,outsiderStyleId)
    && (await one('select public.my_level_style() as style')).style.selected.frame===undefined)
  check('таблица выбора закрыта для прямой записи',
    await denied("insert into public.member_level_style(member_id,kind,code) values($1,'frame','frame_gold')",[PAPA],'permission denied'))
  await asUser(PAPA_USER)
  const resetStyle = (await one(styleSql,['flag',null])).selected
  await db.query('reset role')
  const styleAfter = await one('select coins,avatar_url from public.members where id=$1',[PAPA])
  check('можно снять флажок без смены других наград, монет и аватара',
    resetStyle.flag===undefined && resetStyle.frame==='frame_copper' && resetStyle.camp==='camp_lantern'
    && styleBefore.coins===styleAfter.coins && styleBefore.avatar_url===styleAfter.avatar_url)

  await asUser(PAPA_USER)
  const tree = await one(createFamily,['93000000-0000-4000-8000-000000000035','Доукрасить тестовую ёлку',null,'дом','home','together',noticeDay.today,null,ALYOSHA,7])
  const soloReturn = await one(createFamily,['93000000-0000-4000-8000-000000000036','Тест отмены отправки',null,'дом','home','self',noticeDay.today,null,ALYOSHA,4])
  await db.query('set role authenticated')
  const returnSql = 'select public.return_assignment($1,$2,$3) as r'
  await asUser(ALYOSHA_USER)
  await one('select public.complete_assignment($1)',[soloReturn.id])
  check('исполнитель может отозвать дело с проверки в работу',
    (await one(returnSql,[soloReturn.id,'work','submitted'])).r.status==='pending')
  check('взятое личное дело можно вернуть в общий список без начислений',
    (await one(returnSql,[soloReturn.id,'pool','pending'])).r.pool)
  await one("select public.change_team_participation($1,'finish')",[tree.id])
  check('закрытое совместное дело может вернуть только Папа',
    await denied(returnSql,[tree.id,'pool','approved'],'forbidden'))
  await asUser(PAPA_USER)
  const back = (await one(returnSql,[tree.id,'pool','approved'])).r
  check('возврат закрытого совместного дела списывает награду и повторный запрос не списывает снова',
    back.pool && back.coins_reversed===7 && await denied(returnSql,[tree.id,'pool','approved'],'task_return_changed'))
  await asUser(ALYOSHA_USER)
  await one("select public.change_team_participation($1,'join')",[tree.id])
  const reearned = (await one("select public.change_team_participation($1,'finish') as r",[tree.id])).r
  check('за повторно выполненное дело монеты начисляются снова, а опыт не дублируется',
    reearned.status==='approved' && reearned.coins===7 && reearned.xp===0)
  await asUser(PAPA_USER)
  const finalCancel = (await one("select public.cancel_assignment($1,'Тест отмены нового цикла') as r",[tree.id])).r
  check('отмена после возврата списывает награду только нового цикла',
    finalCancel.coins_awarded===7 && finalCancel.coins_reversed===7)
  await db.query('reset role')
  const journal = (await db.query("select kind,coins from public.ledger where ref_id=$1 and ref_type='team_task' order by id",[tree.id])).rows
  check('журнал сохраняет начисления и обратные операции по обоим циклам',
    journal.map(row=>`${row.kind}:${row.coins}`).join(',')==='award:7,adjust:-7,award:7,adjust:-7')

  await asUser(ALYOSHA_USER)
  await db.query('set role authenticated')
  const grade = "select public.record_alyosha_grade($1,$2,$3,$4) as r"
  const gradeFive = (await one(grade,[5,week.today,'Математика','Контрольная'])).r
  await asUser(PAPA_USER)
  const repeatedGrade = (await one(grade,[5,week.today,'  математика ','контрольная'])).r
  await asUser(mamaUser)
  const gradeFour = (await one(grade,[4,week.today,'Математика','Устный ответ'])).r
  check('любой участник может внести оценку Алёше, повтор не начисляет монеты',
    gradeFive.recorded && gradeFive.coins===10 && gradeFive.xp===12
    && !repeatedGrade.recorded && gradeFour.recorded && gradeFour.coins===5 && gradeFour.xp===6)
  check('начисляются только оценки 4 и 5',
    await denied(grade,[3,week.today,'Математика','Другая работа'],'invalid_school_grade'))
  await asUser(ALYOSHA_USER)
  const timedCreate = "select public.create_timed_family_task($1,$2,null,'дом','home','self',$3,null,$4,$5) as id"
  const timedArgs = ['93000000-0000-4000-8000-000000000037','Проверка дела на полчаса',week.today,ALYOSHA,30]
  const timed = await one(timedCreate,timedArgs)
  check('семейное дело хранит выбранное время, 30 минут стоят четыре монеты',
    (await one(timedCreate,timedArgs)).id===timed.id
    && (await one('select public.my_today(null) as tasks')).tasks.some(t => t.id===timed.id && t.duration_minutes===30 && t.weight===4)
    && await denied(timedCreate,[...timedArgs.slice(0,-1),45],'personal_task_conflict'))
  await one('select public.complete_assignment($1)',[timed.id])
  await asUser(PAPA_USER)
  await one('select public.approve_assignment($1)',[timed.id])
  await db.query('reset role')
  const timedAward = await one('select coins_awarded from public.assignments where id=$1',[timed.id])
  const gradeJournal = await one("select sum(coins)::int as coins,sum(xp)::int as xp,count(*)::int as n from public.ledger where member_id=$1 and ref_type='school_grade'",[ALYOSHA])
  check('дело на полчаса приносит четыре монеты, школьные оценки хранятся отдельно',
    timedAward.coins_awarded===4 && gradeJournal.coins===15 && gradeJournal.xp===18 && gradeJournal.n===2)

  check('голосование с первого числа считает следующий календарный месяц',
    (await one("select public.camp_ballot_month(date '2026-12-01')::text as m")).m==='2027-01-01'
    && (await one("select public.camp_ballot_month(date '2027-01-31')::text as m")).m==='2027-02-01')
  const monthlyBallot = (await one('select public.my_camp_ballot() as v')).v
  const campMonth = (await one('select public.my_monthly_camp() as v')).v.month
  await db.query('set role authenticated')
  const campVote = "select public.vote_family_camp($1,$2) as v"
  const firstCampVote = (await one(campVote,[monthlyBallot.month_start,'space'])).v
  const replacedCampVote = (await one(campVote,[monthlyBallot.month_start,'forest'])).v
  check('голос на следующий месяц заменяется, текущий лагерь остаётся прежним',
    monthlyBallot.options.length===3 && firstCampVote.my_vote==='space' && replacedCampVote.my_vote==='forest'
    && replacedCampVote.current_theme===monthlyBallot.current_theme
    && await denied(campVote,[campMonth.start,'winter'],'Голосование за этот месяц закрыто'))
  check('месячный прогресс выдаётся с достижимыми семейной и личной целями',
    campMonth.start.endsWith('-01') && campMonth.target===45 && campMonth.personal_target===8
    && Array.isArray((await one('select public.my_camp_album() as v')).v))
  await db.query('reset role')

  await db.exec('begin')
  const sourceAward = await one("select id,coins from public.ledger where ref_id=$1 and kind='award'",[timed.id])
  await db.query("insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,idempotency_key)"
    + " values($1,$2,3,0,'adjust','task_price',$3,$4)",[FAMILY,ALYOSHA,timed.id,'task-price:test:'+sourceAward.id])
  await db.query('update public.members set coins=coins+3 where id=$1',[ALYOSHA])
  const correctionReturn = (await one("select public.return_assignment($1,'work','approved') as r",[timed.id])).r
  check('возврат дела списывает начисление с учётом корректировки цены',
    correctionReturn.coins_reversed===7)
  const fixedApproved = await one("update public.assignments set fixed_coin_reward=true, duration_minutes=null,weight=15 where id=$1 returning id",[timed.id])
  const quote = await one('select q.assignee_coins from public.assignments a cross join lateral public.assignment_reward_quote(a,false,null) q where a.id=$1',[fixedApproved.id])
  check('явно указанная цена разового дела не ограничивается прежним недельным лимитом', quote.assignee_coins===15)
  await db.exec('rollback')

  await db.exec('begin')
  const legacy = await one("insert into public.assignments(family_id,assignee_id,title,status,weight,coins_awarded) "
    + "values($1,$2,'Тест прежней доплаты','approved',5,5) returning id",[FAMILY,PAPA])
  const legacyAward = await one("insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,idempotency_key) "
    + "values($1,$2,0,0,'award','assignment',$3,$4) returning id",[FAMILY,PAPA,legacy.id,'assign:'+legacy.id])
  await db.query("insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,ref_id,idempotency_key) "
    + "values($1,$2,4,0,'adjust','assignment',$3,$4),($1,$2,1,0,'adjust','task_price',$3,$5)",
    [FAMILY,PAPA,legacy.id,'papa-price-correction:'+legacy.id+':4','task-price:test-legacy:'+legacyAward.id])
  const legacyReturn = (await one("select public.return_assignment($1,'work','approved') as r",[legacy.id])).r
  check('возврат учитывает доплату к нулевому начислению и последующий пересчёт',legacyReturn.coins_reversed===5)
  await db.exec('rollback')

  await db.query('update public.members set coins=20,xp_total=777 where id=$1',[ALYOSHA])
  const fixedXp = async (member, xp) => {
    const current = await one('select earned_xp from public.camp_decor_month_progress($1,now())',[member])
    await db.query("insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type) values($1,$2,0,$3,'adjust','test_xp')",
      [FAMILY,member,xp-current.earned_xp])
  }
  await fixedXp(ALYOSHA,54)
  await fixedXp(MAMA,40)
  const calendar = await one("select month_start::text as start from public.camp_decor_month_progress($1,now())",[ALYOSHA])
  await db.query("insert into public.ledger(family_id,member_id,coins,xp,kind,ref_type,created_at)"
    + " values($1,$2,0,500,'adjust','test_xp',($3::date::timestamp at time zone 'Europe/Moscow') - interval '1 second')",
    [FAMILY,ALYOSHA,calendar.start])
  const legacyDecor = await one("insert into public.camp_decor_owned(member_id,code) values($1,'chest') returning id",[ALYOSHA])
  const nextMonthXp = await one("select earned_xp from public.camp_decor_month_progress($1,($2::date+interval '1 month') at time zone 'Europe/Moscow')",
    [ALYOSHA,calendar.start])
  check('опыт до местной полуночи не включается в новый месяц', nextMonthXp.earned_xp===0)

  await asUser(ALYOSHA_USER)
  await db.query('set role authenticated')
  const boardSql = 'select public.my_camp_decor($1) as b'
  const claimDecor = 'select public.claim_month_camp_decor($1,$2) as id'
  const putDecor = 'select public.place_camp_decor($1,$2,$3)'
  const startingBoard = (await one(boardSql,['forest'])).b
  check('награды определяются 54 месячными очками, прежние предметы видны',
    startingBoard.earned_xp===54 && startingBoard.xp_step===20 && startingBoard.month_start===calendar.start
    && startingBoard.catalog.filter(c=>c.xp_required<=54).length===2
    && startingBoard.inventory.some(c=>c.item_id===legacyDecor.id && c.earned_month===null))
  const flag = await one(claimDecor,[calendar.start,1])
  const lantern = await one(claimDecor,[calendar.start,2])
  check('каждую награду можно получить один раз, старый месяц и недостигнутый порог закрыты',
    (await one(claimDecor,[calendar.start,1])).id===flag.id && (await one(claimDecor,[calendar.start,2])).id===lantern.id
    && await denied(claimDecor,[calendar.start,3],'camp_decor_not_enough_xp')
    && await denied(claimDecor,['2000-01-01',1],'camp_decor_month_changed'))
  await one(putDecor,[flag.id,'forest',1])
  await one(putDecor,[lantern.id,'forest',2])
  await one(putDecor,[flag.id,'winter',1])
  await one(putDecor,[flag.id,'forest',3])
  check('размещение и перемещение хранятся отдельно в каждой теме',
    (await one(boardSql,['forest'])).b.placements.some(p=>p.item_id===flag.id && p.slot===3 && p.owner_id===ALYOSHA)
    && (await one(boardSql,['winter'])).b.placements.some(p=>p.item_id===flag.id && p.slot===1))
  await asUser(mamaUser)
  const mamaFlag = await one(claimDecor,[calendar.start,1])
  check('семья видит цвет и аватар владельца, а двигать может только своё',
    (await one(boardSql,['forest'])).b.placements.some(p=>p.item_id===lantern.id && p.owner_id===ALYOSHA
      && Boolean(p.owner_name) && Boolean(p.color) && Object.hasOwn(p,'avatar_url'))
    && await denied(putDecor,[flag.id,'forest',4],'camp_decor_not_owned')
    && await denied(putDecor,[mamaFlag.id,'forest',3],'camp_decor_spot_taken')
    && await denied('select * from public.camp_decor_owned',[],'permission denied'))
  await one(putDecor,[mamaFlag.id,'forest',4])
  await asUser(ALYOSHA_USER)
  await one(putDecor,[flag.id,'forest',null])
  check('снятая награда остаётся в рюкзаке после удаления с картинки',
    !(await one(boardSql,['forest'])).b.placements.some(p=>p.item_id===flag.id)
    && (await one(boardSql,['forest'])).b.inventory.some(c=>c.item_id===flag.id))
  await db.query('reset role')
  await fixedXp(ALYOSHA,140)
  await db.query('set role authenticated')
  const newFlag = await one(claimDecor,[calendar.start,7])
  const afterClaim = (await one(boardSql,['forest'])).b
  await db.query('reset role')
  const decorBalance = await one('select coins,xp_total from public.members where id=$1',[ALYOSHA])
  check('после первых шести наград цикл продолжается, опыт и монеты не расходуются',
    newFlag.id!==flag.id && afterClaim.earned_xp===140
    && afterClaim.inventory.filter(c=>c.code==='pennant').length===2
    && decorBalance.coins===20 && decorBalance.xp_total===777
    && (await one("select count(*)::int as n from public.ledger where member_id=$1 and ref_type='camp_decor'",[ALYOSHA])).n===0)

  const currentCampTheme = (await one('select public.family_camp_theme($1,$2) as theme',[FAMILY,calendar.start])).theme
  await db.query('set role authenticated')
  const fire = await one(claimDecor,[calendar.start,5])
  const beacon = await one(claimDecor,[calendar.start,6])
  const positionDecor = 'select public.position_camp_decor($1,$2,$3,$4)'
  await one(positionDecor,[flag.id,currentCampTheme,10,23])
  await one(positionDecor,[legacyDecor.id,currentCampTheme,14,76])
  await one(positionDecor,[beacon.id,currentCampTheme,55,50])
  await one(positionDecor,[fire.id,currentCampTheme,88,73])
  const perkScene = (await one(boardSql,[currentCampTheme])).b
  check('свободная расстановка хранит точку, а предмет прошлых выпусков виден без бонуса',
    perkScene.placements.some(p=>p.item_id===beacon.id && p.x===55 && p.y===50 && p.active)
    && perkScene.placements.some(p=>p.item_id===legacyDecor.id && !p.active)
    && await denied(positionDecor,[flag.id,currentCampTheme,54,51],'camp_decor_spot_taken'))
  await db.query('reset role')
  const boosted = await one('select * from public.camp_decor_task_reward($1,4,7)',[ALYOSHA])
  const otherMember = await one('select * from public.camp_decor_task_reward($1,4,7)',[PAPA])
  check('работают только самые сильные бонусы владельца, отдельно для монет и опыта',
    boosted.coins===8 && boosted.xp===14 && otherMember.coins===4 && otherMember.xp===7)
  const paidTask = await one("insert into public.assignments(family_id,assignee_id,title,kind,weight,duration_minutes) "
    + "values($1,$2,'Награда с бонусами лагеря','quest',4,30) returning id",[FAMILY,ALYOSHA])
  await one('select public.award_internal($1,$2,false)',[paidTask.id,ALYOSHA])
  const perkAward = await one(
    "select a.coins_awarded,a.xp_awarded,round(4*public.age_coeff(m.birth_date)*public.combo_mult(s.current))::int as normal_xp "
    + "from public.assignments a join public.members m on m.id=a.assignee_id join public.streaks s on s.member_id=m.id where a.id=$1",
    [paidTask.id])
  check('реальное дело начисляет x2 монет и x2 опыта, увеличение монет повторно не умножает опыт',
    perkAward.coins_awarded===8 && perkAward.xp_awarded===perkAward.normal_xp*2)
  await db.query("update public.camp_decor_owned set earned_month=(earned_month-interval '1 month')::date where member_id=$1 and earned_month=$2",
    [ALYOSHA,calendar.start])
  const expired = await one('select * from public.camp_decor_task_reward($1,4,7)',[ALYOSHA])
  check('при смене месяца расстановка сохраняется, а бонусы заканчиваются',
    expired.coins===4 && expired.xp===7
    && (await one(boardSql,[currentCampTheme])).b.placements.some(p=>p.item_id===beacon.id && !p.active))

  const event = await one("select id from public.feed where actor_id=$1 and kind='task_done' order by id desc limit 1",[ALYOSHA])
  await db.query('set role authenticated')
  check('поблагодарить себя нельзя', await denied('select public.thank_task($1)',[event.id],'forbidden'))
  await asUser(PAPA_USER)
  await one('select public.thank_task($1)',[event.id])
  await one('select public.thank_task($1)',[event.id])
  const companion = async () => (await one('select public.camp_companion() as pet')).pet
  const pet = await companion()
  check('повтор благодарности не дублирует запись',pet.sent.filter(id=>String(id)===String(event.id)).length===1)
  await one('select public.feed_companion($1)',[pet.fed])
  await one('select public.feed_companion($1)',[pet.fed])
  await asUser(ALYOSHA_USER)
  const shared = await companion()
  check('угощение общее и повторная отправка безопасна',shared.fed===pet.fed+1 && shared.food===pet.food-1 && shared.received===1)
  const agenda = (await one('select public.family_week(current_date) as w')).w
  check('семейная неделя содержит участников и задания без дублей',agenda.members.length>=3 && agenda.tasks.length>0
    && new Set(agenda.tasks.map(t=>t.day+':'+t.id)).size===agenda.tasks.length)
  await db.query('reset role')

  await asUser(PAPA_USER)
  await db.query('set role authenticated')
  const boardId = (await one('select gen_random_uuid() id')).id
  const addPoll = "select public.add_board_item($1,'poll','Куда пойдём?',array['Кино','Парк'],24)"
  await one(addPoll,[boardId])
  await one(addPoll,[boardId])
  await asUser(ALYOSHA_USER)
  const changeBoard = 'select public.change_board_item($1,$2,$3)'
  await one(changeBoard,[boardId,'vote',1])
  await one(changeBoard,[boardId,'vote',2])
  const voteBoard = (await one('select public.family_board() items')).items
  check('голос меняется один раз, создание не дублируется',voteBoard.length===1 && voteBoard[0].mine===2
    && voteBoard[0].options[0].votes===0 && voteBoard[0].options[1].votes===1)
  check('участник не архивирует чужой опрос',await denied(changeBoard,[boardId,'archive',null],'forbidden'))
  await asUser(PAPA_USER)
  await one(changeBoard,[boardId,'close',null])
  check('завершённое голосование закрыто',await denied(changeBoard,[boardId,'vote',1],'Действие недоступно'))
  const bIds = await one('select gen_random_uuid() product, gen_random_uuid() note')
  await one("select public.add_board_item($1,'shopping','Хлеб','{}',null)",[bIds.product])
  await one("select public.add_board_item($1,'note','Встреча','{}',24)",[bIds.note])
  await one(changeBoard,[bIds.note,'pin',null])
  await asUser(ALYOSHA_USER)
  const readBoard = async () => (await one('select public.family_board() items')).items
  check('важная заметка наверху, другой участник не снимает закрепление',
    (await readBoard())[0].id === bIds.note && await denied(changeBoard,[bIds.note,'unpin',null],'forbidden'))
  await one(changeBoard,[bIds.product,'buy',null])
  check('любой участник отмечает покупку',(await readBoard()).find(i=>i.id===bIds.product).done)
  await one(changeBoard,[bIds.product,'restore',null])
  check('покупку можно вернуть',!(await readBoard()).find(i=>i.id===bIds.product).done)
  await asUser(PAPA_USER)
  await one(changeBoard,[bIds.note,'archive',null])
  check('заметка скрыта после архивации',!(await readBoard()).some(i=>i.id===bIds.note))
  const savings = async () => (await one('select public.family_savings() x')).x
  const makeGoal = "select public.start_family_goal($1,'Кино',10)"
  const moveGoal = 'select public.change_family_goal($1,$2,$3,$4)'
  const goalIds = await one('select gen_random_uuid() a,gen_random_uuid() b')
  const beforeSavings = await savings()
  await one("select public.start_family_goal(gen_random_uuid(),'Дорогая цель',1000000)")
  const expensive = (await savings()).goal
  check('нельзя потратить больше баланса',await denied(moveGoal,[expensive.id,0,'give',beforeSavings.balance+1],'not_enough_coins'))
  await one(moveGoal,[expensive.id,0,'cancel',0])
  await one(makeGoal,[goalIds.a])
  await one(moveGoal,[goalIds.a,0,'give',6])
  check('повтор взноса не списывает монеты',await denied(moveGoal,[goalIds.a,0,'give',6],'изменилась')
    && (await savings()).balance===beforeSavings.balance-6)
  check('нет переплаты и преждевременной выдачи',await denied(moveGoal,[goalIds.a,1,'give',5],'остатка')
    && await denied(moveGoal,[goalIds.a,1,'spend',0],'не собрана'))
  await asUser(ALYOSHA_USER)
  const childSavings = await savings()
  check('ребёнок не создаёт и не отменяет цель, не забирает чужое',
    await denied(makeGoal,[goalIds.b],'forbidden') && await denied(moveGoal,[goalIds.a,1,'cancel',0],'forbidden')
    && await denied(moveGoal,[goalIds.a,1,'take',1],'свой взнос'))
  await one(moveGoal,[goalIds.a,1,'give',4])
  await one(moveGoal,[goalIds.a,2,'take',1])
  check('частичный возврат после сбора',(await savings()).goal.mine===3 && (await savings()).goal.saved===9)
  await asUser(PAPA_USER)
  await one(moveGoal,[goalIds.a,3,'cancel',0])
  check('отмена вернула монеты взрослому',(await savings()).balance===beforeSavings.balance)
  await asUser(ALYOSHA_USER)
  check('отмена вернула монеты ребёнку',(await savings()).balance===childSavings.balance)
  await asUser(PAPA_USER)
  await one(makeGoal,[goalIds.b])
  await one(moveGoal,[goalIds.b,0,'give',10])
  await one(moveGoal,[goalIds.b,1,'spend',0])
  const afterSavings = await savings()
  check('выдача не списывает повторно, история сохранена',!afterSavings.goal && afterSavings.balance===beforeSavings.balance-10
    && afterSavings.history.length===3 && await denied(moveGoal,[goalIds.b,2,'cancel',0],'изменилась'))
  const highlights = (await one('select public.family_highlights() x')).x
  const pulse = async () => (await one('select public.family_pulse() x')).x
  const stats = await pulse()
  check('восемь недель и 60 дней без пропусков',stats.weeks.length===8 && stats.daily.length===60
    && new Set(stats.daily.map(d=>d.day)).size===60 && stats.weeks[0].start===highlights[0].start)
  check('номинация за благодарность, учебные значки других скрыты',
    stats.weeks[0].members[0].mine && stats.weeks[0].members[0].badges.includes('heart')
    && !stats.weeks[0].members.some(m=>m.badges.includes('study')))
  await asUser(ALYOSHA_USER)
  const childPulse = await pulse()
  check('учебный значок у получателя, категории совпадают с графиком',
    childPulse.weeks[0].members[0].badges.includes('study') && childPulse.categories.filter(k=>k.span===7)
      .reduce((n,k)=>n+k.tasks,0)===childPulse.daily.slice(0,7).reduce((n,d)=>n+d.done,0))
  check('две недели, благодарности и личный вклад',highlights.length===2 && highlights[0].thanks>0
    && highlights[0].done>=highlights[0].mine && highlights[0].start>highlights[1].start)
  const mailbox = async () => (await one('select public.my_mail() x')).x
  const prefs = async () => (await one('select public.my_preferences() x')).x
  const setPref = 'select public.save_preference($1,$2)'
  const letters = await one('select gen_random_uuid() a,gen_random_uuid() b')
  const sendMail = "select public.send_letter($1,$2,'sun','Привет!',(public.my_mail()->>'today')::date+$3::int)"
  await one(sendMail,[letters.a,MAMA,0])
  await one(sendMail,[letters.a,MAMA,0])
  await one(sendMail,[letters.b,MAMA,1])
  check('письма без дублей, себе отправлять нельзя',(await mailbox()).letters.length===2
    && await denied(sendMail,[letters.a,ALYOSHA,0],'Недоступный'))
  await one(setPref,['tint','mint'])
  await one(setPref,['home','fox'])
  const starKey = (await mailbox()).today.slice(0,7)+'-01:winter'
  for (const mask of [1,2,1]) await one(setPref,['stars:'+starKey,String(mask)])
  for (let i=0;i<8;i++) await one(setPref,['preset','Шаблон '+i])
  const personal = await prefs()
  check('настройки, объединение звёзд и шесть шаблонов',personal.tint==='mint' && personal.home==='fox'
    && personal.stars[starKey]===3 && personal.presets.length===6 && personal.presets[0]==='Шаблон 7')
  await asUser(PAPA_USER)
  const unpack = 'select public.open_letter($1)'
  check('администратор не читает чужую почту и настройки',!(await mailbox()).letters.length && !(await prefs()).home
    && await denied(unpack,[letters.a],'недоступна') && await denied('select * from public.family_letters',[],'permission denied'))
  await asUser(mamaUser)
  check('тексты закрыты до распаковки, дату обойти нельзя',(await mailbox()).letters.every(l=>l.message===null)
    && (await prefs()).mail===1 && await denied(unpack,[letters.b],'недоступна'))
  await one(unpack,[letters.a])
  await one(unpack,[letters.a])
  check('адресат получает сообщение и счётчик обновлён',(await mailbox()).letters.find(l=>l.id===letters.a).message==='Привет!'
    && (await prefs()).mail===0)
  await asUser(ALYOSHA_USER)
  check('отправитель видит открытие',(await mailbox()).letters.find(l=>l.id===letters.a).opened)
  await db.query('reset role')
  const focusItem = await one("insert into public.assignments(family_id,assignee_id,title) values($1,$2,'Полить цветы') returning id",[FAMILY,ALYOSHA])
  await db.query('set role authenticated')
  const timerSQL = 'select public.change_focus($1,$2,$3,$4) as state'
  const focusOp = async (version, op, seconds=0) => (await one(timerSQL,[version,focusItem.id,op,seconds])).state
  const skinSql = 'select public.save_home_view($1,$2)'
  await one(skinSql,['sea',['bank','priority','tasks']])
  check('нельзя скрыть обязательные блоки',await denied(skinSql,['sea',['bank']],'Проверь вид'))
  const imported = await focusOp(0,'import_paused',200)
  check('перенос паузы и отказ устаревшей команде',imported.timer.paused===200 && imported.revision===1
    && await denied(timerSQL,[0,focusItem.id,'stop',0],'изменился'))
  const hubData=async()=> (await one('select task_hub() data')).data
  check('пауза в центре дел',(await hubData()).tasks.find(x=>x.id===focusItem.id)?.focus==='paused')
  const noteSql='select hub_detail($1,$2,$3) items'
  const step=(await one(noteSql,[focusItem.id,'Шаг','Взять лейку'])).items[0]
  check('отметка шага',(await one(noteSql,[focusItem.id,'toggle',String(step.id)])).items[0].checked)
  check('серии только для администратора',await denied('select hub_series(null,null)',[],'прав'))
  const resumed = await focusOp(1,'resume')
  const held = await focusOp(2,'pause')
  const added = await focusOp(3,'extend',300)
  check('продолжение, пауза и прибавление',resumed.timer.until>resumed.now && held.timer.paused>0
    && added.timer.paused===held.timer.paused+300)
  await asUser(PAPA_USER)
  check('чужой таймер и вид недоступны',!(await one('select public.focus_state() s')).s.timer
    && (await one('select public.home_view() h')).h.backdrop==='default'
    && await denied(timerSQL,[0,focusItem.id,'start',60],'недоступно'))
  await asUser(ALYOSHA_USER)
  check('остановка сохраняет фон и порядок',!(await focusOp(4,'stop')).timer
    && (await one('select public.home_view() h')).h.blocks[0]==='bank')
  await focusOp(5,'start',300)
  await one('select public.complete_assignment($1)',[focusItem.id])
  const clearedFocus = (await one('select public.focus_state() s')).s
  check('после выполнения таймер сбрасывается',!clearedFocus.timer && clearedFocus.revision===7)
  await db.query('reset role')

  // Подмена времени только в тестовой копии функции.
  const winterSql = readFileSync(join(root,'supabase','migrations','0046_winter_adventure.sql'),'utf8')
  async function winterDate(date) {
    await db.query('reset role')
    await db.exec(winterSql.replace('(now() at time zone f.timezone)::date', "date '"+date+"'"))
    await db.query('set role authenticated')
  }
  const winterCall='select public.winter_adventure($1,$2) w'
  const winter=async (item=null)=>(await one(winterCall,[2026,item])).w
  await winterDate('2026-12-13')
  await asUser(PAPA_USER)
  check('нельзя открыть завтра или изменить прошлый сезон',await denied(winterCall,[2026,14],'дату')
    && await denied(winterCall,[2025,1],'дату') && await denied(winterCall,[2026,37],'дату'))
  check('таблица отметок закрыта',await denied('select * from public.winter_marks',[],'permission'))
  for(let n=1;n<=12;n++) await winter(n)
  for(const n of [32,33,34,34]) await winter(n)
  check('один человек не завершит парное дело',(await winter()).team[34].count===1)
  await asUser(ALYOSHA_USER)
  check('одна ёлка на семью',(await winter(1)).opened.length===12 && !(await winter()).team[32].mine)
  await winter(32)
  check('двух заданий мало',!(await winter(33)).cards.length)
  check('открытка за три задания и 12 окошек',(await winter(34)).cards[0]===2027)
  await winterDate('2027-01-01')
  check('в январе открытка сохранена, календарь закрыт',(await winter()).cards[0]===2027
    && await denied(winterCall,[2027,1],'дату'))
  await winterDate('2027-12-31')
  check('новый сезон начинается с пустой ёлки',!(await winter()).opened.length
    && (await one(winterCall,[2027,31])).w.day===31)
  await db.query('reset role')
  const festivalSql=readFileSync(join(root,'supabase','migrations','0047_winter_festival.sql'),'utf8')
  async function festivalDate(date) {
    await db.query('reset role')
    await db.exec(festivalSql.replaceAll('now()', "timestamptz '"+date+" 12:00+00'"))
    await db.query('set role authenticated')
  }
  const festCall='select public.winter_festival($1,$2,$3,$4,$5,$6,$7,$8) f'
  const festArgs=(action='read',day=null,slot=null,rev=null,author=null,msg=null)=>[action,2026,day,slot,rev,author,msg,'snow']
  const fest=async(...args)=>(await one(festCall,festArgs(...args))).f
  await festivalDate('2026-12-13')
  await asUser(ALYOSHA_USER)
  const startTree=await fest()
  check('праздник по времени семьи',startTree.remaining>0 && startTree.december && !startTree.medals.length)
  check('закрытую игрушку нельзя переместить',await denied(festCall,festArgs('move',31,1,0),'открытую'))
  const moved=await fest('move',1,startTree.slots[1],0)
  check('обмен местами сохраняет все игрушки',moved.slots[1]===1 && moved.slots[0]===14 && new Set(moved.slots).size===31)
  check('защита от перезаписи чужого перемещения',await denied(festCall,festArgs('move',2,5,0),'изменилась'))
  check('таблицы закрыты',await denied('select * from public.winter_wishes',[],'permission')
    && await denied('select * from public.winter_layout',[],'permission'))
  const wishArgs=['wish',null,null,null,null,'Хочу коньки']
  check('письмо от ребёнка',(await fest(...wishArgs)).letters[0].wish==='Хочу коньки')
  const replyArgs=['reply',null,null,null,ALYOSHA,'С праздником!']
  check('нет повторной отправки и ответа от ребёнка',await denied(festCall,festArgs(...wishArgs),'уже отправлено')
    && await denied(festCall,festArgs(...replyArgs),'недоступен'))
  await db.query('reset role')
  await db.query("update public.members set role='child' where id=$1",[MAMA])
  await db.query('set role authenticated')
  await asUser(mamaUser)
  check('письма другого ребёнка скрыты',!(await fest()).letters.length)
  await asUser(PAPA_USER)
  check('родитель видит письмо и общую расстановку',(await fest()).letters.length===1 && (await fest()).revision===1)
  await festivalDate('2027-01-01')
  const party=await fest()
  check('в полночь начинается праздник, декабрь закрыт',party.holiday && !party.remaining && party.medals.includes(2027)
    && await denied(festCall,festArgs('move',1,5,1),'открытую'))
  await fest(...replyArgs)
  check('один ответ на письмо',await denied(festCall,festArgs(...replyArgs),'уже есть ответ'))
  await asUser(ALYOSHA_USER)
  check('ребёнок видит поздравление',(await fest()).letters[0].reply==='С праздником!')
  await festivalDate('2027-12-01')
  check('награда и письма сохраняются, ёлка новая',(await fest()).revision===0 && (await fest()).medals.includes(2027)
    && (await fest()).letters[0].year===2026)
  await db.query('reset role')
  await asUser(ALYOSHA_USER)
  await db.query('set role authenticated')
  const roomSQL='select public.fox_house($1,$2,$3,$4,$5,$6,$7,$8) room'
  const roomArgs=(action='read',revision=null,item=null,x=null,y=null,fed=null,treat=null,before=null)=>[action,revision,item,x,y,fed,treat,before]
  const house=async(...args)=>(await one(roomSQL,roomArgs(...args))).room
  const baseRoom=await house()
  check('стартовая мебель и общий счётчик',baseRoom.items[1][0]===22 && baseRoom.fed===(await companion()).fed)
  check('мебель нельзя вынести за пределы комнаты',await denied(roomSQL,roomArgs('move',0,1,0,45),'место'))
  check('нет доступа к закрытой мебели',await denied(roomSQL,roomArgs('move',0,8,50,45),'закрыт'))
  check('прямой доступ закрыт',await denied('select * from public.fox_room',[],'permission')
    && await denied('select * from public.fox_memories',[],'permission'))
  await house('move',0,1,79,64)
  await asUser(PAPA_USER)
  check('домик общий, старая версия отклоняется',(await house()).items[1][0]===79
    && await denied(roomSQL,roomArgs('store',0,1),'изменился'))
  const photo=await house('photo',1)
  check('снимок сохраняется один раз в день',photo.taken && photo.photos.length===1
    && await denied(roomSQL,roomArgs('photo',2),'уже есть'))
  const stored=await house('store',2,1)
  check('мебель убрана, снимок не изменён',!stored.items[1] && stored.photos[0].items[1][0]===79)
  check('листать снимки без дублей',!(await house('read',null,null,null,null,null,null,photo.date)).photos.length)
  check('устаревшее кормление отклонено',await denied(roomSQL,roomArgs('feed',3,null,null,null,baseRoom.fed+1,'bun'),'покормили'))
  check('нельзя выдать неизвестное угощение',await denied(roomSQL,roomArgs('feed',3,null,null,null,baseRoom.fed,'test'),'угощение'))
  const afterFood=await house('feed',3,null,null,null,baseRoom.fed,'apple')
  check('одно кормление из общего запаса',afterFood.fed===baseRoom.fed+1 && afterFood.food===baseRoom.food-1
    && (await companion()).fed===afterFood.fed)
  await db.query('reset role')
  const magicSQL=readFileSync(join(root,'supabase','migrations','0050_companions_holidays.sql'),'utf8')
  async function holidayDate(d){
    await db.query('reset role')
    await db.exec(magicSQL.replace('(now() at time zone tz)::date',"date '"+d+"'"))
    await db.query('set role authenticated')
  }
  await holidayDate('2026-12-13')
  const petSQL='select public.my_familiar($1,$2,$3) p'
  const pick=async (species=null,name=null,rev=null)=>(await one(petSQL,[species,name,rev])).p
  const bookSQL='select public.holiday_book($1,2026,$2,$3,$4,$5) h'
  const book=async (op='read',msg=null,wrap=null,d=null,id=null)=>(await one(bookSQL,[op,msg,wrap,d,id])).h
  await asUser(ALYOSHA_USER)
  const dressSQL='select public.my_wardrobe($1,$2,$3,$4) w'
  const dress=async (kind=null,slot=null,look=null,rev=null)=>(await one(dressSQL,[kind,slot,look,rev])).w
  check('гардероб пуст и закрыт от прямого чтения',(await dress()).revision===0 &&
    await denied('select * from public.member_wardrobes',[],'permission'))
  check('проверка предметов и номера комплекта',
    await denied(dressSQL,['rabbit',1,{hat:'missing'},0],'Неизвестный') &&
    await denied(dressSQL,['rabbit',1,{eyes:['sun']},0],'Неизвестный') &&
    await denied(dressSQL,['rabbit',4,{},0],'Проверь'))
  await dress('cat',1,{eyes:'round'},0)
  await dress('cat',2,{hat:'beret'},1)
  const closet=await dress('owl',3,{back:'wings'},2)
  check('разные комплекты и защита от устаревшей записи',closet.outfits.cat[1].eyes==='round' &&
    closet.worn.cat===2 && closet.worn.owl===3 && await denied(dressSQL,['cat',2,{},1],'изменился'))
  const wardrobeSQL=readFileSync(join(root,'supabase','migrations','0051_wardrobe.sql'),'utf8')
  async function dressMonth(month){
    await db.query('reset role')
    await db.exec(wardrobeSQL.replace('extract(month from now() at time zone f.timezone)',String(month)))
    await db.query('set role authenticated')
    await asUser(ALYOSHA_USER)
  }
  await dressMonth(2)
  check('в феврале колпак закрыт',await denied(dressSQL,['cat',3,{hat:'winter'},3],'не открыт'))
  await dressMonth(12)
  check('колпак получен в декабре',(await dress('cat',3,{hat:'winter'},3)).winter)
  await dressMonth(1)
  check('колпак остаётся после праздника',(await dress('owl',1,{hat:'winter'},4)).winter)
  check('спутник выбирается для профиля',(await pick('cat','Рыжик',0)).species==='cat'
    && await denied(petSQL,['owl','Сова',0],'изменился') && await denied(petSQL,['unknown','Ник',1],'Проверь'))
  check('имена сохраняются при смене',(await pick('owl','Соня',1)).names.cat==='Рыжик')
  await book('join')
  check('детям нельзя проводить жеребьёвку или менять даты',
    await denied(bookSQL,['draw',null,null,null,null],'администратор')
    && await denied(bookSQL,['add','Дата',null,'2026-12-13',null],'администратор'))
  await asUser(PAPA_USER)
  check('у второго профиля отдельный гардероб',(await dress()).revision===0)
  const visitsSQL='select public.living_room($1,$2) r'
  const homeSql='select public.family_home($1,$2,$3,$4) r'
  const sharedSql='select public.shared_home($1,$2,$3,$4,$5) r'
  const readClock=async()=> (await one('select public.shared_home() r')).r
  await db.query('reset role')
  await db.query('select public.home_heartbeat()')
  await db.query('select public.home_heartbeat()')
  await db.query('set role authenticated')
  const firstScene=await readClock()
  const landSql='select public.living_land($1,$2,$3,$4) r'
  const landRead=async()=> (await one('select public.living_land() r')).r
  const initialLand=await landRead()
  check('участок закрыт от подмены, обхода этапов и устаревших команд',
    initialLand.plots.length===3 && await denied('select * from public.family_land',[],'permission') &&
    await denied('select * from public.land_votes',[],'permission') &&
    await denied(landSql,['party',6,0,initialLand.revision],'Недоступное') &&
    await denied(landSql,['plant',0,1,-1],'изменился') &&
    await denied(landSql,['collect',0,0,initialLand.revision],'грядку'))
  await db.query('begin')
  let gardenState=initialLand
  const changeLand=async(a,i,v=0)=>gardenState=(await one(landSql,[a,i,v,gardenState.revision])).r
  for(let i=0;i<3;i++)await changeLand('plant',i,i)
  for(let i=0;i<3;i++)await changeLand('care',0,i)
  check('три грядки растут отдельно, уход ускоряет созревание',gardenState.plots[0].done===7 &&
    gardenState.plots[0].seconds<=1800 && gardenState.plots[1].seconds>3500)
  await db.query('reset role')
  await db.query("update public.family_land set plots=(select jsonb_agg(jsonb_set(v,'{at}','0')) from jsonb_array_elements(plots) v) where family_id=$1",[FAMILY])
  await db.query('set role authenticated')
  const pantry=async()=> (await one('select public.family_home() r')).r.harvest
  const stock=await pantry()
  await changeLand('collect',1)
  check('автоуход завершён, урожай поступил на кухню',gardenState.plots[1]===null &&
    gardenState.plots[2].done===7 && gardenState.plots[2].stage===4 && await pantry()===stock+1)
  await changeLand('party',0)
  check('праздничное событие общее',gardenState.festive===1 && (await readClock()).events[0].plan.nature==='facade')
  await db.query('rollback')
  check('мастерская закрыта от прямого доступа',!!firstScene.events[0].plan.workshop &&
    await denied('select * from public.pet_workshops',[],'permission') &&
    await denied('select * from public.pet_materials',[],'permission'))
  check('память Искры доступна через дом, прямое чтение и список токенов закрыты',
    firstScene.minds[0].needs.length===9 &&
    await denied('select * from public.pet_lives',[],'permission') &&
    await denied('select public.pet_roster($1)',[FAMILY],'permission'))
  await db.query('reset role')
  await db.query("insert into public.home_events values('ffffffff-1111-4111-8111-111111111111',$1,1,1,'walk',0,0)",[firstScene.now+12000])
  await db.query('set role authenticated')
  check('часы дома: летопись и сводка не включают чужую семью',
    (await readClock()).events.length===1 &&
    (await one('select public.home_recap() r')).r.reduce((n,h)=>n+h.total,0)===1)
  const stamp=firstScene.events[0].at
  check('часы дома: фоновая жизнь без зрителя и без дублей',firstScene.events.length===1 &&
    firstScene.now>=stamp && !JSON.stringify(firstScene).includes(FAMILY) &&
    await denied('select public.home_heartbeat()',[],'permission') &&
    await denied('select * from public.home_events',[],'permission'))
  check('часы дома: запрет произвольного текста и неверных мест',
    await denied(sharedSql,[stamp,'bad',1,0,0],'Неверная') &&
    await denied(sharedSql,[stamp,'call',99,0,0],'Неверная'))
  const sentScene=(await one(sharedSql,[stamp,'all',4,0,0])).r.events[0]
  await asUser(ALYOSHA_USER)
  check('часы дома: одно событие на два профиля, конфликт старой версии',
    (await readClock()).events[0].at===sentScene.at && sentScene.place===4 &&
    await denied(sharedSql,[stamp,'all',2,0,0],'изменилась'))
  await asUser(PAPA_USER)
  const layoutSql='select public.home_layout($1,$2,$3) r'
  const layout=async (z,r,c)=>(await one(layoutSql,[z,r,JSON.stringify(c)])).r
  check('планировка: закрытая таблица, границы участка и предметы',
    await denied('select * from public.home_layouts',[],'permission') &&
    await denied(layoutSql,[7,0,'[]'],'планировка') &&
    await denied(layoutSql,[5,0,JSON.stringify(Array(36).fill(0))],'площадь') &&
    await denied(layoutSql,[1,0,'[13,33,0,0]'],'предмет') &&
    await denied(layoutSql,[1,0,'[-1,0,0,0,1,0,0,0]'],'форма') &&
    await denied(layoutSql,[1,0,'[-1,-1,-1,-1]'],'форма') &&
    await denied(layoutSql,[2,0,'[8,0,0,0]'],'предмет') &&
    await denied(layoutSql,[2,0,'[null,0,0,0]'],'предмет'))
  check('планировка: независимые версии, защита от затёртых правок',
    (await layout(1,0,[13,0,0,-1]))[1].revision===1 &&
    (await layout(1,1,[13,0,0,-1]))[1].revision===1 &&
    (await layout(5,0,[7,8,9,10,11,12]))[1].cells[0]===13 &&
    await denied(layoutSql,[1,0,'[]'],'изменилась') &&
    (await layout(1,1,[]))[5].revision===1)
  const atHome=async (...args)=>(await one(homeSql,args)).r
  const sceneCounts=async k=>(await atHome('read',null,null,null)).effects[k]??{todo:0,review:0,finished:0}
  const dishBefore=await sceneCounts('dishes')
  await db.query('reset role')
  const plates=await db.query(`insert into public.assignments(family_id,assignee_id,title,kind,weight,source)
    values($1,$2,'Помыть посуду после завтрака','duty',0,'manual'),
    ($1,$2,'Помыть посуду после ужина','duty',0,'manual') returning id`,[FAMILY,PAPA])
  async function changePlate(status){
    await db.query('reset role')
    await db.query('update public.assignments set status=$1, decided_at=now() where id=$2',[status,plates.rows[0].id])
    await db.query('set role authenticated')
    return sceneCounts('dishes')
  }
  await db.query('set role authenticated')
  check('дом: две порции в мойке, проверка, доработка и отдельная чистая порция',
    (await sceneCounts('dishes')).todo===dishBefore.todo+2 &&
    (await changePlate('submitted')).review===dishBefore.review+1 &&
    (await changePlate('rejected')).todo===dishBefore.todo+2 &&
    (await changePlate('approved')).finished===dishBefore.finished+1 &&
    (await sceneCounts('dishes')).todo===dishBefore.todo+1)
  await asUser(ALYOSHA_USER)
  const privateScene=await sceneCounts('dishes')
  await changePlate('cancelled')
  check('дом: изменение чужого личного дела не раскрывает тип предмета',
    JSON.stringify(privateScene)===JSON.stringify(await sceneCounts('dishes')))
  await asUser(PAPA_USER)
  check('дом: чтение без записи, запрет прямых изменений и подмены рецепта',
    (await atHome('read',null,null,null)).revision===0 &&
    await denied('select * from public.family_homes',[],'permission') &&
    await denied(homeSql,['cook','pie',0,['apple']],'рецепт') &&
    await denied(homeSql,['cook','garden',0,['crop','honey']],'урожай'))
  check('дом: готовка и защита от устаревшей версии',
    (await atHome('cook','cookie',0,['milk','flour','honey'])).dish==='cookie' &&
    await denied(homeSql,['dine',null,0,null],'изменился'))
  await asUser(ALYOSHA_USER)
  check('дом: общий ужин и посадка', (await atHome('dine',null,1,null)).dinners===1 &&
    (await atHome('sow','berry',2,null)).seed==='berry' &&
    (await atHome('water',null,3,null)).seconds>0 &&
    await denied(homeSql,['collect',null,4,null],'растёт'))
  await db.query('reset role')
  await db.query("update public.family_homes set ripe_at=now()-interval '1 second'")
  await db.query('set role authenticated')
  check('дом: созревание, однократный сбор и расход порции на десерт',
    (await atHome('collect',null,4,null)).harvest===1 &&
    await denied(homeSql,['collect',null,5,null],'растёт') &&
    (await atHome('cook','garden',5,['honey','crop'])).harvest===0 &&
    await denied(homeSql,['cook','cookie',6,['milk','flour','honey']],'Сначала'))
  await asUser(PAPA_USER)
  const visit=async (visible=null,revision=null)=>(await one(visitsSQL,[visible,revision])).r
  check('гости скрыты по умолчанию',!(await visit()).guests.length &&
    await denied('select * from public.room_visits',[],'permission'))
  await asUser(ALYOSHA_USER)
  check('разрешение защищено ревизией',(await visit(true,0)).visible &&
    await denied(visitsSQL,[false,0],'изменилась'))
  await asUser(PAPA_USER)
  const visitors=(await visit()).guests
  check('виден только активный зверёк и его наряд',visitors.length===1 && visitors[0].kind==='owl' &&
    visitors[0].look.hat==='winter' && Object.keys(visitors[0]).length===3 && !visitors[0].token.includes(ALYOSHA_USER))
  const bondSQL='select public.room_bonds($1,$2) r', token=visitors[0].token
  await db.query('begin')
  await db.query('reset role')
  await db.query('delete from public.home_events where family_id=$1',[FAMILY])
  await db.query('delete from public.pet_lives where family_id=$1',[FAMILY])
  await db.query('delete from public.pet_workshops where family_id=$1',[FAMILY])
  await db.query('delete from public.family_land where family_id=$1',[FAMILY])
  const creditId=(await one("insert into public.assignments(family_id,title,source,status) values($1,'Приватное дело','manual','approved') returning id",[FAMILY])).id
  for(const status of ['pending','approved'])await db.query('update public.assignments set status=$1 where id=$2',[status,creditId])
  const sampleTime=Date.UTC(2030,0,1,10,0)
  const climate=(await one(`select public.land_sky($1,'Europe/Moscow') ny,
    count(distinct public.land_sky($1::bigint+i*1800000,'UTC')->>'weather') climates
    from generate_series(0,12) i`,[Date.UTC(2029,11,31,21,0)]) )
  check('местная полночь, Новый год и шесть зимних состояний погоды',climate.ny.newyear && climate.ny.year===2030 && Number(climate.climates)===6)
  const addEvent=(at,place,kind,job)=>db.query(
    'insert into public.home_events(family_id,started,place,origin,kind,lead_slot,action) values($1,$2,$3,1,$4,0,$5)',
    [FAMILY,at,place,kind,job])
  await addEvent(sampleTime+1,2,'meet',9)
  await addEvent(sampleTime+60000,1,'routine',0)
  await db.query('set role authenticated')
  const minds=(await readClock()).minds
  const workshop=(await readClock()).events[0].plan.workshop
  check('четыре материала за дело только один раз, без названия и ключей',workshop.bonus===4 &&
    workshop.shifts===0 && Object.keys(workshop).sort().join()==='bonus,scheduled,shifts,working')
  check('питомцы запоминают совместный обед без начисления дружбы',minds.length===2 &&
    minds[0].memories[0].scene===9 && minds[1].memories[0].company &&
    minds[1].needs[1]===98 && minds[1].together[0]===1 && minds[0].together[1]===1 &&
    !JSON.stringify(minds).includes(token) && Object.keys((await visit()).bonds).length===0)
  await db.query('reset role')
  await db.query("update public.pet_lives set needs[2]=21 where family_id=$1 and pet='fox'",[FAMILY])
  await addEvent(sampleTime+120000,1,'routine',0)
  await db.query('set role authenticated')
  const careScene=await readClock()
  check('при низкой сытости готовят суп вдвоём',careScene.events[0].plan.job===9 &&
    careScene.minds[0].reason==='care' && careScene.minds[1].zone===2)
  await db.query('reset role')
  await db.query(`insert into public.home_events(family_id,started,place,origin,kind,lead_slot,action)
    select $1,$2::bigint+i*60000,1,1,'routine',0,0 from generate_series(3,2882) i order by i`,[FAMILY,sampleTime])
  const petStats=await one(`select count(*) filter(where plan->'zones'->0<>plan->'zones'->1) apart,
    count(distinct place) rooms,count(*) filter(where kind='meet') meetings
    from public.home_events where family_id=$1`,[FAMILY])
  await db.query('set role authenticated')
  const days=(await readClock()).minds
  const built=(await readClock()).events[0].plan.workshop
  check('за двое суток 64 смены без ночной работы и четыре материала семьи',built.shifts===64 && built.bonus===4)
  await db.query('reset role')
  const shiftStart=sampleTime+2910*60000
  await addEvent(shiftStart,1,'routine',0)
  await addEvent(shiftStart+20000,14,'all',0)
  await addEvent(shiftStart+120000,1,'routine',0)
  const logWork=async()=> (await one('select plan from public.home_events where family_id=$1 order by started desc limit 1',[FAMILY])).plan.workshop
  check('прерванная смена и ручной показ не добавляют материалы',(await logWork()).shifts===64)
  await db.query('update public.pet_workshops set bonus=191 where family_id=$1',[FAMILY])
  await addEvent(shiftStart+1800000,1,'routine',0)
  check('последняя смена у мельницы',(await logWork()).working===3)
  await addEvent(shiftStart+1860000,1,'routine',0)
  await addEvent(shiftStart+3600000,1,'routine',0)
  const finishedWork=await logWork()
  await db.query('set role authenticated')
  gardenState=await landRead()
  await changeLand('vote',1)
  await changeLand('vote',4)
  check('замена голоса без дублей',gardenState.mine===4 && gardenState.votes[1]===0 && gardenState.votes[4]===1)
  await db.query('reset role')
  const parkStart=shiftStart+86400000+4500000
  await addEvent(parkStart,1,'routine',0)
  check('победитель голосования и смена в парке',(await landRead()).project===4 &&
    (await one('select plan from public.home_events where family_id=$1 and started=$2',[FAMILY,parkStart])).plan.nature==='park')
  await addEvent(parkStart+15000,1,'call',0)
  await addEvent(parkStart+60000,1,'routine',0)
  check('прерванная смена в парке не засчитывается',(await landRead()).points===0)
  await addEvent(parkStart+1800000,1,'routine',0)
  await db.query('update public.family_land set points=15 where family_id=$1',[FAMILY])
  await addEvent(parkStart+1860000,1,'routine',0)
  check('парк сохраняет постройку и открывает новый выбор',(await landRead()).completed[0]===4 && (await landRead()).deadline>0)
  check('четыре проекта готовы, смены закончились',finishedWork.shifts===65 && finishedWork.working===null && !finishedWork.scheduled)
  await db.query('set role authenticated')
  check('двое суток: свои маршруты, встречи, ограниченная память и безопасные показатели',
    petStats.apart>100 && petStats.rooms>=6 && petStats.meetings>2 &&
    days.every(p=>p.memories.length===6 && p.needs.every(x=>x>=20&&x<=100) &&
      p.visits.reduce((a,b)=>a+b,0)===2882) && days[0].together[1]===days[1].together[0])
  await db.query('rollback')
  check('пара получает одно сердце, повтор и подмена закрыты',
    Object.values((await one(bondSQL,[token,'fox'])).r)[0]===1 &&
    Object.values((await one(bondSQL,['fox',token])).r)[0]===1 &&
    await denied(bondSQL,['fox','fake'],'недоступна') &&
    await denied(bondSQL,[token,token],'недоступна') &&
    await denied('select * from public.pet_bonds',[],'permission'))
  await asUser(ALYOSHA_USER)
  await visit(false,1)
  await asUser(PAPA_USER)
  check('отзыв видимости убирает память гостя и запрещает парную команду',
    (await readClock()).minds.length===1 &&
    await denied(sharedSql,[(await readClock()).events[0].at,'meet',2,0,9],'Неверная'))
  check('после отзыва спутник скрыт',!(await visit()).guests.length &&
    !Object.keys((await visit()).bonds).length && await denied(bondSQL,[token,'fox'],'недоступна'))
  check('у второго профиля свой выбор',(await pick()).species==='none')
  check('нельзя тянуть жребий в одиночку',await denied(bookSQL,['draw',null,null,null,null],'два участника'))
  const palCalendar=await book('add','Наша дата',null,'2028-02-29')
  check('ежегодная дата сохраняется и удаляется',palCalendar.dates[0].day==='02-29'
    && !(await book('remove',null,null,null,palCalendar.dates[0].id)).dates.length)
  await book('join')
  await asUser(mamaUser)
  await book('join')
  check('можно выйти до жеребьёвки',!(await book('leave')).joined)
  await book('join')
  await asUser(PAPA_USER)
  const palDraw=await book('draw')
  check('три участника, повтор запрещён',palDraw.count===3 && palDraw.drawn && !!palDraw.target
    && await denied(bookSQL,['draw',null,null,null,null],'состоялась'))
  check('таблицы закрыты',await denied('select * from public.santa_pairs',[],'permission')
    && await denied('select * from public.member_familiars',[],'permission'))
  for(const uid of [PAPA_USER,ALYOSHA_USER,mamaUser]){
    await asUser(uid)
    const gift=await book('send','Сюрприз','mint')
    check('в декабре только свой адресат, текст закрыт',gift.sent && !gift.gifts.length && !!gift.target
      && await denied(bookSQL,['send','Другой','mint',null,null],'уже готов'))
  }
  await db.query('reset role')
  check('никто не дарит себе',(await one('select count(*)=3 and bool_and(giver<>recipient) ok from public.santa_pairs')).ok)
  await holidayDate('2027-01-01')
  const newYear=await book()
  check('1 января один подарок без имени дарителя',newYear.gifts.length===1 && newYear.gifts[0].text==='Сюрприз'
    && !newYear.gifts[0].giver && newYear.year===2026 && await denied(bookSQL,['join',null,null,null,null],'декабре'))
  await holidayDate('2027-12-01')
  const nextHoliday=await book()
  check('новый сезон и архив',!nextHoliday.drawn && !nextHoliday.joined && nextHoliday.gifts.length===1)
  await db.query('reset role')
  const sampleHub=await one("insert into public.assignments(family_id,title,created_by) values($1,'Проверка центра',$2) returning id",[FAMILY,PAPA])
  await db.query('set role authenticated')
  await asUser(ALYOSHA_USER)
  const rev=(await one('select focus_state() s')).s.revision
  const takeNow='select hub_start($1,$2,300)'
  check('конфликт таймера не забирает дело',await denied(takeNow,[sampleHub.id,rev+1],'изменился')
    && (await hubData()).tasks.find(x=>x.id===sampleHub.id)?.in_pool)
  await one(takeNow,[sampleHub.id,rev])
  check('взято и запущено',(await hubData()).tasks.find(x=>x.id===sampleHub.id)?.focus==='working')
  await asUser(mamaUser)
  check('чужая карточка и шаги закрыты',!(await hubData()).tasks.some(x=>x.id===sampleHub.id)
    && await denied(noteSql,[sampleHub.id,'read',null],'недоступна')
    && await denied('select * from task_journal',[],'permission'))
  await asUser(PAPA_USER)
  await one(noteSql,[sampleHub.id,'effect','laundry'])
  const anchor=(await one("select ((now() at time zone timezone)::date+1)::text d from families where id=$1",[FAMILY])).d
  const rule={title:'По кругу',category:'дом',start:anchor,mode:'interval',interval:2,people:[PAPA,ALYOSHA],
    order:'turn',days:[],time:null,approval:'review',duration:10}
  await one('select hub_series(null,$1)',[JSON.stringify(rule)])
  const seriesId=(await hubData()).series.find(x=>x.title===rule.title).id
  const sceneTask=await one("select hub_create(gen_random_uuid(),'Уют','','дом','home','self',$1,null,$2,15,'toys') id",[anchor,PAPA])
  check('эффект задан при создании',(await hubData()).tasks.find(x=>x.id===sceneTask.id)?.home_effect==='toys')
  const planHub=(await one('select family_week($1) data',[anchor])).data.tasks.filter(x=>x.id===seriesId)
  check('прогноз чередует исполнителей',planHub.length===4 && planHub[0].assignee_id===PAPA && planHub[1].assignee_id===ALYOSHA)
  await one('select materialize_daily($1,$2)',[FAMILY,anchor])
  check('материализация совпадает с планом',(await hubData()).tasks.find(x=>x.template_id===seriesId)?.assignee_id===PAPA)
  await one('select hub_series($1,null)',[seriesId])
  check('остановка сохраняет созданное дело',(await hubData()).tasks.some(x=>x.template_id===seriesId))
  const lifeSql='select life_change($1,$2,$3,$4)'
  const lifeAction=async(id,op,rev,data={})=>one(lifeSql,[id,op,rev,JSON.stringify(data)])
  const lifeRead=async()=> (await one('select life_state() d')).d
  const inbox=async()=> (await one('select life_notifications() d')).d.events
  const missionId=crypto.randomUUID(), offerId=crypto.randomUUID()
  const village=async(job=null,version=null)=>(await one('select my_village($1,$2) v',[job,version])).v
  const villageBefore=await village(2,0)
  check('профессия защищена ревизией',villageBefore.job===2 && await denied('select my_village(3,0)',[],'изменилась'))
  await lifeAction(missionId,'create',0,{kind:'mission',title:'Тест уборки',note:'Стол\nСтулья',minutes:15})
  await lifeAction(missionId,'start',0)
  await lifeAction(offerId,'create',0,{kind:'offer',task:sceneTask.id,title:'Тест',target:ALYOSHA})
  check('чужие предложения скрыты',await denied('select * from family_days',[],'permission'))
  await asUser(mamaUser)
  check('приватная передача',!(await lifeRead()).items.some(x=>x.id===offerId)
    && await denied(lifeSql,[offerId,'accept',0,{}],'изменилась'))
  await asUser(ALYOSHA_USER)
  check('приглашение и уведомление о старте',(await inbox()).filter(x=>x.url==='./#/life?tab=mission').length===2)
  await lifeAction(offerId,'accept',0)
  check('передача после согласия',(await hubData()).tasks.some(x=>x.mine&&x.id===sceneTask.id))
  await lifeAction(missionId,'join',1)
  check('личная профессия не раскрыта',(await village()).job===null &&
    await denied('select * from village_jobs',[],'permission'))
  await village(1,0)
  await lifeAction(missionId,'step',2,{index:0})
  check('устаревший шаг запрещён',await denied(lifeSql,[missionId,'step',2,JSON.stringify({index:1})],'изменилась'))
  await asUser(PAPA_USER)
  await lifeAction(missionId,'step',3,{index:1})
  check('общий прогресс',(await lifeRead()).items.find(x=>x.id===missionId).state==='done')
  const star=await village()
  check('звезда за общую миссию и опыт исполнителя',star.stars===villageBefore.stars+1 && star.points[2]===1 && star.recent[0].helpers===2)
  await lifeAction(missionId,'close',4)
  check('архив не дублирует награду',(await village()).stars===star.stars)
  await asUser(ALYOSHA_USER)
  check('опыт второй профессии остаётся при переключении',(await village(0,1)).points[1]===1 && (await village()).points[0]===0)
  check('пуш о звезде ровно один',(await inbox()).filter(x=>x.body.includes('получила звезду')).length===1)
  await one(noteSql,[sceneTask.id,'Комментарий','Закрытый текст'])
  await asUser(PAPA_USER)
  check('комментарий без текста в ленте',(await inbox()).some(x=>x.body==='Новый комментарий к делу'))
  await asUser(mamaUser)
  check('нет сообщения о чужом комментарии',!(await inbox()).some(x=>x.body.includes('Закрытый текст')||x.body==='Новый комментарий к делу'))
  await db.query('reset role')
  check('пуш на устройства участников', (await one("select count(*)>0 ok from family_push_outbox where url='./#/life?tab=mission' and member_id=$1",[ALYOSHA])).ok)
  check('закрытый текст не попал в очередь', (await one("select count(*)=0 ok from family_push_outbox where body like '%Закрытый текст%'")).ok)
  await asUser(PAPA_USER)
  await one("select set_my_family_push_mode('all')")
  await one("select life_brief(true,'08:30',null)")
  const overview="select life_summaries((current_date+time '08:31') at time zone (select timezone from families where id=$1)) n"
  check('личный план однократно',(await one(overview,[FAMILY])).n>0 && (await one(overview,[FAMILY])).n===0)
  const extraDay=await one("insert into public.assignments(family_id,title,created_by) values($1,'Новый план',$2) returning id",[FAMILY,PAPA])
  const distribute='select life_distribute($1)'
  const proposals=[{task:extraDay.id,member:ALYOSHA}]
  check('план откатывается целиком',await denied(distribute,[JSON.stringify([...proposals,...proposals])],'уже взял'))
  await one(distribute,[JSON.stringify(proposals)])
  check('назначено по плану',(await hubData()).tasks.find(x=>x.id===extraDay.id)?.assignee_id===ALYOSHA)
  const quiet="select life_notifications(null,jsonb_build_object('start',(localtime-interval '1 hour')::text,'end',(localtime+interval '1 hour')::text,'own',false))"
  await one(quiet.replaceAll('localtime',"(now() at time zone (select timezone from families where id=$1))::time"),[FAMILY])
  await asUser(ALYOSHA_USER)
  const listId=crypto.randomUUID()
  await lifeAction(listId,'create',0,{kind:'list',title:'Тест тихих часов'})
  check('пуш в тихие часы отложен',(await one("select count(*)>0 ok from family_push_outbox where member_id=$1 and dedupe_key like $2 and next_attempt_at>now() and attempts=0",[PAPA,'life:'+listId+'%'])).ok)
  const previousClock=(await one('select focus_state() d')).d
  if(previousClock.timer)await one(timerSQL,[previousClock.revision,previousClock.timer.id,'stop',0])
  await db.query('delete from family_push_outbox')
  const clockRevision=(await one('select focus_state() d')).d.revision
  for(const [i,op] of ['start','pause','resume','stop'].entries()){
    await one(timerSQL,[clockRevision+i,extraDay.id,op,600])
  }
  const subCount=(await one('select count(*)::int n from push_subscriptions where member_id=$1',[PAPA])).n
  const eventCount=async member=>(await one('select count(*)::int n from family_push_outbox where member_id=$1',[member])).n
  check('таймер даёт четыре отдельных пуша на каждом устройстве другого участника',subCount>0 && await eventCount(PAPA)===4*subCount && await eventCount(ALYOSHA)===0)
  const stepNotice=(await one(noteSql,[extraDay.id,'Шаг','Личное содержание'])).items[0]
  await one(noteSql,[extraDay.id,'toggle',String(stepNotice.id)])
  await one(noteSql,[extraDay.id,'Спасибо','Отличная работа'])
  await one(noteSql,[extraDay.id,'Фото','data:image/jpeg;base64,/9j/AAAA'])
  await one(noteSql,[extraDay.id,'remove',String(stepNotice.id)])
  check('шаг, отметка, спасибо, фото и удаление с отдельной доставкой',await eventCount(PAPA)===9*subCount)
  check('в уведомлениях нет вложений и содержания шагов',(await one("select count(*)=0 ok from family_push_outbox where body like '%base64%' or body like '%Личное содержание%'")).ok)
  await asUser(PAPA_USER)
  const lastEntry=(await inbox())[0]
  const marked=(await one('select life_notifications($1) d',[lastEntry.id])).d
  check('отметка прочтения без нового пуша',marked.seen===lastEntry.id && await eventCount(PAPA)===9*subCount)
  const practiceBefore=(await village()).points[2]
  const practiceTask=await one("insert into public.assignments(family_id,title,assignee_id) values($1,'Опыт профессии',$2) returning id",[FAMILY,PAPA])
  await one("select complete_assignment($1)",[practiceTask.id])
  check('подтверждённое дело даёт очко выбранной профессии',(await village()).points[2]===practiceBefore+1)
  await one("select public.return_assignment($1,'work','approved')",[practiceTask.id])
  check('возврат снимает очко профессии',(await village()).points[2]===practiceBefore)
  const foreignItem=crypto.randomUUID()
  await one("insert into family_days(id,family_id,author,kind,title) select $1,family_id,id,'list','Чужая покупка' from members where login='comparison_outsider'",[foreignItem])
  const mediaBoard=crypto.randomUUID()
  await one("select add_board_item($1,'shopping','Фото на доске','{}',null)",[mediaBoard])
  const photoSql='select shopping_media($1,$2,$3,$4,$5) d'
  const voiceSql='select task_voice($1,$2,$3,$4,$5) d'
  const sampleJPEG=Buffer.from('ffd8ff'+'12'.repeat(60)+'ffd9','hex').toString('base64')
  const sound=Buffer.alloc(32000,42).toString('base64'), requestKey=crypto.randomUUID()
  await db.query('set role authenticated')
  check('нельзя сохранить фото в другой семье',await denied(photoSql,[false,foreignItem,'save',null,sampleJPEG],'недоступен'))
  check('проверяем формат товара',await denied(photoSql,[false,listId,'save',null,sound],'JPEG'))
  await one(photoSql,[false,listId,'save',null,sampleJPEG])
  await one(photoSql,[true,mediaBoard,'save',null,sampleJPEG])
  await asUser(ALYOSHA_USER)
  const version=(await one("select shopping_media(false) d")).d[listId]
  check('семья видит фото покупки',(await one(photoSql,[false,listId,'read',version,null])).d===sampleJPEG)
  check('защита от перезаписи',await denied(photoSql,[false,listId,'save',null,sampleJPEG],'изменилось'))
  const boardVersion=(await one("select shopping_media(true) d")).d[mediaBoard]
  check('изменение фото доски защищено',await denied(photoSql,[true,mediaBoard,'remove',boardVersion,null],'автор'))
  await one(photoSql,[false,listId,'remove',version,null])
  check('после удаления снимок недоступен',await denied(photoSql,[false,listId,'read',version,null],'изменилось'))
  check('короткая запись отклоняется',await denied(voiceSql,[extraDay.id,'send',null,requestKey,'AAAA'],'запись'))
  const voiceArgs=[extraDay.id,'send',null,requestKey,sound]
  await one(voiceSql,voiceArgs)
  await one(voiceSql,voiceArgs)
  const clips=(await one(noteSql,[extraDay.id,'read',null])).items.filter(x=>x.kind==='Голос')
  check('повтор отправки не дублирует запись, в истории только длительность',clips.length===1&&clips[0].body==='1')
  const playArgs=[extraDay.id,'read',clips[0].id,null,null]
  await asUser(mamaUser)
  check('посторонний не получает запись или уведомление',await denied(voiceSql,playArgs,'недоступна')&&!(await inbox()).some(x=>x.body.includes('голосовой')))
  await asUser(PAPA_USER)
  check('автор дела может прослушать запись и получает одно уведомление',(await one(voiceSql,playArgs)).d===sound&&(await inbox()).filter(x=>x.body.includes('голосовой')).length===1)
  const eraseArgs=[extraDay.id,'remove',clips[0].id,null,null]
  check('удаление только своей записи',await denied(voiceSql,eraseArgs,'свою'))
  await asUser(ALYOSHA_USER)
  const handVoice=async target=>{
    const offer=crypto.randomUUID()
    await lifeAction(offer,'create',0,{kind:'offer',task:extraDay.id,title:'Передача',target})
    await asUser(target===MAMA?mamaUser:ALYOSHA_USER)
    await lifeAction(offer,'accept',0)
  }
  await handVoice(MAMA)
  check('новый исполнитель слышит историю',(await one(voiceSql,playArgs)).d===sound)
  await asUser(ALYOSHA_USER)
  check('бывший исполнитель теряет доступ к записи',await denied(voiceSql,playArgs,'недоступна'))
  await asUser(mamaUser)
  await handVoice(ALYOSHA)
  await one(voiceSql,eraseArgs)
  check('удаление аудио',await denied(voiceSql,playArgs,'недоступна'))
  await db.query('reset role')
  check('запись удалена из хранилища и не попала в пуши',(await one("select not exists(select from voice_notes) and not exists(select from family_push_outbox where body like $1 or body like $2) ok",['%'+sound.slice(0,40)+'%','%'+sampleJPEG+'%'])).ok)
  await db.query('set role authenticated')
  const syncSql='select sync_action($1,$2,$3,$4) d'
  const syncArgs=(method,args,key=crypto.randomUUID())=>[ALYOSHA,key,method,JSON.stringify(args)]
  const offlineStep=syncArgs('hub_detail',{p_id:extraDay.id,p_op:'Шаг',p_value:'Автономно'})
  const replay=async args=>(await one(syncSql,args)).d
  const firstStep=await replay(offlineStep)
  check('потерянный ответ не дублирует шаг',(await replay(offlineStep)).entry===firstStep.entry &&
    (await one(noteSql,[extraDay.id,'read',null])).items.filter(x=>x.body==='Автономно').length===1)
  check('другие данные под тем же номером отклонены',await denied(syncSql,syncArgs('hub_detail',{},offlineStep[1]),'использован'))
  await replay(syncArgs('hub_detail',{p_id:extraDay.id,p_op:'toggle',localRef:offlineStep[1],expected:false}))
  check('конфликт шага не меняет отметку',await denied(syncSql,syncArgs('hub_detail',{p_id:extraDay.id,p_op:'toggle',localRef:offlineStep[1],expected:false}),'изменился'))
  const offlineItem=crypto.randomUUID()
  await replay(syncArgs('life_change',{p_id:offlineItem,p_op:'create',p_rev:0,p_data:{kind:'list',title:'Список'}}))
  const offlinePhoto=syncArgs('shopping_media',{p_item:offlineItem,p_board:false,p_op:'save',p_data:sampleJPEG})
  const savedPhoto=await replay(offlinePhoto)
  check('повтор синхронизации фото',(await replay(offlinePhoto)).version===savedPhoto.version)
  await replay(syncArgs('shopping_media',{p_item:offlineItem,p_board:false,p_op:'remove',localRef:offlinePhoto[1]}))
  const offlineVoice=syncArgs('task_voice',{p_task:extraDay.id,p_op:'send',p_data:sound,p_request:crypto.randomUUID()})
  const savedVoice=await replay(offlineVoice)
  check('повтор голосового комментария',(await replay(offlineVoice)).entry===savedVoice.entry)
  await replay(syncArgs('task_voice',{p_task:extraDay.id,p_op:'remove',localRef:offlineVoice[1]}))
  const offlineTask=crypto.randomUUID()
  check('создание задания без сети',await replay(syncArgs('hub_create',{p_id:offlineTask,p_title:'Проверка',p_category:'дом',p_image:'home',p_mode:'self',p_date:(await lifeRead()).day,p_assignee:ALYOSHA,p_duration:5,p_effect:'home'}))===offlineTask)
  const offlineDone=syncArgs('complete_assignment',{p_id:offlineTask})
  const offlineRev=(await one('select focus_state() d')).d.revision
  const clockJob=syncArgs('change_focus',{p_task:offlineTask,p_revision:offlineRev,p_action:'start',localClock:{until:Date.now()-1000}})
  const clockReply=await replay(clockJob)
  check('таймер не запускается заново после поездки',clockReply.timer.until<=clockReply.now && (await replay(clockJob)).revision===offlineRev+1)
  check('конфликт таймера',await denied(syncSql,syncArgs('change_focus',{p_task:offlineTask,p_revision:offlineRev,p_action:'pause',localClock:{paused:15}}),'изменился'))
  check('изменённое задание не закрывается автоматически',await denied(syncSql,syncArgs('complete_assignment',{p_id:offlineTask,expected:{title:'Старое'}}),'изменилось'))
  const firstDone=await replay(offlineDone)
  check('повтор завершения возвращает одну квитанцию',(await replay(offlineDone)).status===firstDone.status)
  check('произвольная команда из очереди запрещена',await denied(syncSql,syncArgs('redeem_reward',{}),'подключения'))
  await asUser(PAPA_USER)
  check('очередь другого профиля отклоняется',await denied(syncSql,offlineDone,'профиль'))
  check('квитанции закрыты',await denied('select * from sync_receipts',[],'permission'))
  await db.query('reset role')
  // ── итог ────────────────────────────────────────────────────────────────
  console.log('')
  if (failed > 0) {
    console.log(`ПРОВАЛЕНО проверок: ${failed}`)
    process.exit(1)
  }
  console.log('Все проверки пройдены.')
} catch (error) {
  console.error('\nОшибка:', error.message)
  if (error.position) console.error('позиция в SQL:', error.position)
  if (error.detail) console.error('детали:', error.detail)
  process.exit(1)
}
