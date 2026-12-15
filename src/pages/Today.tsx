import {TaskHub} from './TaskHub'
import {useSearchParams} from 'react-router-dom'
import {useQuery} from '@tanstack/react-query'
import type {Home} from '../lib/homeWorld'
import { lazy, Suspense, Fragment } from 'react'
import { useHomeView } from '../lib/homeView'
import { usePreferences } from '../lib/preferences'
import { FamilySavings } from '../components/FamilySavings'
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import {
  changeTeamParticipation,
  claimTask,
  completeTask,
  rpc,
  prettyError,
  type CompleteResult,
} from '../lib/api'
import { readMode } from '../components/Appearance'
import { FocusTask } from '../components/FocusTask'
import { Companion } from '../components/Adventure'
import { chooseCampTasks, isSoloAvailable, type TeamAction } from '../lib/campChoices'
import { dayLabel, deadlineHint, timeOf } from '../lib/format'
import { playFeedback, playSound } from '../lib/audio'
import { useAction, useCamp, useCancelPermission, useHelpBoard, useLevelStyle, usePlannedTasks, useRewards, useRouteBallot, useToday, useTogetherTasks } from '../lib/queries'
import type { Profile, Task, TogetherTask } from '../lib/types'
import { Art } from '../components/Art'
import { AwardToast } from '../components/AwardToast'
import { RouteArt, SavingsGoal, MonthRoute } from '../components/Camp'
import { CampDecorPreview, CampDecorScene } from '../components/CampDecorScene'
import { CampReview } from '../components/CampReview'
import { CampTaskChoices } from '../components/CampTaskChoices'
import { RouteVote } from '../components/RouteVote'
import { HelpRequests, RedHelpButton } from '../components/EconomyHelp'
import { orderByDuration, type TaskOrder } from '../lib/taskDuration'
import { ROUTE_THEMES } from '../lib/routeThemes'
import { PersonalTaskForm } from '../components/PersonalTaskForm'
import { TaskArtFor, WorkModeBadge } from '../components/TaskArtwork'
import { TaskRouting } from '../components/TaskRouting'
import { TaskReturnActions } from '../components/TaskReturnActions'
import { TogetherTasks } from '../components/TogetherTasks'
import { Badge, Button, Card, Empty, ProgressBar, SectionTitle, Skeleton } from '../components/ui'

const Landscape = lazy(()=>import('../components/Landscape').then(module=>({default:module.Landscape})))

type Award = { title: string; coins: number; xp: number; key: number }

export default function Today({ expedition = false }: { expedition?: boolean }) {
  const me = useOutletContext<Profile>()
  const [params]=useSearchParams()
  const preferences = usePreferences(me.id)
  const mode = expedition ? 'forest' : preferences.data?.home ?? readMode(me.id)
  const today = useToday()
  const teams = useTogetherTasks()
  const camp = useCamp(me.id)
  const ballot = useRouteBallot(me.id)
  const theme = ballot.data?.current_theme ?? 'winter'
  const style = useLevelStyle(me.id)
  const nextCampStyle = style.data?.catalog.find(reward => reward.kind === 'camp' && reward.xp_required > me.xp_total)
  const prizes = useRewards()
  const planned = usePlannedTasks()
  const canSetReward = useCancelPermission(me.role === 'admin').data === true
  const help = useHelpBoard()
  const complete = useAction<string, CompleteResult>(completeTask)
  const claim = useAction<string, { id: string; status: string; mine: boolean }>(claimTask)
  const changeTeam = useAction(changeTeamParticipation)
  const [flash, setFlash] = useState<string | null>(null)
  const [award, setAward] = useState<Award | null>(null)
  const baseline=useQuery({queryKey:['home-before',me.id],queryFn:()=>rpc<Home>('family_home'),
    gcTime:0,retry:false,refetchOnWindowFocus:false})
  const [homeChanged, setHomeChanged] = useState<{day:string;effects:Home['effects']}|null>(null)
  function rememberHome(){
    setHomeChanged({day:baseline.data?.day??'',effects:baseline.data?.effects})
  }
  const [creating, setCreating] = useState(false)

  const [taskOrder, setTaskOrder] = useState<TaskOrder>('default')
  const tasks = orderByDuration(today.data ?? [], taskOrder)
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
  const teamTasks = orderByDuration(teams.data ?? [], taskOrder)
  const expeditionTeams = teamTasks.filter(task => task.status === 'pending' && (!task.due_date || task.due_date <= me.today))
  const [minutes, setMinutes] = useState(0)
  const choices = chooseCampTasks(tasks, teamTasks, me.id, me.today, minutes)

  const nextThreshold = me.next_level?.threshold ?? me.level.threshold
  const span = Math.max(1, nextThreshold - me.level.threshold)
  const progress = me.xp_total - me.level.threshold

  function jumpTo(id: string) {
    const target = document.getElementById(id)
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'start' })
  }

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
      void today.refetch()
    }
  }

  function submit(task: Task) {
    void run(async () => {
      const result = await complete.mutateAsync(task.id)
      if(result.status==='queued'){say('Выполнение сохранено на устройстве. Награда после синхронизации.');return}
      rememberHome()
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

  async function actOnTeam(task: TogetherTask, action: TeamAction) {
    try {
      const result = await changeTeam.mutateAsync({ id: task.id, action })
      if(result.status==='queued'){say('Сохранено на устройстве');return}
      if (action === 'join') {
        void playFeedback('claim', 'task_claimed', me.login)
        say(`Ты в команде · «${task.title}»`)
      } else if (action === 'leave') {
        void playSound('release')
      } else {
        void playFeedback(result.coins > 0 ? 'award' : 'save', 'task_done', me.login)
        if (result.status === 'approved') rememberHome()
        say(result.status === 'approved' ? `Команда завершила «${task.title}»` : 'Твоя часть готова. Ждём остальных.')
      }
    } catch (error) {
      void teams.refetch()
      throw error
    }
  }

  const home = useHomeView(me.id).data
  const order = !expedition && home?.blocks.length ? home.blocks : null
  const blocks = {
    scene: (
      <div className="camp-scene-slot">
        {expedition ? <>
          <Link to="/today" className="mb-2 inline-flex min-h-11 items-center text-sm text-accent hover:underline">Вернуться на «Сегодня»</Link>
          <CampDecorScene key={theme} profile={me} theme={theme} style={style.data?.selected} />
        </> : (
          <Link to="/expedition" aria-label={`${ROUTE_THEMES[theme].title} · Войти в экспедицию`}
            className="group block rounded-[1.25rem] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-200">
            <RouteArt hero entrance theme={theme} style={style.data?.selected}>
              <CampDecorPreview memberId={me.id} theme={theme} />
            </RouteArt>
          </Link>
        )}
      </div>
    ),
    priority: (
      <div className="camp-priority space-y-3">
        {!expedition && mode !== 'forest' && <div className="day-title">
          <div><p>{dayLabel(me.today)}</p><h1>{mode === 'fox' ? 'Привет, ' + me.display_name + '!' : 'Сегодня'}</h1></div>
          <span>{tasks.filter(t => t.mine && t.status === 'approved').length} выполнено</span>
        </div>}
          {homeChanged && <Link className="inline-flex min-h-11 items-center rounded-xl bg-teal-950 px-3 text-accent" state={{before:homeChanged,viewer:me.id}} to="/den?view=house">Посмотреть, как изменился дом →</Link>}
          {!order && mode === 'fox' && <Companion theme={theme} />}
        <nav className="camp-shortcuts" aria-label="Перейти к списку дел">
          <button onClick={() => jumpTo('my-tasks')}>Мои · {mineOpen.length}</button>
          {needsFix.length > 0 && <button onClick={() => jumpTo('fix-tasks')}>Исправить · {needsFix.length}</button>}
          <button onClick={() => jumpTo('pool-tasks')}>Очередь · {pool.length}</button>
          {!expedition && <button onClick={() => {
            setCreating(true)
            requestAnimationFrame(() => jumpTo('task-lists'))
          }}>+ Дело</button>}
        </nav>
        <div className="grid grid-cols-2 gap-2">
          <FocusTask key={me.id} tasks={tasks.filter(task => isSoloAvailable(task, me.today))} />
          <Link className="flex min-h-11 items-center justify-center rounded-xl bg-white/10 text-sm" to="/calendar">Календарь семьи</Link>
        </div>
        {canSetReward && <CampReview profile={me} />}
        <details className="task-suggestions" open={mode === 'forest'}>
          <summary>Подобрать дело на 5, 15 или 30 минут</summary>
        <CampTaskChoices {...choices} minutes={minutes} onMinutes={setMinutes} profile={me}
          soloState={today.isError ? 'error' : today.isLoading ? 'loading' : 'ready'}
          teamState={teams.isError ? 'error' : teams.isLoading ? 'loading' : 'ready'}
          soloBusy={claim.isPending || complete.isPending}
          teamBusy={changeTeam.isPending} onTake={take} onFinish={submit}
          onTeam={({ task, action }) => void run(() => actOnTeam(task, action))}
          onRetrySolo={() => void today.refetch()} onRetryTeam={() => void teams.refetch()} />
        </details>
        {flash && <div role="status" className="animate-pop rounded-xl border border-accent/40 bg-accent-soft px-3 py-2 text-sm text-accent">{flash}</div>}
      </div>
    ),
    summary: (
      <aside className="camp-summary space-y-3" aria-label="Прогресс лагеря">
      {!order && !expedition && <FamilySavings id={me.id} />}
      {!order && mode !== 'fox' && <Companion theme={theme} />}
      {camp.data?.month ? <MonthRoute theme={theme} month={camp.data.month} /> : (
        <Card className="camp-panel space-y-1">
          <h2 className="font-semibold">Маршрут месяца</h2>
          <p className="text-sm text-mist-300">{camp.isError ? 'Не удалось загрузить маршрут.' : camp.isLoading ? 'Загружаем маршрут…' : 'Готовим маршрут месяца…'}</p>
        </Card>
      )}
      {!expedition && goal && <SavingsGoal key={goal.id} reward={goal} coins={me.coins} period={prizes.data?.periods?.find(item => item.period === goal.period_type)} />}
      {!expedition && <Link to="/rewards" className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">
        {goal ? 'Сменить цель в призах' : camp.data?.goal_id && prizes.isSuccess ? 'Цель недоступна · выбрать другую' : 'Выбрать приз для накопления'}
      </Link>}
      {mode === 'forest' && <RouteVote memberId={me.id} ballot={ballot.data} failed={ballot.isError} />}
      <div className="space-y-1">
        <Link to="/levels" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Моё оформление</Link>
        {nextCampStyle && <p className="text-xs text-mist-300">До «{nextCampStyle.title}» ещё {nextCampStyle.xp_required - me.xp_total} опыта.</p>}
      </div>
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

    ),
    tasks: (
      <div id="task-lists" tabIndex={-1} className="camp-tasks space-y-5 scroll-mt-24">
      {expedition ? <SectionTitle>Дела экспедиции</SectionTitle> : creating ? (
        <PersonalTaskForm profile={me} onClose={() => setCreating(false)} onSaved={(date) => {
          const future = date > me.today
          setCreating(false)
          void playSound(future ? 'plan' : 'add')
          say(future ? `Дело запланировано на ${dayLabel(date)}.` : 'Дело добавлено на сегодня.')
        }} />
      ) : (
        <Button className="w-full" onClick={() => setCreating(true)}>Добавить дело</Button>
      )}

      <label className="block text-sm">
        Порядок дел в списках
        <select className="mt-1 block min-h-11 w-full rounded-lg border border-white/15 bg-ink-950 px-2" value={taskOrder}
          onChange={(event) => setTaskOrder(event.target.value as TaskOrder)}>
          <option value="default">По умолчанию</option>
          <option value="shortest">Сначала самые лёгкие</option>
          <option value="longest">Сначала самые трудоёмкие</option>
        </select>
      </label>

      <TogetherTasks profile={me} canSetReward={canSetReward} tasks={expedition ? expeditionTeams : teamTasks} failed={teams.isError}
        busy={changeTeam.isPending} onAction={actOnTeam} />

      <section id="my-tasks" tabIndex={-1} className="scroll-mt-24">
        <SectionTitle action={<span className="text-xs text-mist-500">{mineOpen.length} у тебя</span>}>
          Мои задачи
        </SectionTitle>

        {today.isLoading && (
          <div className="space-y-2">
            <Skeleton />
            <Skeleton />
          </div>
        )}

        {today.isError && <p role="alert">Не удалось обновить дела. <Button variant="ghost" onClick={() => void today.refetch()}>Повторить</Button></p>}
        {today.isSuccess && mineOpen.length === 0 && needsFix.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/10 px-4 py-8">
            <Art
              src="./art/empty-tasks.webp"
              alt=""
              className="mx-auto mb-3 h-28 w-auto object-contain opacity-90"
            />
            <p className="text-center text-sm text-mist-500">
              {tasks.length === 0
                ? (expedition ? 'На сегодня доступных дел нет.' : 'На сегодня задач нет. Нажми «Добавить дело», чтобы создать своё.')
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
                busy={complete.isPending}
              />
              {help.data?.enabled && task.mine && task.status === 'pending' && !requested.has(task.id) && (
                <RedHelpButton id={task.id} coins={me.coins} vouchers={help.data.vouchers} />
              )}
            </div>
          ))}
        </div>
      </section>

      {!expedition && ((planned.data?.length ?? 0) > 0 || planned.isError) && (
        <section className="space-y-2">
          <SectionTitle>Запланировано</SectionTitle>
          {planned.isError && <Empty>Не удалось загрузить запланированные дела.</Empty>}
          {orderByDuration(planned.data ?? [], taskOrder).map((task) => (
            <Card key={task.id}>
              <div className="flex items-start gap-3">
                <TaskArtFor task={task} />
                <div className="min-w-0 space-y-1">
                  <h3 className="break-words font-medium">{task.title}</h3>
                  <p className="text-xs text-mist-300">
                    {task.duration_minutes != null && String(task.duration_minutes) + ' мин · '}{dayLabel(task.due_date)}{task.due_at && ` · до ${timeOf(task.due_at, me.family.timezone)}`}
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
              <TaskReturnActions task={task} profile={me} onReturned={say} />
            </Card>
          ))}
        </section>
      )}

      {!expedition && delegated.length > 0 && (
        <section className="space-y-2">
          <SectionTitle>Назначенные другим</SectionTitle>
          {delegated.map((task) => <TaskCard key={task.id} task={task} busy={false} />)}
        </section>
      )}

      {needsFix.length > 0 && (
        <section id="fix-tasks" tabIndex={-1} className="space-y-2 scroll-mt-24">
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

      <section id="pool-tasks" tabIndex={-1} className="scroll-mt-24">
        <SectionTitle action={<span className="text-xs text-mist-500">{pool.length} свободно</span>}>
          Общая очередь
        </SectionTitle>

        {today.isSuccess && pool.length === 0 && (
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
        <details>
          <summary className="cursor-pointer py-3 font-semibold">Завершённые · {done.length}</summary>
          <div className="space-y-2">
            {done.map((task) => (
              <TaskCard key={task.id} task={task} busy={false} />
            ))}
          </div>
        </details>
      )}

      {!expedition && cancelled.length > 0 && (
        <section className="space-y-2">
          <SectionTitle>Отменённые</SectionTitle>
          {cancelled.map((task) => <TaskCard key={task.id} task={task} busy={false} />)}
        </section>
      )}

      {help.data?.enabled && <HelpRequests profile={me} requests={help.data.requests} />}
      </div>
    ),
    pet: <Companion theme={theme}/>,
    bank: <FamilySavings id={me.id}/>,
  }
  if(!expedition && params.get('view')!=='game') return <>
    <TaskHub key={me.id} me={me} fallback={tasks} take={take} finish={submit} busy={claim.isPending||complete.isPending}
      review={canSetReward} flash={flash} say={say}
      team={<TogetherTasks profile={me} canSetReward={canSetReward} tasks={teamTasks} failed={teams.isError} busy={changeTeam.isPending} onAction={actOnTeam}/>}
      teamCount={teamTasks.filter(t=>t.status==='pending').length}
      help={help.data?.enabled && <HelpRequests profile={me} requests={help.data.requests}/>}
      helpCount={help.data?.requests.length??0}
      request={t=>help.data?.enabled && t.mine && !requested.has(t.id) && <RedHelpButton id={t.id} coins={me.coins} vouchers={help.data.vouchers}/>}
      changed={homeChanged && <Link className="block rounded-xl bg-teal-950 p-3 text-accent" state={{before:homeChanged,viewer:me.id}} to="/den?view=house">Посмотреть, как изменился дом →</Link>}
      choices={<CampTaskChoices {...choices} minutes={minutes} onMinutes={setMinutes} profile={me}
        soloState={today.isError?'error':today.isLoading?'loading':'ready'} teamState={teams.isError?'error':teams.isLoading?'loading':'ready'}
        soloBusy={claim.isPending||complete.isPending} teamBusy={changeTeam.isPending} onTake={take} onFinish={submit}
        onTeam={({task,action})=>void run(()=>actOnTeam(task,action))}
        onRetrySolo={()=>void today.refetch()} onRetryTeam={()=>void teams.refetch()}/>}/>
    <AwardToast award={award}/>
  </>
  return (
    <div className={order?'home-custom':'camp-layout'} data-home={mode}>
      {!expedition && home?.backdrop && home.backdrop!=='default' &&
        <Suspense fallback={null}><div className="home-scenery"><Landscape name={home.backdrop}/></div></Suspense>}
      {(order ?? (['scene','priority','summary','tasks'] as const)).map(key=><Fragment key={key}>{blocks[key]}</Fragment>)}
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
  busy,
}: {
  task: Task
  onComplete?: () => void
  onClaim?: () => void
  busy: boolean
}) {
  const isDuty = task.kind === 'duty' || task.weight === 0
  const hint = task.status === 'pending' && !task.keep_all_day ? deadlineHint(task.due_at) : null
  const profile = useOutletContext<Profile>()

  return (
    <Card className={task.status === 'pending' || task.status === 'rejected' ? 'p-3.5' : 'p-3.5 opacity-70'}>
      <div className="flex items-start gap-3">
        <TaskArtFor task={task} />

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
            {task.duration_minutes != null && <span>· {task.duration_minutes} мин</span>}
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
            </>
          )}
        </div>
      </div>
      <TaskRouting task={task} profile={profile} />
      <TaskReturnActions task={task} profile={profile} />
    </Card>
  )
}
