import { Link } from 'react-router-dom'
import { prettyError } from '../lib/api'
import { dayLabel, plural } from '../lib/format'
import { useRouteVote } from '../lib/queries'
import { ROUTE_THEMES, type RouteBallot } from '../lib/routeThemes'
import { RouteArt } from './Camp'
import { Card } from './ui'

export function RouteVote({ memberId, ballot, failed }: {
  memberId: string; ballot?: RouteBallot; failed: boolean
}) {
  const vote = useRouteVote(memberId)

  return (
    <Card className="camp-panel space-y-3">
      <h2 className="font-semibold">Куда отправимся дальше?</h2>
      {ballot ? (
        <>
          <p className="text-sm text-mist-300">Новая тема с {dayLabel(ballot.week_start)}. У каждого один голос, его можно изменить до начала недели.</p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Темы маршрута">
            {ballot.options.map(({ theme, votes }) => {
              const picked = ballot.my_vote === theme
              return (
                <button key={theme} type="button" className="route-vote-option" aria-pressed={picked}
                  disabled={vote.isPending} onClick={() => {
                    if (!picked) vote.mutate({ week: ballot.week_start, theme })
                  }}>
                  <RouteArt theme={theme} />
                  <span className="route-vote-label">
                    <strong>{ROUTE_THEMES[theme].title}</strong>
                    <span>{votes} {plural(votes, 'голос', 'голоса', 'голосов')}</span>
                  </span>
                </button>
              )
            })}
          </div>
          <p className="text-xs text-mist-300">При равном счёте или без голосов побеждает первый вариант.</p>
          <p role="status" className="text-sm text-accent">
            {vote.isPending ? 'Сохраняем голос…' : vote.isError ? prettyError(vote.error) : ballot.my_vote ? `Твой голос: «${ROUTE_THEMES[ballot.my_vote].title}»` : ''}
          </p>
        </>
      ) : <p className="text-sm text-mist-300">{failed ? 'Не удалось загрузить голосование.' : 'Загружаем темы…'}</p>}
      <Link to="/album" className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">Открыть альбом открыток</Link>
    </Card>
  )
}
