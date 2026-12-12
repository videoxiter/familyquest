import { Link } from 'react-router-dom'
import { RewardArtwork } from '../components/RewardArtwork'
import { RouteArt } from '../components/Camp'
import { TaskArtwork } from '../components/TaskArtwork'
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
          <p className="text-sm text-mist-300">Под картинкой лагеря выбери имя. Предметы этого участника останутся яркими, остальные потускнеют. Нажми «Все», чтобы вернуть общий вид. Коснись предмета, чтобы увидеть владельца и бонус.</p>
          <Link to="/expedition" className="inline-flex min-h-11 items-center text-accent hover:underline">Обустроить лагерь</Link>
        </div>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><TaskArtwork image="dishes" /><h2 className="text-lg font-semibold">Дело на свободную минуту</h2></div>
          <p className="text-sm text-mist-300">На экране «Сегодня» выбери 5, 15 или 30 минут. В подборку попадут дела с указанной длительностью до этого времени. Нажми «Все», чтобы снять ограничение. Кнопки «Мои» и «Очередь» ведут к полным спискам.</p>
          <Link to="/today" className="inline-flex min-h-11 items-center text-accent">Подобрать дело</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><LevelStyleArt reward={{ kind: 'camp', code: 'camp_lantern' }} /><h2 className="text-lg font-semibold">Следующая награда</h2></div>
          <p className="text-sm text-mist-300">Посмотри под шкалой опыта, какой предмет откроется следующим. Каждые 20 опыта за месяц дают награду. Нажми «Получить» и выбери свободное место. Бонус действует до конца месяца, пока предмет в лагере.</p>
          <Link to="/expedition" className="inline-flex min-h-11 items-center text-accent">Посмотреть награду</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="text-lg font-semibold">Лагерь месяца</h2>
          <RouteArt theme="forest" />
          <p className="text-sm text-mist-300">В разделе «Лагерь на следующий месяц» выбери одну из трёх тем. Победившая тема включится 1-го числа. До этой даты голос можно изменить.</p>
          <Link to="/today" className="inline-flex min-h-11 items-center text-accent hover:underline">Проголосовать за лагерь</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="text-lg font-semibold">Месячная открытка</h2>
          <RouteArt theme="space" />
          <p className="text-sm text-mist-300">Закройте вместе 45 ежедневных дел вовремя за месяц. После окончания месяца открытка появится в альбоме. В лагере видны семейный счётчик и личная цель в 8 дней участия.</p>
          <Link to="/album" className="inline-flex min-h-11 items-center text-accent hover:underline">Открыть альбом</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><TaskArtwork image="cooking" /><h2 className="text-lg font-semibold">Награды за дела</h2></div>
          <p className="text-sm text-mist-300">Разница по выполненным делам записана отдельными строками в истории прогресса. В совместных делах цена применяется к каждому участнику.</p>
          <Link to="/progress/history" className="inline-flex min-h-11 items-center text-accent hover:underline">Открыть историю прогресса</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><RewardArtwork illustration="chest" /><h2 className="text-lg font-semibold">Призы за монеты</h2></div>
          <p className="text-sm text-mist-300">Обычные призы доступны по балансу. В «Призах» можно выбрать цель, расположить каталог по цене и обменять накопленные монеты.</p>
          <Link to="/rewards" className="inline-flex min-h-11 items-center text-accent hover:underline">Открыть призы</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><LevelStyleArt reward={{ kind: 'camp', code: 'camp_lantern' }} /><h2 className="text-lg font-semibold">Оформление за опыт</h2></div>
          <p className="text-sm text-mist-300">Флажки, фонари и рамки открываются, когда набирается указанный опыт. Посмотри доступные варианты в «Моём оформлении».</p>
          <Link to="/levels" className="inline-flex min-h-11 items-center text-accent hover:underline">Выбрать оформление</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><TaskArtwork image="book" /><h2 className="text-lg font-semibold">Оценки Алёши</h2></div>
          <p className="text-sm text-mist-300">Открой «Сравнение семьи» → «Записать оценку Алёше». За пятёрку начисляется 10 монет и 12 опыта, за четвёрку — 5 монет и 6 опыта.</p>
          <Link to="/family" className="inline-flex min-h-11 items-center text-accent hover:underline">Записать оценку</Link>
        </Card>
      </div>
    </section>
  )
}
