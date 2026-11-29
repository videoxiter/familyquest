import { useState, type FormEvent } from 'react'
import { changeMyPassword, issueMemberPassword, prettyError } from '../lib/api'
import { Button, Card, SectionTitle } from './ui'

const field = 'mt-1 w-full rounded-xl border border-white/20 bg-ink-950 px-3 py-2.5 text-base'

export function PasswordSettings() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setError('')
    setNotice('')
    if (next !== confirm) return setError('Новые пароли не совпадают.')
    if (next === current) return setError('Придумай новый пароль.')
    if (next.length < 10) return setError('Выбери пароль не короче 10 символов.')
    if (new TextEncoder().encode(next).length > 72) return setError('Пароль слишком длинный. Сделай его короче.')
    setPending(true)
    try {
      await changeMyPassword(current, next)
      setCurrent('')
      setNext('')
      setConfirm('')
      setNotice('Пароль изменён.')
    } catch (reason) {
      setError(prettyError(reason))
    } finally {
      setPending(false)
    }
  }

  return (
    <section>
      <SectionTitle>Пароль</SectionTitle>
      <Card>
        <form onSubmit={(event) => void submit(event)}>
          <fieldset disabled={pending} className="space-y-3">
            <label className="block text-sm">
              Текущий пароль
              <input type="password" autoComplete="current-password" className={field} required value={current} onChange={(event) => setCurrent(event.target.value)} />
            </label>
            <label className="block text-sm">
              Новый пароль
              <input type="password" autoComplete="new-password" className={field} required minLength={10} maxLength={72} value={next} onChange={(event) => setNext(event.target.value)} />
            </label>
            <label className="block text-sm">
              Повтори новый пароль
              <input type="password" autoComplete="new-password" className={field} required value={confirm} onChange={(event) => setConfirm(event.target.value)} />
            </label>
            {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
            {notice && <p role="status" className="text-sm text-accent">{notice}</p>}
            <Button type="submit">{pending ? 'Меняю…' : 'Сменить пароль'}</Button>
          </fieldset>
        </form>
      </Card>
    </section>
  )
}

export function IssuePassword({ member }: { member: { id: string; display_name: string } }) {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  async function issue() {
    if (pending) return
    setError('')
    setPending(true)
    try {
      setPassword(await issueMemberPassword(member.id))
    } catch (reason) {
      setError(prettyError(reason))
    } finally {
      setPending(false)
    }
  }

  if (!open) return <Button variant="ghost" type="button" className="px-2 text-xs" onClick={() => setOpen(true)}>Новый пароль</Button>
  return (
    <div className="w-full space-y-2 rounded-xl border border-white/15 p-3">
      {password ? (
        <>
          <p className="text-sm text-mist-300">Передай новый пароль {member.display_name} лично.</p>
          <code className="block select-all break-all text-accent">{password}</code>
          <Button type="button" variant="ghost" onClick={() => {
            if (!navigator.clipboard) return setError('Скопируй пароль вручную.')
            void navigator.clipboard.writeText(password).then(() => setCopied(true)).catch(() => setError('Скопируй пароль вручную.'))
          }}>
            {copied ? 'Скопировано' : 'Скопировать'}
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm text-mist-300">Заменить пароль участника {member.display_name}? Старый пароль перестанет подходить.</p>
          <Button type="button" disabled={pending} onClick={() => void issue()}>Выдать новый пароль</Button>
        </>
      )}
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      <Button type="button" variant="ghost" disabled={pending} onClick={() => {
        setOpen(false)
        setPassword('')
        setCopied(false)
        setError('')
      }}>Закрыть</Button>
    </div>
  )
}
