import { Link, useOutletContext } from 'react-router-dom'
import { addReaction, rpc, prettyError, removeReaction } from '../lib/api'
import { playSound } from '../lib/audio'
import { feedText, relative } from '../lib/format'
import { useAction, useCompanion, useFeed } from '../lib/queries'
import type { FeedItem, Profile } from '../lib/types'
import { Avatar, Card, Empty, SectionTitle, Spinner } from '../components/ui'
import { useState } from 'react'

const EMOJIS = ['🔥', '👏', '😂']

export default function Feed() {
  const me = useOutletContext<Profile>()
  const feed = useFeed()
  const pet = useCompanion()
  const thank = useAction((event: number) => rpc<null>('thank_task', { p_event: event }))
  const count = pet.data?.received ?? 0
  const add = useAction((args: { feedId: number; emoji: string }) =>
    addReaction(args.feedId, me.id, args.emoji),
  )
  const remove = useAction((args: { feedId: number; emoji: string }) =>
    removeReaction(args.feedId, me.id, args.emoji),
  )
  const [error, setError] = useState<string | null>(null)

  async function toggle(item: FeedItem, emoji: string) {
    const mine = item.reactions.some((r) => r.emoji === emoji && r.member === me.id)
    try {
      if (mine) await remove.mutateAsync({ feedId: item.id, emoji })
      else {
        await add.mutateAsync({ feedId: item.id, emoji })
        void playSound('save')
      }
      setError(null)
    } catch (e) {
      setError(prettyError(e))
    }
  }

  return (
    <div className="space-y-4">
      <SectionTitle action={<Link to="/family" className="text-sm text-accent underline">Сравнение семьи</Link>}>
        Что происходит
      </SectionTitle>

      <Card className="space-y-1">
        <h2 className="font-semibold">Мне сказали спасибо · {count}</h2>
        <div className="flex flex-wrap gap-2 text-sm text-amber-200">
          {count >= 1 && <span>💗 Первое спасибо</span>}
          {count >= 5 && <span>🌟 Надёжная опора</span>}
          {count >= 20 && <span>🏆 Сердце семьи</span>}
          {count < 20 && <span>Значки открываются за 1, 5 и 20 благодарностей.</span>}
        </div>
      </Card>
      {thank.isError && <p role="alert">{prettyError(thank.error)}</p>}
      {feed.isError && <button onClick={() => void feed.refetch()}>Не удалось загрузить ленту · Повторить</button>}
      {error && (
        <p className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-sm text-amber-200">
          {error}
        </p>
      )}

      {feed.isLoading && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}

      {feed.data?.length === 0 && <Empty>Пока тихо. Выполни первую задачу — и здесь появится запись.</Empty>}

      <div className="space-y-2">
        {(feed.data ?? []).map((item) => {
          const text = item.kind === 'task_thanks'
            ? 'говорит спасибо за «' + item.payload.title + '» · ' + (item.subject_name ?? 'участник семьи')
            : feedText(item.kind, item.payload)
          const sent = pet.data?.sent.includes(item.id) || (thank.isSuccess && thank.variables === item.id)
          return (
            <Card key={item.id} className="p-3.5">
              <div className="flex gap-3">
                <Avatar emoji={item.actor_emoji ?? '🙂'} color={item.actor_color ?? '#6aa8ff'} src={item.actor_avatar_url} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug">
                    {item.actor_login
                      ? <Link className="font-medium text-accent hover:underline" to={'/family/' + encodeURIComponent(item.actor_login)}>{item.actor_name}</Link>
                      : <span className="font-medium">{item.actor_name ?? 'Кто-то'}</span>}{' '}
                    <span className="text-mist-300">{text}</span>
                  </p>
                  <div className="mt-0.5 text-xs text-mist-500">{relative(item.created_at)}</div>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {item.kind === 'task_thanks' && <span className="thanks-heart" aria-hidden="true">💗</span>}
                    {['task_done','task_late'].includes(item.kind) && item.actor_login && item.actor_login !== me.login &&
                      <button className="min-h-11 rounded-xl bg-rose-300/10 px-3 text-sm text-rose-200"
                        disabled={sent || thank.isPending} onClick={() => thank.mutate(item.id)}>
                        {sent ? '♥ Спасибо отправлено' : '♡ Сказать спасибо'}
                      </button>}
                    {EMOJIS.map((emoji) => {
                      const list = item.reactions.filter((r) => r.emoji === emoji)
                      const mine = list.some((r) => r.member === me.id)
                      return (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => void toggle(item, emoji)}
                          className={
                            'rounded-full border px-2 py-0.5 text-xs transition-colors ' +
                            (mine
                              ? 'border-accent/50 bg-accent-soft text-accent'
                              : 'border-white/10 bg-white/5 text-mist-300 hover:bg-white/10')
                          }
                        >
                          {emoji}
                          {list.length > 0 ? ` ${list.length}` : ''}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
