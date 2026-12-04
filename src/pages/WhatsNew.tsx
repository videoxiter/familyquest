import { Link } from 'react-router-dom'
import { TaskArtwork } from '../components/TaskArtwork'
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
          <p className="text-sm text-mist-300">Проверка дел теперь в Лагере, а уведомления можно настроить под себя.</p>
        </div>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="camp-panel space-y-3">
          <h2 className="text-lg font-semibold">Проверка дел для Папы</h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-mist-300">
            <li>Открой «Сегодня» и найди «На проверку Папе».</li>
            <li>Посмотри, кто сделал дело, кто помогал и сколько монет получит каждый. Если дел несколько, нажми «Показать все дела».</li>
            <li>Нажми «Одобрить». Если нужно исправить дело, нажми «Вернуть» и напиши, что поправить.</li>
          </ol>
          <figure className="camp-news-example flex items-start gap-3">
            <TaskArtwork image="dishes" />
            <figcaption className="text-sm"><strong className="block">Помыть посуду</strong>
              <span className="text-mist-300">Исполнитель · 5 монет<br />Помощник · 3 монеты</span>
            </figcaption>
          </figure>
          <Link to="/today" className="inline-flex min-h-11 items-center text-accent hover:underline">Открыть Лагерь</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="text-lg font-semibold">Меньше уведомлений, если хочется</h2>
          <p className="text-sm text-mist-300">Открой шестерёнку, найди «Уведомления семьи» и выбери, что получать. Выбор сохраняется сразу.</p>
          <dl className="space-y-2 text-sm text-mist-300">
            <div><dt className="font-semibold text-mist-100">Все действия</dt><dd>Каждое игровое событие приходит сразу.</dd></div>
            <div><dt className="font-semibold text-mist-100">Только важные</dt><dd>Назначения, проверка твоих дел, Красная кнопка и твои призы.</dd></div>
            <div><dt className="font-semibold text-mist-100">Сводка за день</dt><dd>Одно сообщение около 20:00 по времени семьи, если были события.</dd></div>
          </dl>
          <Link to="/settings" className="inline-flex min-h-11 items-center text-accent hover:underline">Открыть настройки</Link>
        </Card>
      </div>
    </section>
  )
}
