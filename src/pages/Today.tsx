import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import {
  claimTask,
  completeTask,
  prettyError,
  releaseTask,
  type CompleteResult,
} from '../lib/api'
import { categoryEmoji } from '../lib/categories'
import { dayLabel, deadlineHint, timeOf } from '../lib/format'
import { playFeedback, playSound } from '../lib/audio'
import { useAction, useCamp, useCancelPermission, useHelpBoard, useLevelStyle, usePlannedTasks, useRewards, useRouteBallot, useToday } from '../lib/queries'
import type { Profile, Task } from '../lib/types'
import { Art } from '../components/Art'
import { AwardToast } from '../components/AwardToast'
import { RouteArt, SavingsGoal, WeekRoute } from '../components/Camp'
import { CampReview } from '../components/CampReview'
import { RouteVote } from '../components/RouteVote'
import { HelpRequests, RedHelpButton } from '../components/EconomyHelp'
import { PersonalTaskForm } from '../components/PersonalTaskForm'
import { TaskArtwork, WorkModeBadge } from '../components/TaskArtwork'
import { TaskRouting } from '../components/TaskRouting'
import { TogetherTasks } from '../components/TogetherTasks'
import { Badge, Button, Card, Empty, ProgressBar, SectionTitle, Skeleton } from '../components/ui'

type Award = { title: string; coins: number; xp: number; key: number }

export default function Today() {
  const me = useOutletContext<Profile>()
  const today = useToday()
  const camp = useCamp(me.id)
  const ballot = useRouteBallot(me.id)
  const style = useLevelStyle(me.id)
  const prizes = useRewards()
  const planned = usePlannedTasks()
  const canSetReward = useCancelPermission(me.role === 'admin').data === true
  const help = useHelpBoard()
  const complete = useAction<string, CompleteResult>(completeTask)
  const claim = useAction<string, { id: string; status: string; mine: boolean }>(claimTask)
  const release = useAction<string, { id: string; status: string; pool: boolean }>(releaseTask)
  const [flash, setFlash] = useState<string | null>(null)
  const [award, setAward] = useState<Award | null>(null)
  const [creating, setCreating] = useState(false)

  const tasks = today.data ?? []
  const mineOpen = tasks.filter(
    (t) => t.mine && (t.status === 'pending' || t.status === 'submitted'),
  )
  const pool = tasks.filter((t) => t.in_pool)
  const done = tasks.filter((t) => !t.in_pool && (t.status === 'approved' || t.status === 'missed'))
  const needsFix = tasks.filter((t) => t.mine && t.status === 'rejected')
  const delegated = tasks.filter((t) => !t.mine && !t.in_pool && ['pending', 'submitted', 'rejected'].includes(t.status))
  const cancelled = tasks.filter((t) => t.status === 'cancelled')
  const requested = new Set(help.data?.requests.filter((item) => item.requester_id === me.id).map((item) => item.assignment_id))
  const daily = help.data?.enabled ? help.data.day : undefined
  const goal = prizes.data?.rewards.find(reward => reward.id === camp.data?.goal_id)
  const priority = [...needsFix, ...mineOpen.filter(task => task.status === 'pending'), ...pool][0]

  const nextThreshold = me.next_level?.threshold ?? me.level.threshold
  const span = Math.max(1, nextThreshold - me.level.threshold)
  const progress = me.xp_total - me.level.threshold

  function say(text: string, ms = 3400) {
    setFlash(text)
    window.setTimeout(() => setFlash(null), ms)
  }

  function showAward(task: Task, result: CompleteResult) {
    setAward({ title: task.title, coins: result.coins, xp: result.xp, key: Date.now() })
    window.setTimeout(() => setAward(null), 2300)
    if (result.coins > 0) void playFeedback('award', 'task_done', me.login)
    else void playFeedback('save', 'task_done', me.login)
  }

  async function run(action: () => Promise<unknown>, ok?: string) {
    try {
      await action()
      if (ok) say(ok)
    } catch (e) {
      say(prettyError(e), 4500)
    }
  }

  function submit(task: Task) {
    void run(async () => {
      const result = await complete.mutateAsync(task.id)
      if (result.status === 'approved') {
        showAward(task, result)
      } else {
        void playFeedback('submit', 'task_done', me.login)
        say(`«${task.title}» отправлено на проверку`)
      }
    })
  }

  function take(task: Task) {
    void run(async () => {
      await claim.mutateAsync(task.id)
      void playFeedback('claim', 'task_claimed', me.login)
      say(`Взял «${task.title}»`)
    })
  }

  return (
    <div className="camp-layout">
      <div className="camp-scene-slot"><RouteArt hero theme={ballot.data?.current_theme ?? 'winter'} style={style.data?.selected} /></div>
      <div className="camp-priority space-y-3">
        {canSetReward && <CampReview profile={me} />}
        <Card className="camp-panel space-y-3">
          <h2 className="font-semibold">Ближайшее дело</h2>
          {priority ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words font-medium">{priority.title}</p>
                <p className="text-xs text-mist-300">{priority.status === 'rejected' ? 'Нужно исправить' : priority.in_pool ? 'Из общей очереди' : 'У тебя в работе'}</p>
              </div>
              <Button disabled={claim.isPending || complete.isPending} onClick={() => priority.in_pool ? take(priority) : submit(priority)}>
                {priority.in_pool ? 'Взять дело' : 'Выполнил'}
              </Button>
            </div>
          ) : (
            <p className="text-sm text-mist-300">{today.isError ? 'Не удалось загрузить дела.' : today.isLoading ? 'Загружаем дела…' : 'Можно отдохнуть или выбрать совместное дело ниже.'}</p>
          )}
        </Card>
        {flash && <div role="status" className="animate-pop rounded-xl border border-accent/40 bg-accent-soft px-3 py-2 text-sm text-accent">{flash}</div>}
      </div>
      <aside className="camp-summary space-y-3" aria-label="Прогресс лагеря">
      {camp.data?.week ? <WeekRoute week={camp.data.week} /> : (
        <Card className="camp-panel space-y-1">
          <h2 className="font-semibold">Маршрут недели</h2>
          <p className="text-sm text-mist-300">{camp.isError ? 'Не удалось загрузить маршрут.' : camp.isLoading ? 'Загружаем маршрут…' : 'Маршрут появится с первой полной игровой недели.'}</p>
        </Card>
      )}
      {goal && <SavingsGoal key={goal.id} reward={goal} coins={me.coins} period={prizes.data?.periods?.find(item => item.period === goal.period_type)} />}
      <Link to="/rewards" className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">
        {goal ? 'Сменить цель в призах' : camp.data?.goal_id && prizes.isSuccess ? 'Цель недоступна · выбрать другую' : 'Выбрать приз для накопления'}
      </Link>
      <RouteVote memberId={me.id} ballot={ballot.data} failed={ballot.isError} />
      <Link to="/levels" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Моё оформление</Link>
      <Link to="/family" className="inline-block text-sm text-accent underline">Сравнение семьи</Link>
      <Card className="anim-fade-up anim-glow">
        <div className="mb-2 flex items-baseline justify-between">
          <span className="text-sm text-mist-500">
            {me.level.name} · {me.level.idx} уровень
          </span>
          <span className="text-xs text-mist-500">
            {me.next_level
              ? `до «${me.next_level.name}» ${nextThreshold - me.xp_total} опыта`
              : 'максимум'}
          </span>
        </div>
        <ProgressBar value={progress} max={span} />
        <div className="mt-3 flex justify-between text-xs text-mist-500">
          <span>{me.xp_total} опыта</span>
          <span>
            {me.coins} 🪙 · <span className={me.streak > 1 ? 'anim-flame inline-block' : ''}>🔥 {me.streak}</span> · 🏅 {me.badges}
          </span>
        </div>
      </Card>

      {daily && daily.planned > 0 && (
        <Card className="space-y-1">
          <h2 className="font-semibold">Семейный план дня</h2>
          <p className="text-sm text-mist-300">Выполнено {daily.done} из {daily.planned} дел. Дневной бонус за личный вклад: 50% — +2, 80% — +4, 100% — +6.</p>
          {daily.waiting > 0 && <p className="text-sm text-mist-300">На проверке: {daily.waiting}</p>}
        </Card>
      )}
      </aside>

      <div className="camp-tasks space-y-5">
      {creating ? (
        <PersonalTaskForm profile={me} canSetReward={canSetReward} onClose={() => setCreating(false)} onSaved={(date) => {
          const future = date > me.today
          setCreating(false)
          void playSound(future ? 'plan' : 'add')
          say(future ? `Дело запланировано на ${dayLabel(date)}.` : 'Дело добавлено на сегодня.')
        }} />
      ) : (
        <Button className="w-full" onClick={() => setCreating(true)}>Добавить дело</Button>
      )}

      <TogetherTasks profile={me} canSetReward={canSetReward} />

      <section>
        <SectionTitle action={<span className="text-xs text-mist-500">{mineOpen.length} у тебя</span>}>
          Мои задачи
        </SectionTitle>

        {today.isLoading && (
          <div className="space-y-2">
            <Skeleton />
            <Skeleton />
          </div>
        )}

        {!today.isLoading && mineOpen.length === 0 && needsFix.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/10 px-4 py-8">
            <Art
              src="./art/empty-tasks.webp"
              alt=""
              className="mx-auto mb-3 h-28 w-auto object-contain opacity-90"
            />
            <p className="text-center text-sm text-mist-500">
              {tasks.length === 0
                ? 'На сегодня задач нет. Нажми «Добавить дело», чтобы создать своё.'
                : pool.length > 0
                  ? 'Пока ничего не взято. Выбери задачу из общей очереди ниже — кто первый взял, тот и выполняет.'
                  : 'Все дела на сегодня сделаны.'}
            </p>
          </div>
        )}

        <div className="space-y-2">
          {mineOpen.map((task, index) => (
            <div
              key={task.id}
              className="anim-fade-up"
              style={{ animationDelay: `${index * 45}ms` }}
            >
              <TaskCard
                task={task}
                onComplete={() => submit(task)}
                onRelease={task.personal_work_mode ? undefined : () => void run(async () => {
                  await release.mutateAsync(task.id)
                  void playSound('release')
                }, `«${task.title}» вернулась в общую очередь`)}
                busy={complete.isPending || release.isPending}
              />
              {help.data?.enabled && task.mine && task.status === 'pending' && !requested.has(task.id) && (
                <RedHelpButton id={task.id} coins={me.coins} vouchers={help.data.vouchers} />
              )}
            </div>
          ))}
        </div>
      </section>

      {((planned.data?.length ?? 0) > 0 || planned.isError) && (
        <section className="space-y-2">
          <SectionTitle>Запланировано</SectionTitle>
          {planned.isError && <Empty>Не удалось загрузить запланированные дела.</Empty>}
          {planned.data?.map((task) => (
            <Card key={task.id}>
              <div className="flex items-start gap-3">
                {task.task_image && <TaskArtwork image={task.task_image} />}
                <div className="min-w-0 space-y-1">
                  <h3 className="break-words font-medium">{task.title}</h3>
                  <p className="text-xs text-mist-300">
                    {dayLabel(task.due_date)}{task.due_at && ` · до ${timeOf(task.due_at, me.family.timezone)}`}
                    {task.assignee_name && task.assignee_id !== me.id && ` · ${task.assignee_name}`}
                  </p>
                  {task.description && <p className="whitespace-pre-wrap break-words text-sm text-mist-300">{task.description}</p>}
                  {task.personal_work_mode && <WorkModeBadge mode={task.personal_work_mode} />}
                  {task.status === 'cancelled' && (
                    <p className="break-words text-sm text-mist-300">Отменено{task.cancellation_reason && ` — ${task.cancellation_reason}`}</p>
                  )}
                </div>
              </div>
              <TaskRouting task={task} profile={me} />
            </Card>
          ))}
        </section>
      )}

      {delegated.length > 0 && (
        <section className="space-y-2">
          <SectionTitle>Назначенные другим</SectionTitle>
          {delegated.map((task) => <TaskCard key={task.id} task={task} busy={false} />)}
        </section>
      )}

      {needsFix.length > 0 && (
        <section className="space-y-2">
          <SectionTitle>Нужно исправить</SectionTitle>
          {needsFix.map((task) => (
            <div key={task.id}>
              <TaskCard task={task} onComplete={() => submit(task)} busy={complete.isPending} />
              {help.data?.enabled && task.mine && !requested.has(task.id) && (
                <RedHelpButton id={task.id} coins={me.coins} vouchers={help.data.vouchers} />
              )}
            </div>
          ))}
        </section>
      )}

      <section>
        <SectionTitle action={<span className="text-xs text-mist-500">{pool.length} свободно</span>}>
          Общая очередь
        </SectionTitle>

        {!today.isLoading && pool.length === 0 && (
          <Empty>Свободных задач нет — всё разобрали.</Empty>
        )}

        <div className="space-y-2">
          {pool.map((task, index) => (
            <div
              key={task.id}
              className="anim-fade-up"
              style={{ animationDelay: `${index * 45}ms` }}
            >
              <TaskCard
                task={task}
                onClaim={() => take(task)}
                busy={claim.isPending}
              />
            </div>
          ))}
        </div>
      </section>

      {done.length > 0 && (
        <section>
          <SectionTitle>Завершённые</SectionTitle>
          <div className="space-y-2">
            {done.map((task) => (
              <TaskCard key={task.id} task={task} busy={false} />
            ))}
          </div>
        </section>
      )}

      {cancelled.length > 0 && (
        <section className="space-y-2">
          <SectionTitle>Отменённые</SectionTitle>
          {cancelled.map((task) => <TaskCard key={task.id} task={task} busy={false} />)}
        </section>
      )}

      {help.data?.enabled && <HelpRequests profile={me} requests={help.data.requests} />}
      </div>
      <AwardToast award={award} />
    </div>
  )
}

const STATUS_LABEL: Record<string, string> = {
  submitted: 'на проверке',
  approved: 'закрыто',
  rejected: 'возвращено',
  missed: 'срок истёк',
  skipped: 'пропущено',
  cancelled: 'отменено',
}

function TaskCard({
  task,
  onComplete,
  onClaim,
  onRelease,
  busy,
}: {
  task: Task
  onComplete?: () => void
  onClaim?: () => void
  onRelease?: () => void
  busy: boolean
}) {
  const isDuty = task.kind === 'duty' || task.weight === 0
  const hint = task.status === 'pending' && !task.keep_all_day ? deadlineHint(task.due_at) : null
  const profile = useOutletContext<Profile>()

  return (
    <Card className={task.status === 'pending' || task.status === 'rejected' ? 'p-3.5' : 'p-3.5 opacity-70'}>
      <div className="flex items-start gap-3">
        {task.task_image ? <TaskArtwork image={task.task_image} /> : <span className="mt-0.5 text-xl">{categoryEmoji(task.category)}</span>}

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="min-w-0 break-words font-medium">{task.title}</h3>
            {task.personal_work_mode ? (
              <WorkModeBadge mode={task.personal_work_mode} />
            ) : isDuty ? (
              <Badge tone="muted">долг</Badge>
            ) : (
              <span className="shrink-0 text-sm font-semibold text-accent">{task.weight} 🪙</span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mist-500">
            <span>{task.category}</span>
            {task.due_at && <span>· {task.keep_all_day ? 'ориентир' : 'до'} {timeOf(task.due_at, profile.family.timezone)}</span>}
            {task.keep_all_day && task.status === 'pending' && <span>· доступно весь день</span>}
            {!task.mine && task.assignee_name && <span>· {task.assignee_name}</span>}
            {hint && <span>· {hint}</span>}
            {task.in_pool && <span>· в очереди</span>}
            {task.status !== 'pending' && (
              <span className="text-mist-300">· {STATUS_LABEL[task.status] ?? task.status}</span>
            )}
            {task.status === 'approved' && task.coins_awarded > 0 && (
              <span className="text-emerald-300">+{task.coins_awarded} 🪙</span>
            )}
          </div>
          {task.description && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-mist-300">{task.description}</p>}
          {task.personal_work_mode === 'self' && task.weight === 0 && (
            <p className="mt-2 text-xs text-mist-300">
              Личное дело · без монет и опыта{task.status === 'submitted' ? ' · ждёт проверки Папы' : ''}
            </p>
          )}
          {task.personal_work_mode && task.weight > 0 && (
            <p className="mt-2 text-sm text-accent">Оценка дела · {task.weight} 🪙</p>
          )}
          {task.status === 'cancelled' && task.cancellation_reason && (
            <p className="mt-2 break-words text-sm text-mist-300">Причина отмены — {task.cancellation_reason}</p>
          )}
          {task.status === 'rejected' && task.review_reason && (
            <p className="mt-2 break-words text-sm text-mist-300">{task.review_reason}</p>
          )}

          {task.status === 'pending' && onClaim && (
            <Button className="mt-2.5 w-full" onClick={onClaim} disabled={busy}>
              Взять
            </Button>
          )}

          {(task.status === 'pending' || task.status === 'rejected') && onComplete && (
            <>
              <Button
                className="mt-2.5 w-full"
                variant={isDuty ? 'soft' : 'primary'}
                onClick={onComplete}
                disabled={busy}
              >
                {task.status === 'rejected' ? 'Отправить повторно' : task.approval === 'review' ? 'Сделал — на проверку' : 'Выполнил'}
              </Button>
              {task.status === 'pending' && onRelease && (
                <button
                  type="button"
                  onClick={onRelease}
                  className="mt-1.5 w-full text-center text-xs text-mist-500 hover:text-mist-300"
                >
                  Отказаться и вернуть в очередь
                </button>
              )}
            </>
          )}
        </div>
      </div>
      <TaskRouting task={task} profile={profile} />
    </Card>
  )
}
