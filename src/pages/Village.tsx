import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { rpc, prettyError } from '../lib/api'
import { useAction } from '../lib/queries'
import type { Species } from '../components/petModel'
import type { makeVillage } from './villageScene'

import type { Activity, Visitor } from './villageActivities'
const lessons = [
  'Подбросить блин',
  'Вырастить цветок',
  'Подмести дорожку',
  'Провести опыт',
  'Написать картину',
  'Сколотить ящик',
  'Сыграть на барабане',
  'Осмотреть окрестности',
]
export const jobs = [
  'Повар',
  'Садовник',
  'Хранитель порядка',
  'Учёный',
  'Художник',
  'Мастер',
  'Музыкант',
  'Путешественник',
]
const levels = [0, 1, 3, 7, 15, 30]
const ranks = ['Ученик', 'Помощник', 'Умелец', 'Знаток', 'Мастер', 'Наставник']
const prizes = ['Первый флажок', 'Команда', 'Дружная улица', 'Площадь друзей', 'Большой праздник', 'Парад посёлка']
type Village = {
  job: number | null
  revision: number
  species: Species
  points: number[]
  stars: number
  recent: { title: string; earned: string; helpers: number }[]
}
function useVillage(id: string) {
  return useQuery({
    queryKey: ['village', id],
    queryFn: () => rpc<Village>('my_village'),
    refetchInterval: 15000,
    retry: 1,
  })
}
export function VillageSummary({ id }: { id: string }) {
  const { data } = useVillage(id)
  return (
    <Link className="hpanel block" to="/life?tab=story">
      <b>★ {data?.stars ?? '…'} · Звёзды посёлка →</b>
      <small>
        Завершите все этапы, чтобы получить семейную звезду. Каждый, кто сделал хотя бы один этап, получает очко
        выбранной профессии.
      </small>
    </Link>
  )
}
function Walk({
  id,
  job,
  species,
  stars,
  unlocked,
  place,
  visit,
  places,
}: {
  id: string
  job: number | null
  species: Species
  stars: number
  unlocked: number
  place: number
  visit: (i: number) => void
  places: string[]
}) {
  const [enabled, enable] = useState(false)
  const [since, refresh] = useState(0)
  const [solo, alone] = useState(false)
  const [page, show] = useState(0)
  const [activity, act] = useState<Activity>('walk')
  const room = useQuery({
    queryKey: ['living-room', id],
    queryFn: () => rpc<{ guests: Visitor[] }>('living_room'),
    enabled: enabled && !solo,
    staleTime: 0,
    retry: false,
    refetchInterval: 15000,
  })
  const visitors =
    room.isError || room.isPaused || solo || room.dataUpdatedAt < since || !room.isFetchedAfterMount
      ? undefined
      : room.data?.guests
  const count = visitors?.length ?? 0
  const start = page < count ? page : 0
  const [failed, fail] = useState(false)
  const [ready, loaded] = useState<ReturnType<typeof makeVillage> | null>(null)
  const [paused, pause] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [hint, say] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<ReturnType<typeof makeVillage> | null>(null)
  const current = useRef(place)
  useEffect(() => {
    current.current = place
    scene.current?.pick(place)
    say('')
  }, [place])
  useEffect(() => {
    if (!enabled) return
    let live = true
    const surface = canvas.current
    const lost = (event: Event) => {
      event.preventDefault()
      enable(false)
      fail(true)
    }
    surface?.addEventListener('webglcontextlost', lost)
    loaded(null)
    import('./villageScene')
      .then(({ makeVillage }) => {
        if (!live || !canvas.current) return
        scene.current = makeVillage(canvas.current, species, stars, unlocked, job, (i) => {
          if (i * 3 > unlocked) say(places[i] + ' · осталось дел до открытия ' + (i * 3 - unlocked))
          else {
            visit(i)
            say('')
          }
        })
        if (current.current) scene.current.pick(current.current)
        loaded(scene.current)
      })
      .catch(() => {
        if (live) {
          enable(false)
          fail(true)
        }
      })
    return () => {
      live = false
      surface?.removeEventListener('webglcontextlost', lost)
      scene.current?.dispose()
      scene.current = null
    }
  }, [enabled, species, stars, unlocked, visit, job])
  useEffect(() => {
    if (ready) {
      scene.current?.pause(paused)
      scene.current?.view(0, zoom)
    }
  }, [ready, paused, zoom])
  useEffect(() => {
    if (ready) scene.current?.company(visitors?.slice(start, start + 2) ?? [])
  }, [ready, visitors, start])
  useEffect(() => {
    if (ready) scene.current?.activity(activity)
  }, [ready, activity])
  function choose(mode: Activity) {
    act(mode)
    setZoom(mode === 'walk' ? 1 : 3.55)
  }
  return (
    <div className="hpanel space-y-3">
      <div className="hrow justify-between">
        <h2>Прогулка · {places[place]}</h2>
        <button
          className="hc prime"
          onClick={() => {
            fail(false)
            loaded(null)
            setZoom(1)
            act('walk')
            pause(false)
            refresh(Date.now())
            enable(!enabled)
          }}
        >
          {enabled ? 'Вернуться в 2D' : 'Открыть посёлок в 3D'}
        </button>
      </div>
      {failed && <p role="alert">3D недоступно. Выбери место на карте ниже.</p>}
      {enabled && (
        <>
          <canvas
            className="block rounded-2xl w-full aspect-square sm:aspect-[4/3]"
            ref={canvas}
            aria-label="Объёмный посёлок. Места также можно выбрать кнопками под сценой."
          />
          {ready ? (
            <>
              <div className="hrow">
                <button className="hc" aria-pressed={activity === 'walk'} onClick={() => choose('walk')}>
                  Прогулка
                </button>
                <button className="hc" aria-pressed={activity === 'ball'} onClick={() => choose('ball')}>
                  Играть в мяч
                </button>
                {job !== null && (
                  <button className="hc" aria-pressed={activity === 'work'} onClick={() => choose('work')}>
                    {lessons[job]}
                  </button>
                )}
                <button
                  className="hc"
                  onClick={() => {
                    refresh(Date.now())
                    alone(!solo)
                  }}
                >
                  {solo ? 'Позвать друзей' : 'Гулять одному'}
                </button>
                {count > 2 && (
                  <button className="hc" onClick={() => show((start + 2) % (Math.ceil(count / 2) * 2))}>
                    Другие гости
                  </button>
                )}
              </div>
              <div className="hrow">
                <button className="hc" onClick={() => scene.current?.view(-Math.PI / 6, zoom)}>
                  ↶ Влево
                </button>
                <button className="hc" onClick={() => scene.current?.view(Math.PI / 6, zoom)}>
                  Вправо ↷
                </button>
                <button className="hc" onClick={() => setZoom(zoom === 1 ? 2.45 : 1)}>
                  {zoom === 1 ? 'Приблизить' : 'Весь посёлок'}
                </button>
                <button className="hc" onClick={() => pause(!paused)}>
                  {paused ? 'Продолжить' : 'Пауза'}
                </button>
              </div>
              <small>
                {solo
                  ? 'Одиночная прогулка'
                  : room.isError
                    ? 'Гости недоступны'
                    : count
                      ? 'Гостей рядом · ' + Math.min(count - start, 2)
                      : 'Пока без гостей'}{' '}
                ·{' '}
                {activity === 'work' && job !== null ? jobs[job] : activity === 'ball' ? 'Игра в мяч' : 'Прогулка'}
              </small>
            </>
          ) : (
            <p>Строим посёлок…</p>
          )}
          <p role="status">
            {hint || 'Нажми на открытое место или выбери его ниже. Спутник пройдёт туда по дорожкам.'}
          </p>
        </>
      )}
      <small>
        С тобой гуляет твой спутник или Искра. Гости видны по разрешению семьи в гостиной. Игра и занятие проходят
        на этом устройстве, без начисления опыта. Профессия видна только тебе.
      </small>
    </div>
  )
}
export function Village({
  id,
  zone,
  unlocked,
  place,
  visit,
  places,
}: {
  id: string
  zone: string
  unlocked: number
  place: number
  visit: (i: number) => void
  places: string[]
}) {
  const { data, isError, refetch } = useVillage(id)
  const [pick, set] = useState<number>()
  const save = useAction((job: number) => rpc<Village>('my_village', { p_job: job, p_revision: data?.revision }))
  useEffect(() => {
    if (place * 3 > unlocked) visit(0)
  }, [unlocked, place, visit])
  if (!data)
    return isError ? (
      <button className="hc" onClick={() => void refetch()}>
        Повторить загрузку коллекции
      </button>
    ) : null
  const job = pick ?? data.job ?? 0
  const score = data.points[job] || 0
  const rank = levels.filter((n) => score >= n).length - 1
  const next = levels[rank + 1]
  return (
    <>
      <Walk
        id={id}
        job={data.job}
        {...{ species: data.species, stars: data.stars, unlocked, place, visit, places }}
      />
      <details className="hpanel">
        <summary>★ {data.stars} · Семейная коллекция</summary>
        <p>
          Одна звезда за полностью пройденную миссию или проект. Вдоль набережной появятся первые 24 флажка. Всю
          коллекцию сохраняем и после смены недели.
        </p>
        <div className="lifegrid my-3">
          {[1, 3, 6, 10, 16, 24].map((n, i) => (
            <div className="hpanel" key={n}>
              <b className={data.stars >= n ? 'text-amber-200' : ''}>
                {data.stars >= n ? '★' : '☆'} {prizes[i]}
              </b>
              <small>{n} звёзд</small>
            </div>
          ))}
        </div>
        {data.recent.map((r, i) => (
          <p key={i} className="border-t border-white/10 py-2">
            {r.title}
            <small>
              {new Date(r.earned).toLocaleDateString('ru', { timeZone: zone })} · участников с выполненными этапами{' '}
              {r.helpers}
            </small>
          </p>
        ))}
      </details>
      <details className="hpanel" open={data.job === null}>
        <summary>Моя профессия · {data.job === null ? 'Выбрать' : jobs[data.job]}</summary>
        <div className="space-y-3">
          <p>
            Выбери одно направление для своего профиля. За новое подтверждённое дело или участие в завершённой
            миссии с выполненным этапом добавляется одно очко. При смене направления накопленные очки сохраняются.
          </p>
          <div className="hrow">
            {jobs.map((name, i) => (
              <button className="hc" aria-pressed={i === job} key={name} onClick={() => set(i)}>
                {name} · {data.points[i]}
              </button>
            ))}
          </div>
          <h3>
            {jobs[job]} · {ranks[rank]} · {score}
          </h3>
          <progress className="w-full accent-teal-300" value={score} max={next ?? Math.max(30, score)} />
          <small>{next ? 'До следующей ступени · ' + (next - score) : 'Высшая ступень'}</small>
          <div className="hrow">
            {data.job !== job && (
              <button
                className="hc prime"
                disabled={save.isPending}
                onClick={() => save.mutate(job, { onError: () => void refetch() })}
              >
                Выбрать профессию
              </button>
            )}
            <Link
              className="hc"
              to={
                '/den?view=house&zone=' +
                [2, 6, 9, 11, 4, 12, 4, 5][job] +
                '&career=' +
                encodeURIComponent(jobs[job])
              }
            >
              К занятию в доме →
            </Link>
          </div>
          {save.isError && <p role="alert">{prettyError(save.error)}</p>}
        </div>
      </details>
    </>
  )
}
