import { useEffect, useState, useSyncExternalStore } from 'react'
import { offlineState, subscribe, synchronize, resolvePending, prepareOffline } from '../lib/offline'
import { prettyError } from '../lib/api'

export function OfflineSettings() {
  const [text, tell] = useState('')
  const [working, busy] = useState(false)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if ('serviceWorker' in navigator)
      void navigator.serviceWorker.ready
        .then(async (r) => {
          const keys = await caches.keys()
          setReady(keys.some((k) => k.startsWith('familyquest-shell:' + r.scope + ':')))
        })
        .catch(() => setReady(false))
  }, [])
  return (
    <section className="space-y-2 rounded-2xl bg-white/5 p-4 text-sm">
      <h2 className="font-bold">Работа без интернета</h2>
      <p>
        {ready
          ? 'Приложение сохранено на устройстве.'
          : 'Автономный запуск пока не подтверждён. Оставь сайт открытым с доступом к сети.'}
      </p>
      <p>
        Перед поездкой обнови задания, покупки и доску. Чтобы взять с собой фото и обсуждения, открой их заранее.
        Копии сохраняются в этом браузере. На общем устройстве выходи из профиля после синхронизации.
      </p>
      <button
        className="min-h-11 font-bold text-accent"
        disabled={working}
        onClick={async () => {
          busy(true)
          try {
            await synchronize()
            const n = await prepareOffline()
            tell('Копия обновлена. Заданий в списках · ' + n)
          } catch (e) {
            tell(prettyError(e))
          } finally {
            busy(false)
          }
        }}
      >
        {working ? 'Обновляем…' : 'Обновить копию на устройстве'}
      </button>
      {text && <p role="status">{text}</p>}
    </section>
  )
}

export function SyncPanel({ member }: { member: string }) {
  const { queue, offline, syncing, message } = useSyncExternalStore(subscribe, offlineState)
  const list = queue.filter((j) => j.member === member)
  const errors = list.filter((x) => x.error)
  useEffect(() => {
    void synchronize()
    if (!navigator.onLine) return
    // Списки должны открываться без сети и до первого перехода из «Сегодня».
    void prepareOffline().catch(() => {})
  }, [member])
  if (!offline && !list.length && !syncing && !message) return null
  return (
    <details className="mx-auto max-w-6xl bg-ink-950 px-4 text-sm text-amber-100">
      <summary className="cursor-pointer py-3" aria-live="polite">
        {syncing
          ? 'Синхронизация…'
          : offline
            ? 'Без сети · данные на устройстве'
            : errors.length
              ? 'Проверь изменения'
              : 'Синхронизация'}
        {list.length > 0 && ' · ' + list.length + ' в очереди'}
      </summary>
      <div className="space-y-2 pb-3 max-h-[50dvh] overflow-y-auto">
        {message && <p role="status">{message}</p>}
        <p>
          Пока нет связи, видны последние загруженные данные. Изменения отправятся при подключении в открытом
          приложении или при следующем запуске. Награды и уведомления появятся после подтверждения сервером.
        </p>
        <button className="min-h-11 underline" type="button" disabled={syncing} onClick={() => void synchronize()}>
          Проверить связь
        </button>
        {list.map((j) => (
          <div key={j.key} className="rounded-xl bg-white/10 p-3 break-words">
            <b>{j.label}</b> · {new Date(j.time).toLocaleString('ru')}
            {j.error && <p role="alert">{prettyError(j.error)}</p>}
            {j.error && (
              <button
                className="mr-4 min-h-11 underline"
                disabled={syncing}
                onClick={() => void resolvePending(j, false)}
              >
                Повторить
              </button>
            )}
            <button className="min-h-11 underline" disabled={syncing} onClick={() => void resolvePending(j, true)}>
              Убрать изменения записи
            </button>
          </div>
        ))}
      </div>
    </details>
  )
}
