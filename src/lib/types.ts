export type Role = 'admin' | 'child'

export type TaskStatus = 'pending' | 'submitted' | 'approved' | 'rejected' | 'missed' | 'skipped' | 'cancelled'

export type PersonalWorkMode = 'self' | 'help' | 'together'
export type TaskImage = 'home' | 'dishes' | 'cooking' | 'cleaning' | 'laundry' | 'trash' | 'pet' | 'book' | 'garden' | 'family' | 'paper' | 'yard' | 'shop'

type PersonalTaskDetails = {
  description?: string | null
  task_image?: TaskImage | null
  personal_work_mode?: PersonalWorkMode | null
}

export type TaskRoute = {
  id: string
  title: string
  description?: string | null
  due_date: string | null
  due_at: string | null
  duration_minutes?: number | null
  assignee_id?: string | null
  assignee_name?: string | null
  can_edit?: boolean
  fixed_day?: boolean
}

export type TaskAssignee = { id: string; name: string }
export type TaskRouteUpdate = {
  id: string
  title: string
  category: string
  image: TaskImage | null
  duration: number | null
  description: string
  date: string | null
  time: string | null
  assignee: string | null
}

export type NewPersonalTask = {
  effect?: string
  id: string
  title: string
  description: string
  category: string
  image: TaskImage
  mode: 'self' | 'together'
  date: string
  time: string | null
  assignee: string | null
  duration: number
}

export type PlannedTask = PersonalTaskDetails & TaskRoute & {
  due_date: string
  due_at: string | null
  status: 'pending' | 'cancelled'
  cancellation_reason: string | null
}

export type TogetherTask = TaskRoute & {
  category: string
  task_image: TaskImage | null
  weight: number
  status: 'pending' | 'approved' | 'cancelled'
  participants: { id: string; name: string; finished: boolean }[]
  cancellation_reason: string | null
}

export type Profile = {
  id: string
  display_name: string
  emoji: string
  color: string
  avatar_url: string | null
  role: Role
  login: string
  birth_date: string | null
  age: number | null
  coins: number
  xp_total: number
  level: { idx: number; name: string; threshold: number }
  next_level: { idx: number; name: string; threshold: number } | null
  streak: number
  streak_best: number
  streak_freezes: number
  badges: number
  open_tasks: number
  today: string
  family: { id: string; name: string; timezone: string; coin_name: string }
}

export type Task = PersonalTaskDetails & TaskRoute & {
  id: string
  title: string
  category: string
  kind: 'duty' | 'quest'
  weight: number
  approval: 'auto' | 'review'
  status: TaskStatus
  due_at: string | null
  due_date: string | null
  coins_awarded: number
  xp_awarded: number
  source: string
  submitted_at: string | null
  decided_at: string | null
  cancellation_reason?: string | null
  review_reason?: string | null
  overdue: boolean
  keep_all_day?: boolean
  /** Задача лежит в общей очереди: исполнителя ещё нет. */
  in_pool: boolean
  /** Задача закреплена за мной. */
  mine: boolean
}

export type LoginMember = {
  login: string
  display_name: string
  emoji: string
  color: string
  avatar_url: string | null
  role: Role
}

export type FeedItem = {
  id: number
  kind: string
  payload: Record<string, unknown>
  created_at: string
  actor_name: string | null
  actor_login?: string | null
  actor_emoji: string | null
  actor_color: string | null
  actor_avatar_url: string | null
  subject_name: string | null
  reactions: { emoji: string; member: string }[]
}

export type Reward = {
  id: string
  title: string
  description: string | null
  tier: 'micro' | 'medium' | 'global'
  price_coins: number
  stock: number | null
  illustration?: RewardIllustration
  period_type?: RewardPeriod | null
}

export type RewardIllustration = 'chest' | 'film' | 'gamepad' | 'plate' | 'book' | 'ticket' | 'board'
  | 'day_off' | 'pc_evening' | 'task_waiver' | 'helping' | 'meal' | 'treat' | 'school_day'
  | 'barbecue' | 'restaurant' | 'toy' | 'spa' | 'adult_drink' | 'kazan' | 'water_park'
export type RewardPeriod = 'week' | 'month' | 'quarter' | 'year'
export type RewardSpecial = 'waiver' | 'help' | 'adult' | 'school'
export type RewardEditor = Reward & { active: boolean; special?: RewardSpecial | null; audience_member?: string | null }
export type RewardPeriodProgress = {
  period: RewardPeriod
  start: string
  end: string
  planned: number
  done: number
  ratio: number
  personal_days: number
  required_days: number
  half_days: number
  waiting: number
  previous_period: boolean
  used: boolean
  eligible: boolean
}
export type CampMonth = {
  start: string
  end: string
  done: number
  waiting: number
  target: number
  personal_days: number
  personal_target: number
}
export type Camp = { goal_id: string | null; month: CampMonth }
export type PeriodPrizeProposal = {
  title: string
  description: string | null
  period_type: RewardPeriod
  illustration: RewardIllustration
}
export type PeriodPrizeProposalRow = PeriodPrizeProposal & {
  id: string
  author: string
  status: 'pending' | 'approved' | 'rejected'
}
export type AdminRewardsBundle = {
  catalog: RewardEditor[]
  pending: { id: string; title: string; display_name: string; coins_spent: number; reward_special?: RewardSpecial | null }[]
}

export type GiftGoal = 'level' | 'perfect_month' | 'perfect_year'
export type GiftAction = 'approved' | 'rejected' | 'claim' | 'deliver'
export type GiftProposal = {
  recipient_id: string
  title: string
  description: string
  illustration: RewardIllustration
  goal: GiftGoal
  level_idx: number | null
  period_start: string | null
}
export type AchievementGift = Omit<GiftProposal, 'description'> & {
  id: string
  description: string | null
  proposer_id: string
  proposer_name: string
  recipient_name: string
  status: 'pending' | 'approved' | 'rejected' | 'claimed' | 'delivered'
  ready: boolean
}
export type GiftBoard = {
  members: { id: string; display_name: string }[]
  gifts: AchievementGift[]
}

export type Redemption = {
  can_gift?: boolean
  gift_direction?: 'in' | 'out' | null
  gift_name?: string | null
  id: string
  status: 'pending' | 'approved' | 'rejected' | 'delivered'
  coins_spent: number
  created_at: string
  title: string
  illustration?: RewardIllustration
  period_type?: RewardPeriod | null
  period_start?: string | null
  reward_special?: RewardSpecial | null
  used_at?: string | null
}

export type RewardsBundle = {
  rewards: Reward[]
  redemptions: Redemption[]
  periods?: RewardPeriodProgress[]
  starts_on?: string | null
}

export type HelpRequest = {
  assignment_id: string
  requester_id: string
  helper_id: string | null
  title: string
  reason: string
  status: 'open' | 'accepted' | 'closed' | 'refunded'
  task_status: TaskStatus
  requester_name: string
  helper_name: string | null
  charged: number
  balance_before: number | null
  balance_after: number | null
  uses_voucher: boolean
}
export type HelpBoard = {
  enabled: boolean
  vouchers: number
  waivers: number
  requests: HelpRequest[]
  day?: { planned: number; done: number; waiting: number }
}

export type EconomyDailyRule = {
  id: string
  title: string
  due_time: string | null
  economy_daily: boolean
  base_weight: number
  duration_minutes: number | null
  approval: 'auto' | 'review'
  assignee_id: string | null
  active: boolean
}
export type EconomySchedule = { starts_on: string | null; rules: EconomyDailyRule[] }

export type LevelRow = { idx: number; name: string; xp_threshold: number; reward_label?: string | null }

export type Achievement = {
  code: string
  title: string
  description: string | null
  hidden: boolean
  icon: string
  rule?: { n?: number }
}

export type MemberAchievement = {
  code: string
  progress: number
  unlocked_at: string | null
}

export type LedgerRow = {
  id: number
  coins: number
  xp: number
  kind: string
  note: string | null
  created_at: string
}

export type AdminMember = {
  id: string
  login: string
  display_name: string
  emoji: string
  color: string
  avatar_url: string | null
  role: Role
  birth_date: string | null
  age: number | null
  coins: number
  xp_total: number
  has_account: boolean
}

export type AdminTaskRow = PersonalTaskDetails & {
  duration_minutes?: number | null
  id: string
  title: string
  category: string
  weight: number
  status: TaskStatus
  due_at: string | null
  due_date?: string | null
  approval: 'auto' | 'review'
  /** null — задачу ещё никто не взял (общая очередь). */
  assignee_name: string | null
  assignee_emoji: string
  in_pool: boolean
  coins_awarded?: number
  has_waiver?: boolean
}

export type AdminQueue = {
  date: string
  submitted: AdminTaskRow[]
  today: AdminTaskRow[]
  members: AdminMember[]
}

export type TaskCancellation = {
  assignment_id: string
  member_id: string | null
  title: string
  reason: string
  coins_awarded: number
  coins_reversed: number
  balance_after: number | null
  participant_adjustments?: { name: string; awarded: number; reversed: number; balance_after: number }[]
  created_at: string
}

export type NewTemplate = {
  title: string
  category: string
  duration_minutes: number
  recurrence: 'none' | 'daily' | 'weekly' | 'monthly'
  weekdays: number[] | null
  due_time: string | null
  approval: 'auto' | 'review'
  assignee_id: string
}
