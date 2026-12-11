import { useState, type FormEvent } from 'react'
import { playSound } from '../lib/audio'
import { prettyError, saveEconomyRule } from '../lib/api'
import { dayLabel } from '../lib/format'
import { useAction, useEconomySchedule } from '../lib/queries'
import type { AdminMember, EconomyDailyRule } from '../lib/types'
import { TaskDurationField } from '../components/TaskDurationField'
import { Badge, Button, Card, Empty, SectionTitle, Spinner } from '../components/ui'

const field = 'mt-1 w-full rounded-xl border border-white/20 bg-ink-950 px-3 py-2.5 text-base'

export default function AdminDailySchedule({ members }: { members: AdminMember[] }) {
  const schedule = useEconomySchedule()
  const save = useAction<EconomyDailyRule, null>(saveEconomyRule)
  const [draft, setDraft] = useState<EconomyDailyRule | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const rules = schedule.data?.rules ?? []
  const active = rules.filter((rule) => rule.active)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft?.title.trim() || save.isPending) return
    setError('')
    setNotice('')
    try {
      await save.mutateAsync(draft)
      const previous = rules.find((rule) => rule.id === draft.id)
      void playSound(previous?.active !== draft.active ? (draft.active ? 'plan' : 'release') : 'save')
      setDraft(null)
      setNotice('Расписание сохранено. Изменение применится к ещё не созданным делам.')
    } catch (failure) {
      setError(prettyError(failure))
    }
  }

  return (
    <section className="space-y-3">
      <SectionTitle>Ежедневный план семьи</SectionTitle>
      {schedule.data?.starts_on && <p className="text-sm text-mist-300">
        С {dayLabel(schedule.data.starts_on)} · {active.length} дел · {active.reduce((total, rule) => total + rule.base_weight, 0)} монет за полный день
      </p>}
      {schedule.isLoading && <Spinner />}
      {schedule.isError && <Empty>Не удалось загрузить ежедневное расписание.</Empty>}
      {schedule.isSuccess && rules.length === 0 && <Empty>Ежедневный план пока не настроен.</Empty>}
      {notice && <p role="status" className="text-sm text-accent">{notice}</p>}
      {rules.map((rule) => (
        <Card key={rule.id} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex-1 break-words font-semibold">{rule.title}</h3>
            {!rule.active && <Badge tone="muted">Приостановлено</Badge>}
            {draft?.id !== rule.id && <Button variant="ghost" onClick={() => { setError(''); setDraft(rule) }}>Изменить</Button>}
          </div>
          <p className="text-sm text-mist-300">
            До {rule.due_time?.slice(0, 5) ?? 'конца дня'} · {rule.duration_minutes ?? '—'} мин · {rule.base_weight} 🪙 · {members.find((member) => member.id === rule.assignee_id)?.display_name ?? 'Общая очередь'}
          </p>
          {draft?.id === rule.id && (
            <form className="space-y-3" onSubmit={(event) => void submit(event)}>
              <label className="block text-sm">Название
                <input required maxLength={100} className={field} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-sm">До какого времени
                  <input required={draft.economy_daily} type="time" className={field} value={draft.due_time?.slice(0, 5) ?? ''} onChange={(event) => setDraft({ ...draft, due_time: event.target.value })} />
                </label>
                <TaskDurationField fieldClass={field} value={String(draft.duration_minutes ?? '')}
                  onChange={(value) => setDraft({ ...draft, duration_minutes: value === '' ? null : Number(value) })} />
              </div>
              <label className="block text-sm">Исполнитель
                <select className={field} value={draft.assignee_id ?? ''} onChange={(event) => setDraft({ ...draft, assignee_id: event.target.value || null })}>
                  <option value="">Общая очередь</option>
                  {members.map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}
                </select>
              </label>
              <label className="block text-sm">Проверка
                <select className={field} value={draft.approval} onChange={(event) => setDraft({ ...draft, approval: event.target.value as EconomyDailyRule['approval'] })}>
                  <option value="auto">Автоматически</option>
                  <option value="review">Подтверждает родитель</option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={draft.active} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} />
                Создавать по расписанию
              </label>
              {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={save.isPending}>Сохранить расписание</Button>
                <Button type="button" variant="ghost" disabled={save.isPending} onClick={() => setDraft(null)}>Закрыть</Button>
              </div>
            </form>
          )}
        </Card>
      ))}
    </section>
  )
}
