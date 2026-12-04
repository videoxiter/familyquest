import { Link } from 'react-router-dom'
import { LevelStyleArt } from '../components/LevelStyle'
import { NewsArt } from '../components/WhatsNewBanner'
import { Card } from '../components/ui'

export default function WhatsNew() {
  return (
    <section className="space-y-5">
      <Link to="/today" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Вернуться в лагерь</Link>
      <header className="camp-news-hero">
        <NewsArt />
        <div className="space-y-2 px-4 py-4">
          <h1 className="text-2xl font-bold text-amber-100">Что нового</h1>
          <p className="text-sm text-mist-300">Собирай оформление лагеря, флажки и рамки профиля, пока растёт твой опыт.</p>
        </div>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="camp-panel space-y-3">
          <h2 className="text-lg font-semibold">Как открыть награду</h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-mist-300">
            <li>Зайди в «Прогресс» и нажми «Карта уровней».</li>
            <li>На карте посмотри, что открывается на каждом уровне и сколько опыта осталось.</li>
            <li>Когда наберёшь нужный опыт, награда появится в списке «Моё оформление».</li>
          </ol>
          <figure className="camp-news-example flex items-start gap-3">
            <LevelStyleArt reward={{ kind: 'flag', code: 'flag_first' }} />
            <figcaption className="text-sm"><strong className="block">Флажок «Первая тропа»</strong>
              <span className="text-mist-300">Открывается на 2 уровне.</span>
            </figcaption>
          </figure>
          <Link to="/levels" className="inline-flex min-h-11 items-center text-accent hover:underline">Открыть карту уровней</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="text-lg font-semibold">Как выбрать оформление</h2>
          <p className="text-sm text-mist-300">В «Моём оформлении» выбери открытый вариант. Он сохранится в аккаунте. Менять оформление можно сколько угодно, монеты не тратятся.</p>
          <dl className="space-y-2 text-sm text-mist-300">
            <div><dt className="font-semibold text-mist-100">Оформление лагеря</dt><dd>Фонари, сияние или звёзды появятся поверх сцены, которую выбрала семья.</dd></div>
            <div><dt className="font-semibold text-mist-100">Флажок</dt><dd>Виден в Лагере и на твоей странице.</dd></div>
            <div><dt className="font-semibold text-mist-100">Рамка профиля</dt><dd>Оформляет карточку профиля, сохраняя твой аватар.</dd></div>
          </dl>
          <Link to="/today" className="inline-flex min-h-11 items-center text-accent hover:underline">Посмотреть Лагерь</Link>
        </Card>
      </div>
    </section>
  )
}
