import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { rpc, prettyError } from '../lib/api'

export function usePhotos(member: string, board: boolean, enabled: boolean) {
  return useQuery({
    queryKey: ['photos', member, board],
    queryFn: () => rpc<Record<string, string>>('shopping_media', { p_board: board }),
    enabled,
    refetchInterval: 20000,
    staleTime: 0,
    gcTime: 0,
    retry: 1,
  })
}

async function compress(file: File) {
  if (file.size > 24 * 1024 * 1024) throw Error('Выбери снимок до 24 МБ')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error('Не удалось открыть снимок. Попробуй JPEG или PNG')
  })
  try {
    const c = document.createElement('canvas'),
      ctx = c.getContext('2d')!
    for (const edge of [1080, 800, 540]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
      c.width = Math.max(1, Math.round(bitmap.width * scale))
      c.height = Math.max(1, Math.round(bitmap.height * scale))
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.drawImage(bitmap, 0, 0, c.width, c.height)
      const photo = c.toDataURL('image/jpeg', 0.78)
      if (photo.startsWith('data:image/jpeg;base64,') && photo.length <= 400023) return photo
    }
    throw Error('Выбери снимок поменьше')
  } finally {
    bitmap.close()
  }
}
export function ProductPhoto({
  item,
  board = false,
  editable = true,
  version,
  title,
}: {
  item: string
  board?: boolean
  editable?: boolean
  version?: string
  title: string
}) {
  const client = useQueryClient()
  const [draft, setDraft] = useState<{ src: string; version?: string }>()
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const [large, expand] = useState(false)
  const container = useRef<HTMLFieldSetElement>(null)
  const [near, load] = useState(false)
  useEffect(() => {
    if (!container.current || near || !version) return
    if (!window.IntersectionObserver) {
      load(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) load(true)
      },
      { rootMargin: '400px' },
    )
    observer.observe(container.current)
    return () => observer.disconnect()
  }, [near, version])
  const args = { p_board: board, p_item: item, p_version: version ?? null }
  const photo = useQuery({
    queryKey: ['product-photo', board, item, version],
    queryFn: () => rpc<string>('shopping_media', { ...args, p_op: 'read' }),
    enabled: !!version && near,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  })
  async function save(op: 'save' | 'remove') {
    if (op === 'remove' && !confirm('Удалить фото товара для всей семьи?')) return
    setBusy(true)
    warn('')
    try {
      await rpc('shopping_media', {
        ...args,
        p_op: op,
        p_version: op === 'save' ? (draft?.version ?? null) : version,
        p_data: op === 'save' ? draft?.src.split(',')[1] : null,
      })
      setDraft(undefined)
      expand(false)
    } catch (e) {
      warn(prettyError(e))
    } finally {
      await client.invalidateQueries({ queryKey: ['photos'] })
      setBusy(false)
    }
  }
  const src = draft?.src ?? (version && photo.data ? 'data:image/jpeg;base64,' + photo.data : '')
  return (
    <fieldset ref={container} disabled={busy} className="min-w-0 space-y-2">
      {version && !src && !photo.isError && <small>Загрузка фото…</small>}
      {src && (
        <button
          type="button"
          className="block max-w-full"
          aria-expanded={large}
          aria-label={(large ? 'Свернуть' : 'Увеличить') + ' фото товара ' + title}
          onClick={() => expand(!large)}
        >
          <img
            className={'rounded-xl object-contain ' + (large ? 'max-h-[70vh] w-full' : 'h-28 w-28 bg-black/15')}
            src={src}
            alt={title}
          />
        </button>
      )}
      {photo.isError && (
        <button type="button" className="underline min-h-11" onClick={() => void photo.refetch()}>
          Загрузить фото повторно
        </button>
      )}
      {editable && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-accent">
          {draft ? (
            <>
              <button type="button" className="min-h-11 font-bold" onClick={() => void save('save')}>
                Сохранить фото
              </button>
              <button
                type="button"
                className="min-h-11"
                onClick={() => {
                  setDraft(undefined)
                  warn('')
                }}
              >
                Отменить
              </button>
            </>
          ) : (
            <>
              <label className="relative cursor-pointer py-3 rounded-lg focus-within:ring-2">
                {version ? 'Заменить фото' : '＋ Фото товара'}
                <input
                  type="file"
                  accept="image/*"
                  aria-label="Фото товара"
                  className="absolute inset-0 w-full opacity-0 cursor-pointer"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (!file) return
                    setBusy(true)
                    warn('')
                    try {
                      setDraft({ src: await compress(file), version })
                      expand(true)
                    } catch (e) {
                      warn(prettyError(e))
                    } finally {
                      setBusy(false)
                    }
                  }}
                />
              </label>
              {version && (
                <button type="button" className="min-h-11" onClick={() => void save('remove')}>
                  Удалить фото
                </button>
              )}
            </>
          )}
        </div>
      )}
      {busy && <small role="status">Обрабатываем фото…</small>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  )
}
