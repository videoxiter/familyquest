import { useState, type FormEvent } from 'react'
import { prettyError, recordAlyoshaGrade } from '../lib/api'
import { useAction } from '../lib/queries'
import { Button, Card } from './ui'

const field = 'mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-ink-950 px-2 text-base'

export function SchoolGradeForm({ today }: { today: string }) {
  const save = useAction(recordAlyoshaGrade)
  const [value, setValue] = useState(5)
  const [day, setDay] = useState(today)
  const [subject, setSubject] = useState('')
  const [work, setWork] = useState('')
  const [notice, setNotice] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (save.isPending) return
    setNotice('')
    try {
      const result = await save.mutateAsync({ value, day, subject, work })
      if (result.recorded) {
        setNotice(`Алёше начислено ${result.coins} монет и ${result.xp} опыта.`)
        setSubject('')
        setWork('')
      } else {
        setNotice('За эту работу оценка уже записана.')
      }
    } catch (error) {
      setNotice(prettyError(error))
    }
  }

  return (
    <Card>
      <details>
        <summary className="min-h-10 cursor-pointer py-2 font-semibold">Записать оценку Алёше</summary>
        <form className="space-y-3" onSubmit={(event) => void submit(event)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block min-w-0 text-sm">Оценка
              <select className={field} value={value} onChange={(event) => setValue(Number(event.target.value))}>
                <option value={5}>5 · 10 монет и 12 опыта</option>
                <option value={4}>4 · 5 монет и 6 опыта</option>
              </select>
            </label>
            <label className="block min-w-0 text-sm">Дата оценки
              <input className={field} type="date" required max={today} value={day} onChange={(event) => setDay(event.target.value)} />
            </label>
          </div>
          <label className="block text-sm">Предмет
            <input className={field} required maxLength={80} value={subject} onChange={(event) => setSubject(event.target.value)} />
          </label>
          <label className="block text-sm">Работа, если оценок по предмету несколько
            <input className={field} maxLength={120} value={work} onChange={(event) => setWork(event.target.value)} />
          </label>
          <Button type="submit" disabled={save.isPending || !subject.trim()}>Начислить монеты и опыт</Button>
          {notice && <p role={save.isError ? 'alert' : 'status'} className="text-sm text-accent">{notice}</p>}
        </form>
      </details>
    </Card>
  )
}
