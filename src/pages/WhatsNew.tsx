import { Link } from 'react-router-dom'
import { RewardArtwork } from '../components/RewardArtwork'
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
          <p className="text-sm text-mist-300">30 минут активной работы стоят 4 монеты. Дела можно расположить по длительности, а призы — по цене.</p>
        </div>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><TaskArtwork image="cooking" /><h2 className="text-lg font-semibold">Время дела</h2></div>
          <p className="text-sm text-mist-300">В «Добавить дело» укажи длительность. В списках выбери «Сначала самые лёгкие» или «Сначала самые трудоёмкие». В ежедневном плане длительность меняется в настройках расписания.</p>
          <Link to="/today" className="inline-flex min-h-11 items-center text-accent hover:underline">Открыть дела</Link>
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
