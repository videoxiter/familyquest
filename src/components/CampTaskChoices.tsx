import type { ReactNode } from 'react'
import { QUICK_TASK_MINUTES } from '../lib/campChoices'
import { timeOf } from '../lib/format'
import type { Profile, Task, TaskImage, TogetherTask } from '../lib/types'
import { TaskArtFor, TaskArtwork } from './TaskArtwork'
import { Button, Card } from './ui'

type LoadState = 'loading' | 'error' | 'ready'
type TeamChoice = { task: TogetherTask; action: 'join' | 'finish' }

export function CampTaskChoices({ quick, ordinary, together, soloState, teamState, profile,
  soloBusy, teamBusy, onTake, onFinish, onTeam, onRetrySolo, onRetryTeam }: {
  quick?: Task; ordinary?: Task; together?: TeamChoice; soloState: LoadState; teamState: LoadState
  profile: Profile; soloBusy: boolean; teamBusy: boolean
  onTake: (task: Task) => void; onFinish: (task: Task) => void
  onTeam: (choice: TeamChoice) => void; onRetrySolo: () => void; onRetryTeam: () => void
}) {
  function soloCard(task: Task | undefined, title: string, empty: string, tone: 'quick' | 'ordinary') {
    const needsReview = task?.personal_work_mode === 'self' || task?.personal_work_mode === 'help'
      || (profile.role !== 'admin' && task?.approval === 'review')
    const label = task?.in_pool ? 'Взять дело' : task?.status === 'rejected' ? 'Отправить повторно' : needsReview ? 'Сделал — на проверку' : 'Выполнил'
    return (
      <ChoiceCard title={title} tone={tone} state={soloState} empty={empty} onRetry={onRetrySolo} task={task}
        image={tone === 'quick' ? 'dishes' : 'home'}
        details={task && (task.status === 'rejected' ? 'Нужно исправить' : task.in_pool ? 'Из общей очереди' : 'У тебя в работе')}
        extra={task?.due_at && !task.overdue ? `До ${timeOf(task.due_at, profile.family.timezone)}` : undefined}>
        {task && <Button variant="soft" disabled={soloBusy} onClick={() => task.in_pool ? onTake(task) : onFinish(task)}>{label}</Button>}
      </ChoiceCard>
    )
  }
  const teamTask = together?.task
  const teamDetail = together?.action === 'finish' ? 'Ты уже в команде'
    : teamTask?.participants.some(person => !person.finished) ? 'Уже есть участники' : 'Можно начать команду'
  return (
    <Card className="camp-panel space-y-3" role="region" aria-labelledby="camp-choices-title">
      <div>
        <h2 id="camp-choices-title" className="font-semibold">Три дела на выбор</h2>
        <p className="mt-1 text-xs text-mist-300">«Быстрое» подбирается по длительности до {QUICK_TASK_MINUTES} минут.</p>
      </div>
      <div className="camp-choices-list">
        {soloCard(quick, 'Быстрое', 'Подходящего быстрого дела сейчас нет.', 'quick')}
        {soloCard(ordinary, 'Обычное', 'Другого доступного дела сейчас нет.', 'ordinary')}
        <ChoiceCard title="Вместе" tone="together" state={teamState} task={teamTask}
          image="family" details={teamTask && teamDetail}
          empty="Открытого совместного дела сейчас нет." onRetry={onRetryTeam}>
          {together && <Button variant="soft" disabled={teamBusy} onClick={() => onTeam(together)}>
            {together.action === 'join' ? 'Присоединиться' : 'Моя часть готова'}
          </Button>}
        </ChoiceCard>
      </div>
    </Card>
  )
}

function ChoiceCard({ title, tone, state, task, image, details, extra, empty, onRetry, children }: {
  title: string; tone: 'quick' | 'ordinary' | 'together'; state: LoadState
  task?: Pick<Task, 'title' | 'category' | 'task_image' | 'duration_minutes'>; image: TaskImage; details?: string; extra?: string
  empty: string; onRetry: () => void; children: ReactNode
}) {
  return (
    <section className="camp-choice" aria-label={title} data-choice={tone}>
      {task ? <TaskArtFor task={task} /> : <TaskArtwork image={image} />}
      <div className="min-w-0">
        <h3 className="camp-choice-label">{title}</h3>
        {task ? <>
          <p className="break-words font-medium">{task.title}</p>
          <p className="text-xs text-mist-300">{[task.duration_minutes == null ? null : task.duration_minutes + ' мин', details, extra].filter(Boolean).join(' · ')}</p>
          {state === 'error' && <p className="text-xs text-amber-200">Список может быть устаревшим.</p>}
        </> : <p className="text-sm text-mist-300">
          {state === 'loading' ? 'Ищем открытые дела…' : state === 'error' ? 'Не удалось загрузить дела.' : empty}
        </p>}
      </div>
      {(children || state === 'error') && <div className="camp-choice-action">
        {state === 'error' ? <Button variant="ghost" onClick={onRetry}>Обновить</Button> : children}
      </div>}
    </section>
  )
}
