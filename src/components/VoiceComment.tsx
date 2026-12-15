import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { prettyError, rpc } from '../lib/api'

function wav(samples: Uint8Array) {
  const data = new DataView(new ArrayBuffer(44 + samples.length))
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) data.setUint8(at + i, s.charCodeAt(i))
  }
  text(0, 'RIFF')
  data.setUint32(4, 36 + samples.length, true)
  text(8, 'WAVEfmt ')
  data.setUint32(16, 16, true)
  data.setUint16(20, 1, true)
  data.setUint16(22, 1, true)
  data.setUint32(24, 16000, true)
  data.setUint32(28, 32000, true)
  data.setUint16(32, 2, true)
  data.setUint16(34, 16, true)
  text(36, 'data')
  data.setUint32(40, samples.length, true)
  new Uint8Array(data.buffer, 44).set(samples)
  return new Blob([data.buffer], { type: 'audio/wav' })
}
function Player({ clip }: { clip: Blob }) {
  const ref = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const audio = ref.current!,
      url = URL.createObjectURL(clip)
    audio.src = url
    return () => {
      audio.pause()
      audio.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
  }, [clip])
  return <audio aria-label="Голосовой комментарий" className="w-full max-w-sm my-2" controls ref={ref} />
}
async function convert(source: Blob) {
  const ctx = new OfflineAudioContext(1, 1, 16000)
  const buffer = await ctx.decodeAudioData(await source.arrayBuffer())
  const length = Math.min(480000, buffer.length)
  if (length < 3200) throw Error('Запись слишком короткая')
  const pcm = new DataView(new ArrayBuffer(length * 2))
  const channel = buffer.getChannelData(0)
  for (let i = 0; i < length; i++)
    pcm.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, channel[i])) * 32767), true)
  const bytes = new Uint8Array(pcm.buffer)
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return { clip: wav(bytes), data: btoa(raw), key: crypto.randomUUID() }
}
function useVoice(task: string) {
  const client = useQueryClient()
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  async function call(args: Record<string, unknown>) {
    wait(true)
    warn('')
    try {
      const result = await rpc<string>('task_voice', { p_task: task, ...args })
      if (args.p_op !== 'read') await client.invalidateQueries({ queryKey: ['journal'] })
      return result
    } catch (e) {
      warn(prettyError(e))
    } finally {
      wait(false)
    }
  }
  return { call, busy, error, warn }
}
export function VoiceMessage({
  task,
  entry,
  own,
  seconds,
}: {
  task: string
  entry: number
  own: boolean
  seconds: string
}) {
  const { call, busy, error } = useVoice(task)
  const [clip, setClip] = useState<Blob>()
  return (
    <fieldset disabled={busy} className="min-w-0">
      {clip ? (
        <Player clip={clip} />
      ) : (
        <button
          className="hc"
          type="button"
          onClick={async () => {
            const data = await call({ p_op: 'read', p_entry: entry })
            if (data) setClip(wav(Uint8Array.from(atob(data), (c) => c.charCodeAt(0))))
          }}
        >
          Загрузить запись · {seconds} с
        </button>
      )}
      {own && (
        <button
          type="button"
          className="underline min-h-11 px-2"
          onClick={() => {
            if (confirm('Удалить голосовой комментарий?')) void call({ p_op: 'remove', p_entry: entry })
          }}
        >
          Удалить запись
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  )
}
export function VoiceComment({ task }: { task: string }) {
  const { call, error, busy, warn } = useVoice(task)
  const [state, change] = useState<'idle' | 'asking' | 'recording' | 'processing'>('idle')
  const [seconds, tick] = useState(0)
  const [draft, setDraft] = useState<Awaited<ReturnType<typeof convert>>>()
  const session = useRef(0)
  const finish = useRef<(cancel: boolean) => void>(() => {})
  useEffect(() => {
    const hide = () => {
      if (document.hidden) finish.current(false)
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      session.current++
      finish.current(true)
    }
  }, [])
  async function start() {
    const id = ++session.current
    warn('')
    tick(0)
    change('asking')
    let stream: MediaStream | undefined
    const release = () => stream?.getTracks().forEach((t) => t.stop())
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (session.current !== id || document.hidden) {
        release()
        if (session.current === id) change('idle')
        return
      }
      const rec = new MediaRecorder(stream)
      const chunks: Blob[] = []
      let cancelled = false
      const started = Date.now()
      const timer = window.setInterval(() => tick(Math.min(30, Math.floor((Date.now() - started) / 1000))), 200)
      const limit = window.setTimeout(() => finish.current(false), 30000)
      const cleanup = () => {
        clearInterval(timer)
        clearTimeout(limit)
        release()
        if (session.current === id) finish.current = () => {}
      }
      finish.current = (cancel) => {
        cancelled = cancel
        if (rec.state !== 'inactive') rec.stop()
        cleanup()
        if (!cancel) change('processing')
      }
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      rec.onerror = () => {
        if (session.current !== id) return
        cancelled = true
        cleanup()
        warn('Запись прервалась. Попробуй ещё раз')
        change('idle')
      }
      rec.onstop = async () => {
        cleanup()
        if (id !== session.current || cancelled) return
        change('processing')
        try {
          const draft = await convert(new Blob(chunks, { type: rec.mimeType }))
          if (id === session.current) setDraft(draft)
        } catch {
          warn('Не удалось прочитать запись. Запиши несколько секунд ещё раз')
        } finally {
          if (id === session.current) change('idle')
        }
      }
      try {
        rec.start()
      } catch (e) {
        cleanup()
        throw e
      }
      change('recording')
    } catch {
      release()
      if (id === session.current) {
        change('idle')
        warn('Нет доступа к микрофону. Проверь разрешение браузера и подключение микрофона')
      }
    }
  }
  if (
    !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === 'undefined' ||
    typeof OfflineAudioContext === 'undefined'
  )
    return <small>В этом браузере нет записи с микрофона. Можно написать комментарий.</small>
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-2 rounded-xl bg-black/10 p-3">
      {draft ? (
        <>
          <Player clip={draft.clip} />
          <small>Проверь запись перед отправкой</small>
        </>
      ) : null}
      <div className="hrow">
        {draft ? (
          <button
            className="hc prime"
            type="button"
            onClick={async () => {
              if (await call({ p_op: 'send', p_data: draft.data, p_request: draft.key })) setDraft(undefined)
            }}
          >
            {busy ? 'Отправляем…' : 'Отправить голосовое'}
          </button>
        ) : state === 'recording' ? (
          <>
            <span className="text-rose-300">● {seconds} / 30 с</span>
            <button className="hc" type="button" onClick={() => finish.current(false)}>
              Остановить
            </button>
          </>
        ) : state === 'idle' ? (
          <button className="hc" type="button" onClick={() => void start()}>
            🎙 Записать голосовое
          </button>
        ) : (
          <span role="status">{state === 'asking' ? 'Ожидаем разрешения микрофона…' : 'Готовим запись…'}</span>
        )}
        {state === 'idle' && !draft && <small>до 30 секунд</small>}
        {(draft || state === 'recording' || state === 'asking') && (
          <button
            className="hc"
            type="button"
            onClick={() => {
              session.current++
              finish.current(true)
              finish.current = () => {}
              setDraft(undefined)
              warn('')
              change('idle')
            }}
          >
            Отменить запись
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  )
}
