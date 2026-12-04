import { Link } from 'react-router-dom'
import { TaskArtwork } from '../components/TaskArtwork'
import { NewsArt } from '../components/WhatsNewBanner'
import { Card } from '../components/ui'
import { QUICK_TASK_WEIGHT } from '../lib/campChoices'

export default function WhatsNew() {
  return (
    <section className="space-y-5">
      <Link to="/today" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Вернуться в лагерь</Link>
      <header className="camp-news-hero">
        <NewsArt />
        <div className="space-y-2 px-4 py-4">
          <h1 className="text-2xl font-bold text-amber-100">Что нового</h1>
          <p className="text-sm text-mist-300">В Лагере теперь можно сразу выбрать, за какое открытое дело взяться.</p>
        </div>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="camp-panel space-y-3">
          <h2 className="text-lg font-semibold">Как выбрать дело</h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-mist-300">
            <li>На экране «Сегодня» найди «Три дела на выбор».</li>
            <li>Для свободного дела нажми «Взять дело». Если оно уже у тебя, отметь, когда закончишь.</li>
            <li>В карточке «Вместе» нажми «Присоединиться». Когда закончишь свою часть, нажми «Моя часть готова».</li>
          </ol>
          <figure className="camp-news-example flex items-start gap-3">
            <TaskArtwork image="dishes" />
            <figcaption className="text-sm"><strong className="block">Например, помыть посуду</strong>
              <span className="text-mist-300">Если посуда свободна, её можно взять прямо из Лагеря.</span>
            </figcaption>
          </figure>
          <Link to="/today" className="inline-flex min-h-11 items-center text-accent hover:underline">Выбрать дело в Лагере</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="text-lg font-semibold">Какие дела попадают в подборку</h2>
          <dl className="space-y-2 text-sm text-mist-300">
            <div><dt className="font-semibold text-mist-100">Быстрое</dt><dd>Дело с оценкой от 1 до {QUICK_TASK_WEIGHT} монет. Оценка помогает подобрать дело, время выполнения не измеряется.</dd></div>
            <div><dt className="font-semibold text-mist-100">Обычное</dt><dd>Другое дело из твоего списка или из общей очереди.</dd></div>
            <div><dt className="font-semibold text-mist-100">Вместе</dt><dd>Открытое совместное дело, в котором можно участвовать сегодня.</dd></div>
          </dl>
          <p className="text-sm text-mist-300">Если подходящего дела сейчас нет, карточка сообщит об этом.</p>
        </Card>
      </div>
      <Card className="camp-panel space-y-3">
        <h2 className="text-lg font-semibold">Что делать, если нажал случайно</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-mist-300">
          <li>В карточке взятого дела нажми «Вернуть в бэклог». Оно станет доступно остальным.</li>
          <li>Если поспешил отправить дело на проверку, нажми «Вернуть в работу» и продолжи.</li>
          <li>Если дело уже закрыто, его вернёт Папа. Начисленные монеты спишутся в пределах остатка с записью в журнале. Опыт сохранится.</li>
        </ol>
      </Card>
    </section>
  )
}
