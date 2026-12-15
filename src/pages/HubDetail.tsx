import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { VoiceComment, VoiceMessage } from '../components/VoiceComment'
import { rpc, prettyError } from '../lib/api'
import { useAction } from '../lib/queries'
import type { Profile } from '../lib/types'

type EventRow = {
  id: number
  kind: string
  body: string
  checked: boolean
  own: boolean
  name: string
  stamp: string
}
import { effects } from '../lib/taskEffects'

async function jpeg(file: File) {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height))
  canvas.width = bitmap.width * scale
  canvas.height = bitmap.height * scale
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.6)
}

export function HubDetail({
  id,
  me,
  edit,
  open,
  mine,
  effect,
}: {
  id: string
  me: Profile
  edit: boolean
  open: boolean
  mine: boolean
  effect?: string
}) {
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const query = useQuery({
    queryKey: ['journal', me.id, id],
    queryFn: () => rpc<EventRow[]>('hub_detail', { p_id: id }),
    gcTime: 0,
    refetchInterval: 20000,
    retry: false,
  })
  const action = useAction(({ op, value }: { op: string; value: string }) =>
    rpc('hub_detail', { p_id: id, p_op: op, p_value: value }),
  )
  async function send(op: string, value: string) {
    setError('')
    try {
      await action.mutateAsync({ op, value })
      if (op === 'Комментарий' || op === 'Шаг') setBody('')
    } catch (e) {
      setError(prettyError(e))
    }
  }
  return (
    <fieldset disabled={action.isPending} className="space-y-2 min-w-0">
      {edit && open && (
        <label>
          Влияние на 3D-дом{' '}
          <select className="hc" value={effect ?? ''} onChange={(e) => void send('effect', e.target.value)}>
            {Object.entries(effects).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      <h3>Шаги и обсуждение</h3>
      <small>
        Доступны автору, текущему исполнителю и администраторам семьи. При передаче дела новый исполнитель увидит
        историю.
      </small>
      <input
        className="hc w-full"
        aria-label="Текст шага или комментария"
        placeholder="Напиши шаг или комментарий"
        maxLength={500}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="hrow">
        {open && (
          <button className="hc" disabled={!body.trim()} onClick={() => void send('Шаг', body)}>
            + Шаг
          </button>
        )}
        <button className="hc" disabled={!body.trim()} onClick={() => void send('Комментарий', body)}>
          Отправить
        </button>
        <button className="hc" onClick={() => void send('Спасибо', 'Спасибо за помощь! ❤️')}>
          ♡ Спасибо
        </button>
      </div>
      {query.isSuccess && <VoiceComment key={id} task={id} />}
      {mine && (
        <label className="block">
          Фото результата · до трёх
          <input
            className="hc w-full"
            type="file"
            accept="image/*"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file)
                try {
                  await send('Фото', await jpeg(file))
                } catch {
                  setError('Не удалось прочитать фото')
                }
            }}
          />
        </label>
      )}
      {(error || query.isError) && <p role="alert">{error || 'История недоступна'}</p>}
      {query.isSuccess &&
        query.data?.map((x) => (
          <div key={x.id} className="border-t border-white/10 py-2">
            <small>
              {x.name || 'Система'} · {new Date(x.stamp).toLocaleString('ru', { timeZone: me.family.timezone })} ·{' '}
              {x.kind}
            </small>
            {x.kind === 'Голос' ? (
              <VoiceMessage task={id} entry={x.id} seconds={x.body} own={x.own} />
            ) : x.kind === 'Фото' ? (
              <img src={x.body} alt="Результат дела" className="max-h-64" />
            ) : x.kind === 'Шаг' ? (
              <label className="block py-2">
                <input
                  type="checkbox"
                  checked={x.checked}
                  disabled={!open}
                  onChange={() => void send('toggle', String(x.id))}
                />{' '}
                {x.body}
              </label>
            ) : (
              <p>{x.body}</p>
            )}
            {x.own && ['Шаг', 'Комментарий', 'Фото'].includes(x.kind) && (
              <button className="underline min-h-11" onClick={() => void send('remove', String(x.id))}>
                Удалить
              </button>
            )}
          </div>
        ))}
    </fieldset>
  )
}
