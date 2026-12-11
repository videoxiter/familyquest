import { useRef, useState } from 'react'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { frameStyle, LevelEmblem } from '../components/LevelEmblem'
import { FrameProgress } from '../components/LevelProgress'
import { SchoolGradeForm } from '../components/SchoolGradeForm'
import { ExpeditionFlag } from '../components/LevelStyle'
import { Avatar, Button, Card, Empty } from '../components/ui'
import { prettyError, rpc } from '../lib/api'
import { useFamilyLevelStyles, useLevels, useRewards } from '../lib/queries'
import type { Profile } from '../lib/types'

type Member = {
  id: string; login: string; display_name: string; emoji: string; color: string
  avatar_url: string | null; xp_total: number; level: number
}
type MemberPage = Member & {
  likes: number; liked: boolean
  wishes: { id: string; message: string; created_at: string; author: string }[]
  history: { id: string; title: string; finished_at: string; coins: number; xp: number }[]
}
type ComparisonMember = Member & {
  coins: number; completed_tasks: number; streak: number
  badges: { code: string; title: string; icon: string; description: string; unlocked_at: string }[]
}
const comparisonSort = [
  { key: 'xp_total', label: 'Опыт' }, { key: 'coins', label: 'Монеты' },
  { key: 'level', label: 'Уровень' }, { key: 'completed_tasks', label: 'Завершённые дела' },
  { key: 'badges', label: 'Значки' },
] as const
type Action =
  | { kind: 'like'; on: boolean }
  | { kind: 'wish'; message: string }
  | { kind: 'coins'; amount: number; request: string }
  | { kind: 'prize'; id: string }

export default function Family() {
  const me = useOutletContext<Profile>()
  const styles = useFamilyLevelStyles(me.id)
  const directory = useQuery({
    queryKey: ['family-comparison'], queryFn: () => rpc<ComparisonMember[]>('family_comparison'),
    refetchInterval: 30_000,
  })
  const catalog = useLevels()
  const [sort, setSort] = useState<typeof comparisonSort[number]['key']>('xp_total')
  const people = [...(directory.data ?? [])].sort((a, b) => {
    const difference = sort === 'badges' ? b.badges.length - a.badges.length : b[sort] - a[sort]
    return difference || a.display_name.localeCompare(b.display_name, 'ru') || a.id.localeCompare(b.id)
  })
  return (
    <div className="space-y-3">
      <h1 className="text-2xl font-bold">Сравнение семьи</h1>
      {people.some(person => person.login === 'alyosha') && <SchoolGradeForm today={me.today} />}
      <p className="text-sm text-mist-300">Показатели за всё время игры. Совместное дело учитывается каждому, кто завершил свою часть.</p>
      <label className="block text-sm">Сначала больше
        <select className="mt-1 block w-full rounded-lg border border-white/15 bg-ink-950 p-2" value={sort}
          onChange={(event) => setSort(event.target.value as typeof sort)}>
          {comparisonSort.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
        </select>
      </label>
      {directory.error && <p role="alert">{prettyError(directory.error)}</p>}
      {directory.isLoading && <p role="status">Загрузка…</p>}
      {directory.isSuccess && people.length === 0 && <Empty>Участники семьи пока не найдены.</Empty>}
      {people.map((person) => (
          <Card key={person.id} className={'space-y-3 ' + frameStyle(person.level)} data-profile-frame={styles.data?.[person.id]?.frame}>
            <Link className="flex items-center gap-3 rounded-lg focus-visible:outline focus-visible:outline-accent" to={'/family/' + encodeURIComponent(person.login)}>
              <Avatar emoji={person.emoji} color={person.color} src={person.avatar_url} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold text-accent underline">{person.display_name}</p>
                <p className="text-xs text-mist-300">{person.level} уровень · {catalog.data?.find((level) => level.idx === person.level)?.name}</p>
              </div>
              <ExpeditionFlag code={styles.data?.[person.id]?.flag} />
              <LevelEmblem level={person.level} />
            </Link>
            <dl className="grid grid-cols-3 gap-x-2 gap-y-3 text-center">
              {[
                ['Монеты', person.coins], ['Опыт', person.xp_total], ['Уровень', person.level],
                ['Завершено дел', person.completed_tasks], ['Значки', person.badges.length], ['Серия дней', person.streak],
              ].map(([label, value]) => <div key={label}>
                <dt className="text-xs text-mist-300">{label}</dt>
                <dd className="font-semibold">{Number(value).toLocaleString('ru-RU')}</dd>
              </div>)}
            </dl>
            <div className="flex flex-wrap gap-2" aria-label={'Значки участника ' + person.display_name}>
              {person.badges.map((badge) => (
                <span key={badge.code} title={badge.description} className="rounded-lg bg-accent-soft px-2 py-1 text-xs text-accent">
                  <span aria-hidden="true">{badge.icon}</span> {badge.title}
                </span>
              ))}
              {person.badges.length === 0 && <p className="text-xs text-mist-300">Значки ещё впереди.</p>}
            </div>
          </Card>
      ))}
    </div>
  )
}

export function FamilyMember() {
  const { login = '' } = useParams()
  return <MemberDetails key={login} login={login} />
}

function MemberDetails({ login }: { login: string }) {
  const me = useOutletContext<Profile>()
  const styles = useFamilyLevelStyles(me.id)
  const directoryEntry = useQuery({ queryKey: ['family-member', login], queryFn: () => rpc<MemberPage | null>('family_profile', { p_login: login }) })
  const catalog = useLevels()
  const rewards = useRewards()
  const client = useQueryClient()
  const [wish, setWish] = useState('')
  const [coinText, setCoinText] = useState('')
  const [prizeId, setPrizeId] = useState('')
  const [pendingGift, setPendingGift] = useState<Extract<Action, { kind: 'coins' | 'prize' }> | null>(null)
  const request = useRef('')
  const [notice, setNotice] = useState('')
  const person = directoryEntry.data
  const prizes = rewards.data?.redemptions.filter((prize) => prize.can_gift) ?? []

  const action = useMutation({
    mutationFn: (action: Action) => {
      switch (action.kind) {
        case 'like': return rpc('set_profile_like', { p_login: login, p_on: action.on })
        case 'wish': return rpc('send_profile_wish', { p_login: login, p_message: action.message })
        case 'coins': return rpc('gift_profile_coins', { p_login: login, p_coins: action.amount, p_request: action.request })
        case 'prize': return rpc('gift_profile_prize', { p_login: login, p_prize: action.id })
      }
    },
    onMutate: () => setNotice(''),
    onSuccess: async (_result, action) => {
      if (action.kind === 'wish') { setWish(''); setNotice('Пожелание добавлено.') }
      if (action.kind === 'coins') {
        request.current = ''
        setCoinText('')
        setPendingGift(null)
        setNotice('Монеты подарены.')
      }
      if (action.kind === 'prize') { setPrizeId(''); setPendingGift(null); setNotice('Приз передан.') }
      await Promise.all([
        client.invalidateQueries({ queryKey: ['family-member', login] }),
        client.invalidateQueries({ queryKey: ['profile'] }),
        client.invalidateQueries({ queryKey: ['rewards'] }),
        client.invalidateQueries({ queryKey: ['ledger'] }),
      ])
    },
  })

  return (
    <div className="space-y-4">
      <Link to="/family" className="text-sm text-accent underline">← Семья</Link>
      {directoryEntry.error && <p role="alert">{prettyError(directoryEntry.error)}</p>}
      {directoryEntry.isLoading && <p role="status">Загрузка…</p>}
      {person === null && <Empty>Участник не найден.</Empty>}
      {person && <>
        <Card className={'flex items-center gap-3 ' + frameStyle(person.level)} data-profile-frame={styles.data?.[person.id]?.frame}>
          <Avatar emoji={person.emoji} color={person.color} src={person.avatar_url} />
          <h1 className="min-w-0 break-words text-2xl font-bold">{person.display_name}</h1>
          <ExpeditionFlag code={styles.data?.[person.id]?.flag} />
        </Card>
        {catalog.data && <FrameProgress catalog={catalog.data} xp={person.xp_total} frame={styles.data?.[person.id]?.frame} />}
        <Card className="space-y-3">
          <h2 className="font-semibold">Лайки и пожелания</h2>
          {person.id !== me.id ? <>
            <Button variant="ghost" aria-pressed={person.liked} disabled={action.isPending} onClick={() => action.mutate({ kind: 'like', on: !person.liked })}>
              {person.liked ? '♥ Убрать лайк' : '♡ Поставить лайк'} · {person.likes}
            </Button>
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); action.mutate({ kind: 'wish', message: wish }) }}>
              <label className="block text-sm">Пожелание
                <textarea className="mt-1 block w-full rounded-lg border border-white/15 bg-black/25 p-2" value={wish} onChange={(e) => setWish(e.target.value)} maxLength={300} required />
              </label>
              <Button disabled={!wish.trim() || action.isPending}>Отправить пожелание</Button>
            </form>
          </> : <p className="text-sm text-mist-300">♥ {person.likes}</p>}
          {person.wishes.map((item) => (
            <div key={item.id} className="border-t border-white/10 pt-2">
              <p className="text-xs text-mist-300">{item.author} · {new Date(item.created_at).toLocaleDateString('ru-RU')}</p>
              <p className="whitespace-pre-wrap break-words text-sm">{item.message}</p>
            </div>
          ))}
        </Card>
        {person.id !== me.id && <Card className="space-y-4">
          <h2 className="font-semibold">Подарить</h2>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
            e.preventDefault()
            request.current ||= crypto.randomUUID()
            setPendingGift({ kind: 'coins', amount: Number(coinText), request: request.current })
          }}>
            <label className="block min-w-0 flex-1 text-sm">Сколько монет · у тебя {me.coins}
              <input type="number" min={1} max={me.coins} step={1} className="mt-1 block w-full rounded-lg border border-white/15 bg-black/25 p-2" value={coinText} onChange={(e) => { setCoinText(e.target.value); request.current = '' }} required />
            </label>
            <Button disabled={!coinText || me.coins < 1 || action.isPending || Boolean(pendingGift)}>Поделиться монетами</Button>
          </form>
          {prizes.length > 0 ? <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setPendingGift({ kind: 'prize', id: prizeId }) }}>
            <label className="block min-w-0 flex-1 text-sm">Твой приз
              <select className="mt-1 block w-full rounded-lg border border-white/15 bg-ink-950 p-2" value={prizeId} required onChange={(e) => setPrizeId(e.target.value)}>
                <option value="">Выбери приз</option>
                {prizes.map((prize) => <option key={prize.id} value={prize.id}>{prize.title}</option>)}
              </select>
            </label>
            <Button disabled={!prizeId || action.isPending || Boolean(pendingGift)}>Передать приз</Button>
          </form> : <p className="text-sm text-mist-300">{rewards.isError ? 'Не удалось загрузить твои призы.' : rewards.isLoading ? 'Загружаем призы…' : 'Сейчас нет призов, которые можно передать.'}</p>}
          {pendingGift && <div className="space-y-2 rounded-lg border border-accent/40 p-3">
            <p className="text-sm">Подарить участнику {person.display_name} {pendingGift.kind === 'coins' ? pendingGift.amount + ' 🪙' : '«' + (prizes.find((prize) => prize.id === pendingGift.id)?.title ?? 'Приз') + '»'}?</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={action.isPending} onClick={() => action.mutate(pendingGift)}>Да, подарить</Button>
              <Button variant="ghost" disabled={action.isPending} onClick={() => setPendingGift(null)}>Назад</Button>
            </div>
          </div>}
        </Card>}
        <Card className="space-y-3">
          <h2 className="font-semibold">Выполненные дела</h2>
          {person.history.length === 0 && <p className="text-sm text-mist-300">Здесь появятся завершённые дела.</p>}
          {person.history.map((item) => (
            <div key={item.id} className="flex items-start justify-between gap-2 border-t border-white/10 pt-2">
              <div className="min-w-0">
                <p className="break-words text-sm">{item.title}</p>
                <time className="text-xs text-mist-300" dateTime={item.finished_at}>{new Date(item.finished_at).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: me.family.timezone })}</time>
              </div>
              {(item.coins > 0 || item.xp > 0) && <p className="shrink-0 text-xs text-accent">{item.coins} 🪙 · {item.xp} опыта</p>}
            </div>
          ))}
        </Card>
      </>}
      {action.error && <p role="alert" className="text-sm text-amber-200">{prettyError(action.error)}</p>}
      {notice && <p role="status" className="text-sm text-accent">{notice}</p>}
    </div>
  )
}
