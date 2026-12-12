import type { Task, TogetherTask } from './types'

export type TeamAction = 'join' | 'finish' | 'leave'
const QUICK_TASK_WEIGHT = 4
export const QUICK_TASK_MINUTES = 30

type ChoiceTask = Pick<Task, 'id' | 'status' | 'mine' | 'in_pool' | 'due_date' | 'due_at' |
  'personal_work_mode' | 'overdue' | 'keep_all_day' | 'weight' | 'duration_minutes'>
type ChoiceTeamTask = Pick<TogetherTask, 'id' | 'status' | 'due_date' | 'due_at' | 'participants' | 'duration_minutes'>

function openByDay(dueDate: string | null, today: string) {
  return dueDate === null || dueDate <= today
}

function byDeadline(a: ChoiceTeamTask | ChoiceTask, b: ChoiceTeamTask | ChoiceTask) {
  const aTime = a.due_at ? Date.parse(a.due_at) : Number.MAX_SAFE_INTEGER
  const bTime = b.due_at ? Date.parse(b.due_at) : Number.MAX_SAFE_INTEGER
  return aTime - bTime || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.id.localeCompare(b.id)
}

function actionRank(task: ChoiceTask) {
  if (task.status === 'rejected') return 0
  return task.mine ? 1 : 2
}

export function isSoloAvailable(task: ChoiceTask, today: string) {
  if (task.personal_work_mode === 'together' || !openByDay(task.due_date, today)) return false
  if (task.status === 'rejected') return task.mine
  const usableDeadline = !task.overdue || (task.keep_all_day && task.due_date === today)
  return task.status === 'pending' && (task.mine || task.in_pool) && usableDeadline
}

export function chooseCampTasks<Solo extends ChoiceTask, Team extends ChoiceTeamTask>(
  tasks: readonly Solo[], teamTasks: readonly Team[], memberId: string, today: string, minutes = 0,
) {
  function fits(task: ChoiceTask | ChoiceTeamTask) {
    return minutes === 0 || (task.duration_minutes != null && task.duration_minutes <= minutes)
  }
  const available = tasks.filter(task => isSoloAvailable(task, today) && fits(task))
  const quick = available
    .filter(task => task.weight > 0 && (task.duration_minutes == null
      ? task.weight <= QUICK_TASK_WEIGHT : task.duration_minutes <= QUICK_TASK_MINUTES))
    .sort((a, b) => (a.duration_minutes ?? a.weight * 7.5) - (b.duration_minutes ?? b.weight * 7.5)
      || actionRank(a) - actionRank(b) || byDeadline(a, b))[0]
  const ordinary = available
    .filter(task => task.id !== quick?.id)
    .sort((a, b) => actionRank(a) - actionRank(b) || byDeadline(a, b))[0]

  const team = teamTasks
    .filter(task => fits(task) && task.status === 'pending' && openByDay(task.due_date, today))
    .map(task => ({
      task,
      me: task.participants.find(participant => participant.id === memberId),
      hasCompany: task.participants.some(participant => participant.id !== memberId && !participant.finished),
    }))
    .filter(({ me }) => !me?.finished)
    .sort((a, b) => Number(Boolean(b.me)) - Number(Boolean(a.me))
      || Number(b.hasCompany) - Number(a.hasCompany) || byDeadline(a.task, b.task))[0]

  return { quick, ordinary, together: team && { task: team.task, action: team.me ? 'finish' as const : 'join' as const } }
}
