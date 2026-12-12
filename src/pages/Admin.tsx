import { TaskDurationField } from '../components/TaskDurationField'
import { MAX_TASK_MINUTES } from '../lib/taskDuration'
import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  addTemplate,
  applyEconomyWaiver,
  approveTask,
  cancelTask,
  createInvite,
  createMember,
  createOneoffAssignment,
  materializeToday,
  prettyError,
  rejectTask,
  setBirthDate,
  type CompleteResult,
} from '../lib/api'
import { CATEGORIES } from '../lib/categories'
import { playFeedback, playSound } from '../lib/audio'
import { dayLabel, timeOf } from '../lib/format'
import { useAction, useAdminPersonalHelp, useAdminQueue, useAdminTasksOn, useCancellationHistory, useCancelPermission } from '../lib/queries'
import type { AdminMember, AdminTaskRow, Profile, TaskCancellation } from '../lib/types'
import { Button, Card, Empty, SectionTitle, Spinner } from '../components/ui'
import { StatusBadge } from './Progress'
import AdminRewards from './AdminRewards'
import AdminDailySchedule from './AdminDailySchedule'
import { HelpHistory } from '../components/EconomyHelp'
import { TaskArtFor, WorkModeBadge } from '../components/TaskArtwork'
import { TaskRouting } from '../components/TaskRouting'
import { TaskReturnActions } from '../components/TaskReturnActions'
import { IssuePassword } from '../components/PasswordSettings'

const inputCls =
  'w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-[15px] outline-none focus:border-accent'

type Tab = 'queue' | 'tasks' | 'family' | 'history' | 'rewards' | 'schedule' | 'help'

export default function Admin() {
  const me = useOutletContext<Profile>()
  const isAdmin = me.role === 'admin'
  const queue = useAdminQueue(isAdmin)
  const [tab, setTab] = useState<Tab>('queue')
  const [flash, setFlash] = useState<string | null>(null)
  const [date, setDate] = useState<string | null>(null)
  const [returning, setReturning] = useState<{ id: string; reason: string } | null>(null)
  const canCancel = useCancelPermission(isAdmin).data === true
  const personalHelp = useAdminPersonalHelp(canCancel)
  const tasks = useAdminTasksOn(date, isAdmin && tab === 'tasks')
  const history = useCancellationHistory(canCancel && tab === 'history')

  const approve = useAction<string, CompleteResult>(approveTask)
  const reject = useAction<{ id: string; reason: string }, { id: string; status: string }>(
    ({ id, reason }) => rejectTask(id, reason),
  )
  const cancel = useAction<{ id: string; reason: string }, TaskCancellation>(cancelTask)
  const waive = useAction<string, null>(applyEconomyWaiver)
  const materialize = useAction<void, number>(() => materializeToday())

  if (!isAdmin) {
    return <Empty>Раздел доступен родителям.</Empty>
  }

  const say = (text: string) => {
    setFlash(text)
    window.setTimeout(() => setFlash(null), 4000)
  }

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn()
      if (ok) say(ok)
    } catch (e) {
      say(prettyError(e))
    }
  }

  const data = queue.data
  const taskList = tasks.data ?? (date === null ? data?.today : undefined)
  const tabs: [Tab, string][] = [['queue', 'Одобрение'], ['tasks', 'Задачи'], ['schedule', 'Ежедневные'], ['family', 'Семья'], ['rewards', 'Призы']]
  if (canCancel) tabs.push(['help', personalHelp.data?.length ? `Помощь · ${personalHelp.data.length}` : 'Помощь'], ['history', 'История'])

  async function cancelAndReport(id: string, reason: string) {
    const result = await cancel.mutateAsync({ id, reason })
    say(
      result.balance_after === null
        ? result.coins_reversed > 0 ? `Задача отменена. Списано монет: ${result.coins_reversed}` : 'Задача отменена'
        : `Задача отменена. Списано монет: ${result.coins_reversed}. Остаток: ${result.balance_after}`,
    )
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Управление семьёй</h1>
      {data && <div className="admin-overview">
        <button onClick={() => setTab('queue')}><strong>{data.submitted.length}</strong>На проверке</button>
        <button onClick={() => { setDate(null); setTab('tasks') }}><strong>{data.today.filter(task => task.in_pool && task.status === 'pending').length}</strong>Свободно сегодня</button>
      </div>}
      {queue.isError && <Button onClick={() => void queue.refetch()}>Повторить загрузку</Button>}
      <div className="flex flex-wrap gap-1.5">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={
              'flex-1 rounded-xl px-3 py-2 text-sm transition-colors ' +
              (tab === key ? 'bg-accent text-ink-950 font-semibold' : 'bg-white/5 text-mist-300')
            }
          >
            {label}
          </button>
        ))}
      </div>

      {flash && (
        <div className="animate-pop rounded-xl border border-accent/40 bg-accent-soft px-3 py-2 text-sm text-accent">
          {flash}
        </div>
      )}

      {queue.isLoading && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}

      {data && tab === 'queue' && (
        <section className="space-y-2">
          <SectionTitle action={<span className="text-xs text-mist-500">{data.submitted.length} ждут</span>}>
            На проверку
          </SectionTitle>

          {data.submitted.length === 0 && <Empty>Ничего не ждёт проверки. Хороший знак.</Empty>}

          {data.submitted.map((task) => (
            <Card key={task.id}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span>{task.assignee_emoji}</span>
                    <span className="truncate font-medium">{task.title}</span>
                  </div>
                  <div className="mt-1 text-xs text-mist-500">
                    {task.duration_minutes != null && task.duration_minutes + ' мин' + ' · '}{task.assignee_name ?? 'исполнитель'} · {task.category} · {task.weight} 🪙
                    {task.due_at ? ` · срок ${timeOf(task.due_at)}` : ''}
                  </div>
                </div>
                <StatusBadge status={task.status} />
              </div>

              <TaskRouting task={task} profile={me} />
              <TaskReturnActions task={task} profile={me} onReturned={say} />
              <div className="mt-3 flex gap-2">
                <Button
                  className="flex-1"
                  disabled={approve.isPending || reject.isPending}
                  onClick={() =>
                    void run(async () => {
                      await approve.mutateAsync(task.id)
                      void playFeedback('approve', 'task_approved', me.login)
                      say('Задача закрыта')
                    })
                  }
                >
                  Одобрить
                </Button>
                <Button
                  className="flex-1"
                  variant="ghost"
                  disabled={approve.isPending || reject.isPending}
                  onClick={() => setReturning({ id: task.id, reason: '' })}
                >
                  Вернуть
                </Button>
              </div>
              {returning?.id === task.id && (
                <form className="mt-3 space-y-2" onSubmit={(event) => {
                  event.preventDefault()
                  const reason = returning.reason.trim()
                  if (!reason || reject.isPending) return
                  void run(async () => {
                    await reject.mutateAsync({ id: task.id, reason })
                    void playSound('save')
                    setReturning(null)
                    say('Возвращено исполнителю')
                  })
                }}>
                  <label className="block text-sm">
                    Что нужно исправить?
                    <textarea
                      className={inputCls}
                      maxLength={500}
                      required
                      value={returning.reason}
                      onChange={(event) => setReturning({ id: task.id, reason: event.target.value })}
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={reject.isPending || !returning.reason.trim()}>Вернуть с комментарием</Button>
                    <Button type="button" variant="ghost" disabled={reject.isPending} onClick={() => setReturning(null)}>Закрыть</Button>
                  </div>
                </form>
              )}
            </Card>
          ))}
        </section>
      )}

      {data && tab === 'tasks' && (
        <>
          <section className="space-y-2">
            <SectionTitle action={<span className="text-xs text-mist-500">{dayLabel(date ?? data.date)}</span>}>
              Задачи дня
            </SectionTitle>
            <label className="block text-sm text-mist-300">
              День
              <input className={inputCls} type="date" value={date ?? data.date} onChange={(event) => setDate(event.target.value || null)} />
            </label>

            <div className="flex gap-2">
              <Button
                variant="soft"
                className="flex-1"
                disabled={materialize.isPending}
                onClick={() =>
                  void run(async () => {
                    const created = await materialize.mutateAsync()
                    if (created > 0) void playSound('add')
                    say(
                      created > 0
                        ? `Создано задач: ${created}`
                        : 'Новых задач нет — на сегодня всё уже создано',
                    )
                  })
                }
              >
                Создать задачи на сегодня
              </Button>
            </div>

            {tasks.isError && date && <Empty>Не удалось загрузить задачи на выбранный день.</Empty>}
            {taskList?.length === 0 && <Empty>На этот день задач нет.</Empty>}

            <div className="space-y-1.5">
              {taskList?.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  timezone={me.family.timezone}
                  onCancel={canCancel ? (reason) => cancelAndReport(task.id, reason) : undefined}
                  cancelling={cancel.isPending}
                  onWaive={canCancel && task.has_waiver && (task.status === 'pending' || task.status === 'rejected')
                    ? () => void run(() => waive.mutateAsync(task.id), 'Месячное освобождение применено без списания монет.')
                    : undefined}
                  waiving={waive.isPending}
                  onApprove={task.personal_work_mode && task.personal_work_mode !== 'together' && !canCancel ? undefined : () => void run(async () => {
                    await approve.mutateAsync(task.id)
                    void playFeedback('approve', 'task_approved', me.login)
                  }, 'Задача закрыта')}
                />
              ))}
            </div>
          </section>

          <NewTaskForm
            members={data.members}
            today={data.date}
            timezone={me.family.timezone}
            onDone={say}
            onMaterialize={() => materialize.mutateAsync()}
          />
        </>
      )}

      {tab === 'rewards' && <AdminRewards profile={me} members={data?.members ?? []} />}
      {tab === 'schedule' && <AdminDailySchedule members={data?.members ?? []} />}
      {canCancel && tab === 'help' && (
        <section className="space-y-2">
          <SectionTitle>Нужна помощь с личным делом</SectionTitle>
          {personalHelp.isLoading && <Spinner />}
          {personalHelp.isError && <Empty>Не удалось загрузить просьбы о помощи.</Empty>}
          {personalHelp.data?.length === 0 && <Empty>Просьб о помощи пока нет.</Empty>}
          {personalHelp.data?.map((task) => (
            <TaskRow key={task.id} task={task} timezone={me.family.timezone}
              onCancel={(reason) => cancelAndReport(task.id, reason)} cancelling={cancel.isPending} />
          ))}
        </section>
      )}
      {data && tab === 'family' && (
        <FamilyTab members={data.members} ownerId={canCancel ? me.id : null} onDone={say} />
      )}
      {canCancel && tab === 'history' && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Журнал отмен</h2>
          {history.isLoading && <Spinner />}
          {history.isError && <Empty>Не удалось загрузить журнал отмен.</Empty>}
          {history.data?.length === 0 && <Empty>Отменённых задач пока нет.</Empty>}
          {history.data?.map((item) => (
            <Card key={item.assignment_id} className="space-y-1">
              <h3 className="font-semibold">{item.title}</h3>
              <p className="break-words text-sm text-mist-300">{item.reason}</p>
              <p className="text-sm text-mist-500">
                {item.member_id ? data?.members.find((member) => member.id === item.member_id)?.display_name ?? 'Участник' : 'Общая очередь'}
                {' · '}
                {new Date(item.created_at).toLocaleString('ru-RU', { timeZone: me.family.timezone })}
              </p>
              <p className="text-sm">
                Начислено: {item.coins_awarded} · Списано: {item.coins_reversed}
                {item.balance_after !== null ? ` · Остаток: ${item.balance_after}` : ''}
              </p>
              {item.participant_adjustments?.map((person, index) => (
                <p key={index} className="text-xs text-mist-300">{person.name} · списано {person.reversed} из {person.awarded} · остаток {person.balance_after}</p>
              ))}
            </Card>
          ))}
        </section>
      )}
      {canCancel && tab === 'history' && <HelpHistory profile={me} />}
    </div>
  )
}

function TaskRow({
  task,
  timezone,
  onCancel,
  cancelling,
  onApprove,
  onWaive,
  waiving,
}: {
  task: AdminTaskRow
  timezone: string
  onCancel?: (reason: string) => Promise<void>
  cancelling: boolean
  onApprove?: () => void
  onWaive?: () => void
  waiving?: boolean
}) {
  const profile = useOutletContext<Profile>()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [confirmWaiver, setConfirmWaiver] = useState(false)

  async function confirm() {
    if (!onCancel || !reason.trim() || cancelling) return
    setError('')
    try {
      await onCancel(reason.trim())
      setOpen(false)
    } catch (e) {
      setError(prettyError(e))
    }
  }

  return (
    <div className="rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <TaskArtFor task={task} />
          <div className="min-w-0 space-y-1">
            <div className="break-words text-sm">
              {task.title}
            </div>
            <div className="text-xs text-mist-500">
              {task.in_pool ? '📥 в общей очереди' : `${task.assignee_emoji} ${task.assignee_name ?? ''}`}
              {task.duration_minutes != null && ' · ' + task.duration_minutes + ' мин'}
              {task.personal_work_mode && task.due_date ? ` · ${dayLabel(task.due_date)}` : ` · ${task.weight} 🪙`}
              {task.due_at ? ` · до ${timeOf(task.due_at, task.personal_work_mode ? timezone : undefined)}` : ''}
            </div>
            {task.description && <p className="whitespace-pre-wrap break-words text-sm text-mist-300">{task.description}</p>}
            {task.personal_work_mode && <WorkModeBadge mode={task.personal_work_mode} />}
          </div>
        </div>
        <StatusBadge status={task.status} />
      </div>
      <TaskRouting task={task} profile={profile} together={task.personal_work_mode === 'together'} />
      <TaskReturnActions task={task} profile={profile} />
      {((task.status === 'submitted' && onApprove) || (onCancel && task.status !== 'cancelled')) && (
        <div className="mt-2 flex gap-2">
          {task.status === 'submitted' && onApprove && (
            <Button variant="soft" className="flex-1 py-1.5 text-sm" onClick={onApprove}>
              Одобрить
            </Button>
          )}
          {onCancel && !open && (
            <Button variant="ghost" className="flex-1 py-1.5 text-sm" onClick={() => setOpen(true)}>
              Отменить задачу
            </Button>
          )}
        </div>
      )}
      {open && onCancel && task.status !== 'cancelled' && (
        <form className="mt-2 space-y-2" onSubmit={(event) => { event.preventDefault(); void confirm() }}>
          {task.status === 'approved' && (
            <p className="text-sm text-mist-300">
              С доступного баланса могут быть списаны до {task.coins_awarded ?? task.weight} монет. Баланс не уйдёт в минус.
            </p>
          )}
          <label className="block text-sm">
            Причина отмены
            <textarea className={inputCls} required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={cancelling || !reason.trim()}>Подтвердить отмену</Button>
            <Button type="button" variant="ghost" disabled={cancelling} onClick={() => setOpen(false)}>Оставить задачу</Button>
          </div>
        </form>
      )}
      {onWaive && !open && (
        <div className="mt-2 flex flex-wrap gap-2">
          {confirmWaiver ? (
            <>
              <Button disabled={waiving} onClick={() => { setConfirmWaiver(false); onWaive() }}>Подтвердить освобождение</Button>
              <Button variant="ghost" disabled={waiving} onClick={() => setConfirmWaiver(false)}>Закрыть</Button>
            </>
          ) : (
            <Button variant="ghost" disabled={waiving} onClick={() => setConfirmWaiver(true)}>Применить месячное освобождение</Button>
          )}
        </div>
      )}
    </div>
  )
}

function NewTaskForm({
  members,
  today,
  timezone,
  onDone,
  onMaterialize,
}: {
  members: AdminMember[]
  today: string
  timezone: string
  onDone: (text: string) => void
  onMaterialize: () => Promise<number>
}) {
  const add = useAction(addTemplate)
  const oneoff = useAction<
    { title: string; assigneeId: string; duration: number; category: string; dueAt: string | null; approval: 'auto' | 'review' },
    string
  >(createOneoffAssignment)

  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [assignee, setAssignee] = useState(members[0]?.id ?? '')
  const [duration, setDuration] = useState('30')
  const [category, setCategory] = useState<string>(CATEGORIES[0])
  const [time, setTime] = useState('20:00')
  const [dueDate, setDueDate] = useState('')
  const [approval, setApproval] = useState<'auto' | 'review'>('auto')
  const [repeat, setRepeat] = useState<'oneoff' | 'daily' | 'weekly'>('oneoff')
  const [busy, setBusy] = useState(false)
  const scheduledDate = dueDate || today
  const planned = repeat === 'oneoff' && scheduledDate > today

  async function submit() {
    if (!title.trim() || !assignee || !Number.isInteger(Number(duration)) || Number(duration) < 1 || Number(duration) > MAX_TASK_MINUTES || busy || (repeat === 'oneoff' && scheduledDate < today)) return
    setBusy(true)
    try {
      if (repeat === 'oneoff') {
        const wallTime = time || (planned ? '23:59' : '')
        const dueAt = wallTime ? familyDeadline(scheduledDate, wallTime, timezone) : null
        await oneoff.mutateAsync({
          title: title.trim(),
          assigneeId: assignee,
          duration: Number(duration),
          category,
          dueAt,
          approval,
        })
        void playSound(planned ? 'plan' : 'add')
        onDone(planned ? `Задача запланирована на ${dayLabel(scheduledDate)}` : 'Разовая задача создана')
      } else {
        await add.mutateAsync({
          title: title.trim(),
          category,
          duration_minutes: Number(duration),
          recurrence: repeat,
          weekdays: repeat === 'weekly' ? [new Date().getDay() === 0 ? 7 : new Date().getDay()] : null,
          due_time: time || null,
          approval,
          assignee_id: assignee,
        })
        const created = await onMaterialize()
        void playSound('plan')
        onDone(created > 0 ? `Шаблон создан, задач на сегодня: ${created}` : 'Шаблон создан')
      }

      setTitle('')
      setDueDate('')
      setOpen(false)
    } catch (e) {
      onDone(prettyError(e))
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <Button variant="soft" className="w-full" onClick={() => setOpen(true)}>
        + Новая задача
      </Button>
    )
  }

  return (
    <Card className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">Новая задача</h3>
        <button type="button" className="text-sm text-mist-500" onClick={() => setOpen(false)}>
          отмена
        </button>
      </div>

      <input
        className={inputCls}
        placeholder="Название, например «Помыть полы»"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />

      <div className="grid grid-cols-2 gap-2">
        <select className={inputCls} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.display_name}
            </option>
          ))}
        </select>
        <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
          {CATEGORIES.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <TaskDurationField fieldClass={inputCls} value={duration} onChange={setDuration} />
        <label className="block">
          <span className="mb-1 block text-xs text-mist-500">Время</span>
          <input className={inputCls} type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-mist-500">Проверка</span>
          <select
            className={inputCls}
            value={approval}
            onChange={(e) => setApproval(e.target.value as 'auto' | 'review')}
          >
            <option value="auto">сама</option>
            <option value="review">родитель</option>
          </select>
        </label>
      </div>

      <label className="block">
        <span className="mb-1 block text-xs text-mist-500">Повтор</span>
        <select
          className={inputCls}
          value={repeat}
          onChange={(e) => setRepeat(e.target.value as 'oneoff' | 'daily' | 'weekly')}
        >
          <option value="oneoff">разово</option>
          <option value="daily">каждый день</option>
          <option value="weekly">раз в неделю</option>
        </select>
      </label>

      {repeat === 'oneoff' && (
        <label className="block">
          <span className="mb-1 block text-xs text-mist-500">Дата дела</span>
          <input className={inputCls} type="date" min={today} value={scheduledDate} onChange={(e) => setDueDate(e.target.value)} />
        </label>
      )}

      <p className="text-xs text-mist-500">
        0 монет = «долг»: задача без награды, но нужная.
      </p>

      <Button className="w-full" onClick={() => void submit()} disabled={busy || !title.trim() || (repeat === 'oneoff' && scheduledDate < today)}>
        {busy ? 'Сохраняю…' : planned ? 'Запланировать' : 'Создать'}
      </Button>
    </Card>
  )
}

function familyDeadline(date: string, time: string, timezone: string): string {
  const wallTime = `${date}T${time}:00`
  const format = new Intl.DateTimeFormat('en', { timeZone: timezone, timeZoneName: 'longOffset' })
  const offsetAt = (instant: Date) =>
    format.formatToParts(instant).find((part) => part.type === 'timeZoneName')?.value.slice(3) || 'Z'
  const estimate = new Date(wallTime + offsetAt(new Date(wallTime + 'Z')))
  return new Date(wallTime + offsetAt(estimate)).toISOString()
}

function FamilyTab({ members, ownerId, onDone }: { members: AdminMember[]; ownerId: string | null; onDone: (text: string) => void }) {
  const invite = useAction<string, string>(createInvite)
  const create = useAction<
    { displayName: string; role: 'admin' | 'child'; login: string; birthDate: string | null },
    { member_id: string; login: string; code: string }
  >(createMember)
  const birth = useAction<{ id: string; date: string | null }, void>((args) =>
    setBirthDate(args.id, args.date),
  )

  const [codes, setCodes] = useState<Record<string, string>>({})
  const [name, setName] = useState('')
  const [login, setLogin] = useState('')
  const [role, setRole] = useState<'admin' | 'child'>('child')
  const [birthDate, setBirthDateValue] = useState('')
  const [busy, setBusy] = useState(false)

  async function addMember() {
    if (!name.trim() || !login.trim()) return
    setBusy(true)
    try {
      const result = await create.mutateAsync({
        displayName: name.trim(),
        role,
        login: login.trim().toLowerCase(),
        birthDate: birthDate || null,
      })
      setCodes((prev) => ({ ...prev, [result.member_id]: result.code }))
      onDone(`Создан ${name.trim()}. Код для входа: ${result.code}`)
      setName('')
      setLogin('')
      setBirthDateValue('')
    } catch (e) {
      onDone(prettyError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <section className="space-y-2">
        <SectionTitle>Участники</SectionTitle>
        {members.map((member) => (
          <Card key={member.id} className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-medium">
                  {member.emoji} {member.display_name}{' '}
                  <span className="text-xs text-mist-500">{member.role === 'admin' ? 'родитель' : ''}</span>
                </div>
                <div className="text-xs text-mist-500">
                  {member.login} · {member.coins} 🪙 · {member.xp_total} опыта
                  {member.age !== null ? ` · ${member.age} лет` : ''}
                  {member.has_account ? '' : ' · ещё не входил'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-xs text-mist-500">
                Дата рождения
                <input
                  type="date"
                  defaultValue={member.birth_date ?? ''}
                  onChange={(e) =>
                    void birth.mutateAsync({ id: member.id, date: e.target.value || null })
                  }
                  className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-xs text-mist-100 outline-none focus:border-accent"
                />
              </label>

              {!member.has_account && <Button
                variant="ghost"
                className="px-2 py-1 text-xs"
                disabled={invite.isPending}
                onClick={() =>
                  void (async () => {
                    try {
                      const code = await invite.mutateAsync(member.id)
                      setCodes((prev) => ({ ...prev, [member.id]: code }))
                      onDone(`Код для ${member.display_name}: ${code}`)
                    } catch (e) {
                      onDone(prettyError(e))
                    }
                  })()
                }
              >
                Код входа
              </Button>}

              {codes[member.id] && (
                <span className="rounded-lg bg-accent-soft px-2 py-1 font-mono text-xs tracking-wider text-accent">
                  {codes[member.id]}
                </span>
              )}
              {ownerId && member.has_account && member.id !== ownerId && <IssuePassword member={member} />}
            </div>
          </Card>
        ))}
      </section>

      <section className="space-y-2">
        <SectionTitle>Добавить участника</SectionTitle>
        <Card className="space-y-2">
          <input className={inputCls} placeholder="Имя" value={name} onChange={(e) => setName(e.target.value)} />
          <input
            className={inputCls}
            placeholder="Логин латиницей (papa, masha)"
            value={login}
            onChange={(e) => setLogin(e.target.value.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase())}
          />
          <div className="grid grid-cols-2 gap-2">
            <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'child')}>
              <option value="child">ребёнок</option>
              <option value="admin">родитель</option>
            </select>
            <input
              className={inputCls}
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDateValue(e.target.value)}
            />
          </div>
          <Button className="w-full" onClick={() => void addMember()} disabled={busy || !name || !login}>
            {busy ? 'Создаю…' : 'Создать и получить код'}
          </Button>
          <p className="text-xs text-mist-500">
            Код входа показывается один раз — передай его лично. Войти можно по ссылке «Присоединиться по коду».
          </p>
        </Card>
      </section>
    </div>
  )
}
