import { useState, type FormEvent } from 'react'
import { changeMyPassword, issueMemberPassword, prettyError } from '../lib/api'
import { Button, Card, SectionTitle } from './ui'

const field = 'mt-1 w-full rounded-xl border border-white/20 bg-ink-950 px-3 py-2.5 text-base'
const minPasswordLength = 6

function passwordError(password: string): string {
  if (!password.trim() || Array.from(password).length < minPasswordLength) return 'Пароль должен быть не короче 6 символов.'
  if (new TextEncoder().encode(password).length > 72) return 'Пароль слишком длинный. Сделай его короче.'
  return ''
}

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
    const validation = passwordError(next)
    if (validation) return setError(validation)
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
              <input type="password" autoComplete="new-password" aria-describedby="password-policy" className={field} required minLength={minPasswordLength} maxLength={72} value={next} onChange={(event) => setNext(event.target.value)} />
            </label>
            <p id="password-policy" className="text-xs text-mist-300">Минимум 6 символов. Можно из одних цифр.</p>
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
  const [manual, setManual] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  async function issue(proposed?: string) {
    if (pending) return
    const validation = proposed === undefined ? '' : passwordError(proposed)
    if (validation) return setError(validation)
    setError('')
    setPending(true)
    try {
      setPassword(await issueMemberPassword(member.id, proposed))
      setManual('')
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
          <label className="block text-sm">
            Новый пароль вручную
            <input type="password" autoComplete="new-password" disabled={pending} className={field}
              maxLength={72} value={manual} onChange={(event) => setManual(event.target.value)} />
          </label>
          <p className="text-xs text-mist-300">Минимум 6 символов. Можно из одних цифр.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={pending || !manual} onClick={() => void issue(manual)}>Сохранить введённый пароль</Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => void issue()}>Сгенерировать и выдать</Button>
          </div>
        </>
      )}
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      <Button type="button" variant="ghost" disabled={pending} onClick={() => {
        setOpen(false)
        setPassword('')
        setManual('')
        setCopied(false)
        setError('')
      }}>Закрыть</Button>
    </div>
  )
}
