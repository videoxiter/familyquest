import { Link } from 'react-router-dom'
import { RouteArt } from '../components/Camp'
import { RewardArtwork } from '../components/RewardArtwork'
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
          <p className="text-sm text-mist-300">Лагерь ожил. Посмотри, как идёт дым из трубы, горит костёр и поднимаются искры.</p>
        </div>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="camp-panel space-y-3">
          <h2 className="text-lg font-semibold">Лесная тропа</h2>
          <RouteArt theme="forest" />
          <p className="text-sm text-mist-300">По ручью бегут блики, а над папоротником мерцают светлячки.</p>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="text-lg font-semibold">Космическая станция</h2>
          <RouteArt theme="space" />
          <p className="text-sm text-mist-300">Посадочные огни вспыхивают вдоль дорожки, а в небе иногда пролетает звезда.</p>
        </Card>
      </div>
      <Card className="camp-panel space-y-3">
        <h2 className="text-lg font-semibold">Где ещё смотреть</h2>
        <div className="flex items-start gap-3">
          <TaskArtwork image="cooking" />
          <p className="text-sm text-mist-300">На картинках дел появились маленькие эффекты: пар над кастрюлей, пузырьки у посуды и вращение барабана стиральной машины.</p>
        </div>
        <div className="flex items-start gap-3">
          <RewardArtwork illustration="chest" reveal />
          <p className="text-sm text-mist-300">При подтверждении приза открывается сундук. После выполнения дела с наградой вспыхивают золотые искры.</p>
        </div>
        <Link to="/album" className="inline-flex min-h-11 items-center text-accent hover:underline">Посмотреть открытки</Link>
        <p className="text-sm text-mist-300">Движение можно отключить в «Настройки → Оформление → Анимация».</p>
        <Link to="/settings" className="inline-flex min-h-11 items-center text-accent hover:underline">Открыть настройки</Link>
      </Card>
    </section>
  )
}
