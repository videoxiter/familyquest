import { useState } from 'react'
import { Link } from 'react-router-dom'
import { RELEASE_NEWS } from '../lib/releaseNews'
import { RouteSceneMotion } from './RouteSceneMotion'

export function NewsArt() {
  if (RELEASE_NEWS.scene) return (
    <span className="camp-news-art" data-route-theme={RELEASE_NEWS.scene}>
      <span className="route-scene-panel">
        <img src={RELEASE_NEWS.illustration} width="960" height="640" alt="" />
        <RouteSceneMotion theme={RELEASE_NEWS.scene} />
      </span>
      <span className="route-atmosphere" aria-hidden="true" />
    </span>
  )
  return (
    <span className="camp-news-art">
      <img src={RELEASE_NEWS.illustration} width="840" height="560" alt="" />
      <span className="camp-news-glow" aria-hidden="true" />
    </span>
  )
}

export function WhatsNewBanner({ memberId }: { memberId: string }) {
  const key = `fq:news:${memberId}:${RELEASE_NEWS.id}`
  const [visible, setVisible] = useState(() => {
    try { return localStorage.getItem(key) !== 'seen' } catch { return true }
  })
  function dismiss() {
    setVisible(false)
    try { localStorage.setItem(key, 'seen') } catch { /* Плашка скрыта до перезагрузки. */ }
  }
  if (!visible) return null

  return (
    <section className="camp-news animate-pop" aria-label="Что нового">
      <NewsArt />
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-amber-100">Что нового</h2>
        <p className="mt-0.5 text-sm text-mist-100">{RELEASE_NEWS.title}</p>
        <Link to="/whats-new" onClick={dismiss} className="inline-flex min-h-11 items-center font-medium text-amber-200 hover:underline">Подробнее</Link>
      </div>
      <button type="button" className="min-h-11 min-w-11 self-start rounded-xl text-xl text-mist-300 hover:bg-white/10"
        aria-label="Закрыть плашку «Что нового»" onClick={dismiss}>×</button>
    </section>
  )
}
