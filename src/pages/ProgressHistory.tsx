import { Link, useOutletContext } from 'react-router-dom'
import { Empty, Spinner } from '../components/ui'
import { useLedger } from '../lib/queries'
import type { Profile } from '../lib/types'

export default function ProgressHistory() {
  const me = useOutletContext<Profile>()
  const ledger = useLedger(me.id)

  return (
    <section>
      <Link to="/progress" className="inline-block text-sm text-accent underline">← Мой прогресс</Link>
      <h1 className="my-3 text-2xl font-bold">История прогресса</h1>
      {ledger.isError && <p role="alert" className="text-sm text-amber-200">Не удалось загрузить историю.</p>}
      {ledger.isLoading && (
        <div className="flex justify-center py-6">
          <Spinner />
        </div>
      )}
      {ledger.data?.length === 0 && <Empty>Пока пусто. Первая выполненная задача появится здесь.</Empty>}
      <div className="space-y-1.5">
        {(ledger.data ?? []).map((row) => (
          <div
            key={row.id}
            className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2"
          >
            <div className="min-w-0">
              <div className="break-words text-sm">{row.note ?? row.kind}</div>
              <div className="text-xs text-mist-500">
                <time dateTime={row.created_at}>
                  {new Date(row.created_at).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: me.family.timezone })}
                </time>
              </div>
            </div>
            <div className="shrink-0 text-right text-sm">
              {row.coins !== 0 && (
                <div className={row.coins > 0 ? 'font-medium text-accent' : 'text-mist-300'}>
                  {row.coins > 0 ? '+' : ''}
                  {row.coins} 🪙
                </div>
              )}
              {row.xp !== 0 && <div className="text-xs text-mist-500">{row.xp > 0 ? '+' : ''}{row.xp} опыта</div>}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
