import { createVerificationClient, supabase } from './supabase'
import type {
  Achievement,
  AdminQueue,
  AdminRewardsBundle,
  AdminTaskRow,
  FeedItem,
  EconomyDailyRule,
  EconomySchedule,
  GiftAction,
  GiftBoard,
  GiftProposal,
  HelpBoard,
  LedgerRow,
  LevelRow,
  LoginMember,
  MemberAchievement,
  NewPersonalTask,
  NewTemplate,
  PlannedTask,
  Profile,
  PeriodPrizeProposal,
  PeriodPrizeProposalRow,
  RewardEditor,
  RewardsBundle,
  Task,
  TaskAssignee,
  TaskCancellation,
  TaskRouteUpdate,
  TogetherTask,
} from './types'

/** Псевдо-домен для входа: Supabase Auth требует email, а семье нужен логин. */
const LOGIN_DOMAIN = 'family.local'

const ERROR_TEXT: [string, string][] = [
  ['invalid_task_duration', 'Укажи длительность от 1 до 480 минут'],
  ['invalid_school_grade', 'Проверь оценку, предмет и дату'],
  ['grade_recipient_not_found', 'Профиль Алёши в семье не найден'],
  ['camp_decor_spot_taken', 'Это место уже занято. Выбери другое.'],
  ['camp_decor_not_owned', 'Изменить положение предмета может его владелец.'],
  ['camp_decor_not_enough_xp', 'До этого предмета ещё нужно набрать опыт в этом месяце.'],
  ['camp_decor_month_changed', 'Начался новый месяц. Проверь обновлённый список наград.'],
  ['camp_decor_claim_earlier', 'Сначала забери предыдущий экземпляр этого предмета.'],
  ['camp_decor_not_found', 'Этот предмет сейчас недоступен.'],
  ['camp_decor_bad_spot', 'Выбери другое место на картинке.'],
  ['task_reward_required', 'Награда за дело должна быть не меньше 1 монеты'],
  ['task_reward_owner_only', 'Награду за дело может менять только Папа'],
  ['submitted_task_assignee_locked', 'Дело уже на проверке. Сначала верни его на доработку для смены исполнителя'],
  ['completed_task_reward_locked', 'Дело уже закрыто. Можно изменить название, описание, категорию и картинку'],
  ['invalid_reminder_title', 'Напиши, о чём напомнить'],
  ['invalid_reminder_time', 'Выбери дату и время в будущем'],
  ['too_many_reminders', 'Сначала заверши или удали одно из 100 напоминаний'],
  ['reminder_not_found', 'Напоминание не найдено'],
  ['gift_prize_unavailable', 'Этот приз сейчас нельзя передать'],
  ['invalid_coin_amount', 'Укажи целое число монет от одной'],
  ['gift_request_conflict', 'Параметры подарка изменились. Выбери сумму ещё раз'],
  ['invalid_wish', 'Пожелание должно содержать от 1 до 300 символов'],
  ['invalid_recipient', 'Получатель не найден'],
  ['invite_not_found', 'Код не подошёл — спроси актуальный у родителя'],
  ['invite_used', 'Этот код уже использован'],
  ['invite_expired', 'Срок действия кода истёк'],
  ['not_member', 'Нет профиля в этой семье'],
  ['forbidden', 'Недостаточно прав'],
  ['not_pending', 'Задача уже не в работе'],
  ['not_awaiting', 'Задача не ждёт решения'],
  ['task_return_changed', 'Дело уже изменилось. Обнови список и проверь его статус.'],
  ['task_return_team_active', 'В этом деле есть другие участники. Вернуть всё дело может Папа, а ты можешь выйти из команды.'],
  ['not_submitted', 'Задача не отправлена на проверку'],
  ['review_reason_too_long', 'Комментарий должен быть не длиннее 500 символов'],
  ['assignment_not_found', 'Задача не найдена'],
  ['cancellation_reason_required', 'Укажи причину отмены длиной до 500 символов'],
  ['already_closed', 'Задача уже закрыта'],
  ['already_taken', 'Задачу уже кто-то взял'],
  ['not_enough_coins', 'Не хватает монет'],
  ['out_of_stock', 'Этот приз закончился'],
  ['reward_not_found', 'Приз не найден'],
  ['bad_reward_details', 'Проверь название, описание, цену, остаток и иллюстрацию приза'],
  ['bad_gift_recipient', 'Выбери другого участника своей семьи'],
  ['bad_gift_goal', 'Проверь уровень или период для подарка'],
  ['gift_not_ready', 'Подарок станет доступен после выполнения условия и одобрения'],
  ['bad_gift_state', 'Действие недоступно. Обнови список призов'],
  ['reward_period_used', 'Ты уже выбрал приз за этот период'],
  ['reward_period_locked', 'Условия периода ещё не выполнены'],
  ['reward_period_required', 'Этот приз из прежнего каталога'],
  ['bad_daily_rule', 'Проверь название, время, монеты и исполнителя'],
  ['bad_help_reason', 'Опиши, какая помощь нужна, до 500 символов'],
  ['help_already_open', 'По этому делу уже был запрос помощи. Незакрытый запрос сначала нужно закрыть'],
  ['help_unavailable', 'Запрос помощи уже обработан или задача закрыта'],
  ['voucher_unavailable', 'Нет доступного месячного права для этого действия'],
  ['task_future', 'Дело можно выполнить в запланированный день'],
  ['invalid_personal_task', 'Проверь название, дату, метку и иллюстрацию дела'],
  ['personal_task_past_date', 'Выбери сегодня или будущую дату'],
  ['personal_task_conflict', 'Дело уже сохранено. Проверь список своих дел'],
  ['personal_task_private', 'Личное дело остаётся в твоём списке'],
  ['invalid_task_assignee', 'Выбери исполнителя из своей семьи'],
  ['template_task_date', 'Дату повторяющегося дела меняют в расписании. Здесь можно изменить время'],
  ['team_join_first', 'Сначала присоединись к делу'],
  ['team_part_already_done', 'Участие уже отмечено как завершённое'],
  ['team_reward_owner_only', 'Награду за совместное дело задаёт Папа'],
  ['team_reward_locked', 'Награду нельзя менять после завершения первой части'],
  ['team_date_locked', 'Дату нельзя менять после завершения первой части'],
  ['team_uses_participation', 'К совместному делу можно присоединиться'],
  ['account_not_active', 'Участник ещё не активировал учётную запись'],
  ['password_reset_unavailable', 'Сброс пароля временно недоступен. Попробуй ещё раз'],
  ['invalid_new_password', 'Введи пароль от 6 символов без превышения допустимой длины'],
  ['password_policy_rejected', 'Supabase отклонил пароль. Выбери другой'],
  ['session_required', 'Войди в игру ещё раз'],
  ['login_required', 'Нужен логин латиницей'],
  ['bad_role', 'Неизвестная роль'],
  ['Invalid login credentials', 'Неверный логин или код'],
  ['User already registered', 'Такой логин уже занят'],
  ['Password should be at least', 'Код слишком короткий — минимум 6 символов'],
  ['Database error saving new user', 'Код не подошёл или уже использован'],
  ['duplicate key value', 'Такой логин уже существует'],
  ['Failed to fetch', 'Нет связи с сервером — проверь интернет'],
  ['Load failed', 'Не удалось связаться с сервером. Проверь интернет и повтори попытку.'],
  [
    'Invalid path specified in request URL',
    'Адрес проекта в переменных сборки неверный: нужен только https://xxxx.supabase.co, без /rest/v1',
  ],
  [
    'No API key found',
    'Не задан ключ проекта: добавь переменную VITE_SUPABASE_ANON_KEY со значением anon public',
  ],
  [
    'Invalid API key',
    'Ключ проекта не подошёл: скопируй anon public из Project Settings → API (не service_role)',
  ],
  ['Email not confirmed', 'Включено подтверждение почты: выключи Confirm email в Supabase'],
  ['email_confirmation_required', 'Выключи Confirm email в Supabase → Authentication → Email'],
]

export function prettyError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  for (const [needle, text] of ERROR_TEXT) {
    if (raw.includes(needle)) return text
  }
  return raw
}

export function emailFor(login: string): string {
  return `${login.trim().toLowerCase()}@${LOGIN_DOMAIN}`
}

export async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(prettyError(error.message))
  return data as T
}

function ensure<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(prettyError(result.error.message))
  return result.data
}

// ───────────────────────────── авторизация ─────────────────────────────────

export async function signIn(login: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({
    email: emailFor(login),
    password,
  })
  if (error) throw new Error(prettyError(error.message))
}

export async function changeMyPassword(current: string, next: string): Promise<void> {
  const { data: signedIn, error } = await supabase.auth.getUser()
  if (error || !signedIn.user?.email) throw new Error('Войди в игру ещё раз')
  const verification = createVerificationClient()
  const verified = await verification.auth.signInWithPassword({ email: signedIn.user.email, password: current })
  if (verified.error || !verified.data.session) {
    const wrongPassword = verified.error?.code === 'invalid_credentials'
      || /invalid login credentials/i.test(verified.error?.message ?? '')
    throw new Error(wrongPassword ? 'Текущий пароль не подошёл'
      : prettyError(verified.error?.message ?? 'Не удалось проверить текущий пароль'))
  }
  let transferred = false
  try {
    const updated = await verification.auth.updateUser({ password: next, current_password: current })
    if (updated.error) throw new Error(prettyError(updated.error.message))
    const session = verified.data.session
    const restored = await supabase.auth.setSession({
      access_token: session.access_token, refresh_token: session.refresh_token,
    }).catch(() => null)
    transferred = restored !== null && !restored.error
    if (!transferred) await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined)
  } finally {
    if (!transferred) await verification.auth.signOut({ scope: 'local' }).catch(() => undefined)
  }
}

export async function issueMemberPassword(memberId: string, password?: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{ password?: string }>('reset-member-password', {
    body: { member_id: memberId, password },
  })
  if (error) {
    const response = error.context
    const result = response instanceof Response ? await response.json().catch(() => null) : null
    throw new Error(prettyError(result?.error ?? 'password_reset_unavailable'))
  }
  if (!data?.password) throw new Error(prettyError('password_reset_unavailable'))
  if (password !== undefined && data.password !== password) {
    throw new Error('Введённый пароль не совпал с выданным. Обнови страницу и повтори.')
  }
  return data.password
}

export async function signUpWithInvite(input: {
  invite: string
  login: string
  password: string
  displayName?: string
}): Promise<void> {
  const login = input.login.trim().toLowerCase()
  const { data, error } = await supabase.auth.signUp({
    email: emailFor(login),
    password: input.password,
    options: {
      data: {
        invite: input.invite.trim().toUpperCase(),
        login,
        display_name: (input.displayName ?? '').trim(),
      },
    },
  })
  if (error) throw new Error(prettyError(error.message))
  if (!data.session) {
    throw new Error(
      'Аккаунт создан, но вход не выполнен. Выключи «Confirm email» в Supabase: Authentication → Sign In / Providers → Email.',
    )
  }
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut()
}

// ───────────────────────────── данные ──────────────────────────────────────

export const loginMembers = () => rpc<LoginMember[]>('login_members')
export const myProfile = () => rpc<Profile | null>('my_profile')
export const myToday = (date: string | null) => rpc<Task[]>('my_today', { p_date: date })
export const myPlannedTasks = () => rpc<PlannedTask[]>('my_planned_tasks')
export const myTogetherTasks = () => rpc<TogetherTask[]>('my_together_tasks')
export const familyTaskAssignees = () => rpc<TaskAssignee[]>('family_task_assignees')
export const adminPersonalHelp = () => rpc<AdminTaskRow[]>('admin_personal_help')
export async function createPersonalTask(task: NewPersonalTask): Promise<string> {
  const args = {
    ...(task.effect ? {p_effect: task.effect} : {}),
    p_id: task.id,
    p_title: task.title,
    p_description: task.description,
    p_category: task.category,
    p_image: task.image,
    p_mode: task.mode,
    p_date: task.date,
    p_time: task.time,
    p_assignee: task.assignee,
    p_duration: task.duration,
  }
  const method = task.effect ? 'hub_create' : 'create_timed_family_task'
  const first = await supabase.rpc(method, args)
  // При потере ответа сервер мог уже сохранить дело. Повтор с тем же p_id вернёт его ID.
  const result = first.status === 0 ? await supabase.rpc(method, args) : first
  if (result.status === 0) {
    throw new Error('Сохранение не подтверждено. Проверь связь и нажми кнопку ещё раз.')
  }
  return ensure(result) as string
}
export const editFamilyTask = (task: TaskRouteUpdate) => rpc<null>('update_timed_task_details', {
  p_title: task.title, p_category: task.category, p_image: task.image,
  p_id: task.id, p_description: task.description, p_date: task.date, p_time: task.time,
  p_assignee: task.assignee, p_duration: task.duration,
})
export const changeTeamParticipation = (input: { id: string; action: 'join' | 'finish' | 'leave' }) =>
  rpc<CompleteResult>('change_team_participation', { p_id: input.id, p_action: input.action })
export const setTogetherDuration = (input: { id: string; duration: number }) =>
  rpc<null>('set_together_duration', { p_id: input.id, p_duration: input.duration })
export const recordAlyoshaGrade = (grade: { value: number; day: string; subject: string; work: string }) =>
  rpc<{ recorded: boolean; coins: number; xp: number }>('record_alyosha_grade', {
    p_grade: grade.value, p_day: grade.day, p_subject: grade.subject, p_work: grade.work,
  })
export const familyFeed = (limit = 40) => rpc<FeedItem[]>('family_feed', { p_limit: limit })
export const adminQueue = () => rpc<AdminQueue>('admin_queue')
export const adminTasksOn = (date: string | null) =>
  rpc<AdminTaskRow[]>('admin_tasks_on', { p_date: date })
export const rewardsBundle = () => rpc<RewardsBundle>('my_rewards')
export const adminRewards = () => rpc<AdminRewardsBundle>('admin_rewards')
export const deliverRedemption = (id: string) => rpc<null>('deliver_redemption', { p_id: id })
export const saveReward = (reward: RewardEditor & { updateStock: boolean }) => rpc<string>('save_period_reward', {
  p_id: reward.id || null,
  p_title: reward.title,
  p_description: reward.description,
  p_tier: reward.tier,
  p_price: reward.price_coins,
  p_stock: reward.stock,
  p_active: reward.active,
  p_illustration: reward.illustration ?? 'chest',
  p_update_stock: reward.updateStock,
  p_period: reward.period_type ?? null,
  p_special: reward.special ?? null,
  p_audience: reward.audience_member ?? null,
})
export const periodPrizeProposals = () => rpc<PeriodPrizeProposalRow[]>('period_reward_proposal_board')
export const proposePeriodPrize = (proposal: PeriodPrizeProposal) => rpc<string>('propose_period_reward', {
  p_title: proposal.title, p_description: proposal.description,
  p_period: proposal.period_type, p_illustration: proposal.illustration,
})
export const decidePeriodPrize = (input: { id: string; approve: boolean }) =>
  rpc<string | null>('decide_period_reward', { p_id: input.id, p_approve: input.approve })
export const getEconomySchedule = () => rpc<EconomySchedule>('admin_daily_economy')
export const saveEconomyRule = (item: EconomyDailyRule) => rpc<null>('save_timed_daily_rule', {
  p_id: item.id, p_title: item.title, p_due: item.due_time || null, p_duration: item.duration_minutes,
  p_approval: item.approval, p_assignee: item.assignee_id, p_active: item.active,
})
export const getHelpBoard = () => rpc<HelpBoard>('economy_help_board')
export const requestHelp = (input: { id: string; reason: string; voucher: boolean }) =>
  rpc<null>('request_economy_help', { p_assignment: input.id, p_reason: input.reason, p_use_voucher: input.voucher })
export const acceptHelp = (id: string) => rpc<number>('accept_economy_help', { p_assignment: id })
export const closeHelp = (input: { id: string; refund: boolean }) =>
  rpc<null>('close_economy_help', { p_assignment: input.id, p_refund: input.refund })
export const applyEconomyWaiver = (id: string) => rpc<null>('apply_economy_waiver', { p_assignment: id })
export const settleDailyBonus = () => rpc<number>('settle_my_economy_bonus')
export const achievementGiftBoard = () => rpc<GiftBoard>('achievement_gift_board')
export const proposeAchievementGift = (gift: GiftProposal) => rpc<string>('propose_achievement_gift', {
  p_recipient: gift.recipient_id,
  p_title: gift.title,
  p_description: gift.description,
  p_illustration: gift.illustration,
  p_goal: gift.goal,
  p_level: gift.level_idx,
  p_period: gift.period_start,
})
export const actOnAchievementGift = (input: { id: string; action: GiftAction }) =>
  rpc<string>('act_on_achievement_gift', { p_id: input.id, p_action: input.action })

export type CompleteResult = { id: string; status: string; coins: number; xp: number }

export const completeTask = (id: string) => rpc<CompleteResult>('complete_assignment', { p_id: id })
export const claimTask = (id: string) =>
  rpc<{ id: string; status: string; mine: boolean }>('claim_assignment', { p_id: id })
export const releaseTask = (id: string) =>
  rpc<{ id: string; status: string; pool: boolean }>('release_assignment', { p_id: id })
export const approveTask = (id: string) => rpc<CompleteResult>('approve_assignment', { p_id: id })
export const rejectTask = (id: string, reason: string | null) =>
  rpc<{ id: string; status: string }>('reject_assignment', { p_id: id, p_reason: reason })
export const mayCancelTasks = () => rpc<boolean>('can_cancel_tasks')
export const cancelTask = (input: { id: string; reason: string }) =>
  rpc<TaskCancellation>('cancel_assignment', { p_id: input.id, p_reason: input.reason })
export const taskCancellations = async (): Promise<TaskCancellation[]> =>
  ensure(
    await supabase.from('assignment_cancellations')
      .select('assignment_id, member_id, title, reason, coins_awarded, coins_reversed, balance_after, participant_adjustments, created_at')
      .order('created_at', { ascending: false })
      .limit(50),
  ) ?? []
export const redeemReward = (id: string) => rpc<{ redemption_id: string; coins_spent: number }>('redeem_reward', { p_reward_id: id })
export const materializeToday = () => rpc<number>('materialize_daily', { p_family: null, p_date: null })
export const createInvite = (memberId: string) => rpc<string>('create_invite', { p_member: memberId })
export const createMember = (input: {
  displayName: string
  role: 'admin' | 'child'
  login: string
  birthDate: string | null
}) =>
  rpc<{ member_id: string; login: string; code: string }>('create_member', {
    p_display_name: input.displayName,
    p_role: input.role,
    p_login: input.login,
    p_birth_date: input.birthDate,
  })

export const levels = async (): Promise<LevelRow[]> => {
  const data = ensure(await supabase.from('levels').select('idx, name, xp_threshold, reward_label').order('idx'))
  return (data ?? []) as LevelRow[]
}

export const achievementsFor = async (memberId: string): Promise<{
  all: Achievement[]
  mine: MemberAchievement[]
}> => {
  const [all, mine] = await Promise.all([
    supabase.from('achievements').select('code, title, description, hidden, icon, rule'),
    supabase.from('member_achievements').select('code, progress, unlocked_at').eq('member_id', memberId),
  ])
  return {
    all: ensure(all) as Achievement[],
    mine: ensure(mine) as MemberAchievement[],
  }
}

export const ledgerFor = async (memberId: string, limit = 25): Promise<LedgerRow[]> =>
  ensure(
    await supabase
      .from('ledger')
      .select('id, coins, xp, kind, note, created_at')
      .eq('member_id', memberId)
      .order('created_at', { ascending: false })
      .limit(limit),
  ) as LedgerRow[]

export const addTemplate = (template: NewTemplate) => rpc<null>('create_timed_template', {
  p_title: template.title, p_category: template.category, p_recurrence: template.recurrence,
  p_weekdays: template.weekdays, p_due: template.due_time, p_approval: template.approval,
  p_assignee: template.assignee_id, p_duration: template.duration_minutes,
})

export const setBirthDate = async (memberId: string, birthDate: string | null): Promise<void> => {
  ensure(await supabase.from('members').update({ birth_date: birthDate }).eq('id', memberId))
}

export const addReaction = async (feedId: number, memberId: string, emoji: string): Promise<void> => {
  ensure(await supabase.from('reactions').insert({ feed_id: feedId, member_id: memberId, emoji }))
}

export const removeReaction = async (feedId: number, memberId: string, emoji: string): Promise<void> => {
  ensure(
    await supabase
      .from('reactions')
      .delete()
      .eq('feed_id', feedId)
      .eq('member_id', memberId)
      .eq('emoji', emoji),
  )
}

export const createOneoffAssignment = (input: {
  title: string
  assigneeId: string
  duration: number
  category: string
  dueAt: string | null
  approval: 'auto' | 'review'
}) =>
  rpc<string>('create_timed_assignment', {
    p_title: input.title,
    p_assignee: input.assigneeId,
    p_duration: input.duration,
    p_category: input.category,
    p_due_at: input.dueAt,
    p_approval: input.approval,
  })
