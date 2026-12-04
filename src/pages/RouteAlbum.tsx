import { Link, useOutletContext } from 'react-router-dom'
import { RouteArt } from '../components/Camp'
import { Button, Card, Spinner } from '../components/ui'
import { dayLabel, plural } from '../lib/format'
import { useRouteAlbum } from '../lib/queries'
import { ROUTE_THEMES } from '../lib/routeThemes'
import type { Profile } from '../lib/types'

export default function RouteAlbum() {
  const { id } = useOutletContext<Profile>()
  const album = useRouteAlbum(id)

  return (
    <section className="space-y-5">
      <header className="space-y-1">
        <Link to="/today" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Вернуться в лагерь</Link>
        <h1 className="text-2xl font-bold">Альбом открыток</h1>
        <p className="max-w-prose text-sm text-mist-300">Открытка появится после окончания недели и проверки дел. Семье нужно закрыть в срок 80% ежедневных дел и выполнить хотя бы половину плана минимум в 5 дней.</p>
      </header>
      {album.isLoading && <div className="py-5"><Spinner /></div>}
      {album.isError && <Card>
        <p role="alert" className="mb-2">Не удалось загрузить открытки.</p>
        <Button onClick={() => void album.refetch()} disabled={album.isFetching}>Повторить</Button>
      </Card>}
      {album.isSuccess && album.data.length === 0 && <Card className="camp-panel">Здесь будет открытка, когда семья пройдёт первый маршрут.</Card>}
      <div className="route-album-grid">
        {album.data?.map(postcard => (
          <article className="route-postcard" key={postcard.week_start}>
            <RouteArt theme={postcard.theme} />
            <div className="space-y-3 p-4">
              <div>
                <p className="text-xs text-mist-300">{dayLabel(postcard.week_start)} — {dayLabel(postcard.week_end)} · {postcard.week_end.slice(0, 4)}</p>
                <h2 className="text-xl font-semibold">{ROUTE_THEMES[postcard.theme].title}</h2>
              </div>
              <p className="text-sm text-mist-100">Семья закрыла в срок {postcard.done} из {postcard.planned} дел.</p>
              <ul aria-label="Вклад участников" className="space-y-1 border-t border-white/10 pt-2">
                {postcard.members.map((member, index) => (
                  <li key={index} className="flex flex-wrap justify-between gap-x-3 text-sm">
                    <span className="break-words font-medium">{member.name}</span>
                    <span className="text-mist-300">{member.tasks} {plural(member.tasks, 'дело', 'дела', 'дел')} · {member.days} {plural(member.days, 'день', 'дня', 'дней')}</span>
                  </li>
                ))}
              </ul>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
