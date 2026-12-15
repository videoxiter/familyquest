import {LifeBell} from '../components/LifeBell'
import {SyncPanel} from '../components/SyncPanel'
import { usePreferences, tints } from '../lib/preferences'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useMatch, useLocation } from 'react-router-dom'
import clsx from 'clsx'
import { useQueryClient } from '@tanstack/react-query'
import { settleDailyBonus, signOut } from '../lib/api'
import { playFeedback, scopeAudioSettings } from '../lib/audio'
import { useProfile } from '../lib/queries'
import { Avatar, Button, Spinner } from '../components/ui'
import { SectionHelp } from '../components/SectionHelp'
import { LevelUp } from '../components/LevelUp'
import { PalLink } from '../components/Animal'
import { WhatsNewBanner } from '../components/WhatsNewBanner'

export default function Layout() {
  const profile = useProfile()
  const pals = useMatch('/pals')
  const holidays = useMatch('/holidays')
  const den = useMatch('/den')
  const winter = useMatch('/winter')
  const pulse = useMatch('/pulse')
  const guide = useMatch('/how-to-play')
  const camp = useMatch('/today')
  const location=useLocation()
  const view=new URLSearchParams(location.search).get('view')
  const hub=camp && view!=='game'
  const expedition = useMatch('/expedition')
  const album = useMatch('/album')
  const life = useMatch('/life')
  const news = useMatch('/whats-new')
  const levelMap = useMatch('/levels')
  const queryClient = useQueryClient()
  const member = profile.data?.id
  const prefs = usePreferences(member,true).data
  const palette = tints[prefs?.tint ?? 'blue']
  useEffect(()=>{
    if (!member || !prefs?.home) return
    try { localStorage.setItem('fq:home:'+member,prefs.home) } catch { /* Профиль доступен и без локальной копии. */ }
  },[member,prefs?.home])
  const date = profile.data?.today
  const [celebrate, setCelebrate] = useState<{ idx: number; name: string } | null>(null)
  const previousLevel = useRef<number | null>(null)

  useEffect(() => {
    scopeAudioSettings(member ?? null)
    return () => scopeAudioSettings(null)
  }, [member])

  useEffect(() => {
    if (!member || !date) return
    let active = true
    void settleDailyBonus().then((coins) => {
      if (active && coins > 0) void queryClient.invalidateQueries({ queryKey: ['profile'] })
    }).catch(() => undefined)
    return () => { active = false }
  }, [member, date, queryClient])

  // Ловим повышение уровня между обновлениями профиля.
  useEffect(() => {
    const level = profile.data?.level
    if (!level) return
    if (previousLevel.current !== null && level.idx > previousLevel.current) {
      setCelebrate({ idx: level.idx, name: level.name })
      void playFeedback('levelup', 'level_up', profile.data?.login ?? null)
    }
    previousLevel.current = level.idx
  }, [profile.data])

  if (profile.isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner />
      </div>
    )
  }

  if (profile.isError && !profile.data) {
    return (
      <div role="alert" className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <p>Не удалось загрузить профиль. Проверь подключение к интернету.</p>
        <Button onClick={() => void profile.refetch()}>Повторить</Button>
        <Button variant="ghost" onClick={() => void signOut()}>Выйти</Button>
      </div>
    )
  }

  if (!profile.data) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-mist-300">
          Аккаунт есть, но профиля в семье нет. Нужен код приглашения от родителя.
        </p>
        <Button variant="ghost" onClick={() => void signOut()}>
          Выйти
        </Button>
      </div>
    )
  }

  const me = profile.data
  const isAdmin = me.role === 'admin'

  const tabs = [
    {to:'/today?view=home',label:'Главная',icon:'⌂'},
    {to:'/today?view=tasks',label:'Задания',icon:'☷'},
    {to:'/today?view=create',label:'Создать',icon:'＋'},
    {to:'/today?view=world',label:'Наш мир',icon:'✧'},
    {to:'/today?view=more',label:'Ещё',icon:'•••'},
  ]

  return (
    <div style={{'--color-accent':palette[1], '--color-accent-soft':palette[2]} as React.CSSProperties} className={clsx('min-h-dvh', (camp || expedition) && 'winter-camp-page')}>
      <header className="safe-top sticky top-0 z-10 border-b border-white/10 bg-ink-950/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-3 sm:gap-3">
          <NavLink
            to="/progress"
            aria-label="Открыть мой прогресс"
            className="flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Avatar emoji={me.emoji} color={me.color} src={me.avatar_url} size="sm" />
          </NavLink>
          <div className="min-w-0 flex-1">
            <NavLink to="/progress" className="block truncate rounded text-sm font-semibold hover:underline" aria-label={`Мой прогресс · ${me.display_name}`}>
              {me.display_name}
            </NavLink>
            <NavLink to="/levels" className="block truncate rounded text-xs text-accent hover:underline" aria-label="Уровни и опыт">
              {me.level.name} · {me.level.idx} ур.
              {me.streak > 1 ? (
                <>
                  {' · '}
                  <span className="anim-flame">🔥 {me.streak}</span>
                </>
              ) : null}
            </NavLink>
          </div>
          <SectionHelp />
          <NavLink to="/feed" className="top-icon" aria-label="Лента событий">💬</NavLink>
          <LifeBell id={me.id}/>
          <NavLink to="/settings" aria-label="Настройки" className="flex min-h-11 shrink-0 items-center rounded-lg px-2 text-accent hover:bg-accent-soft">
            <span aria-hidden="true">⚙</span>
          </NavLink>
          <div className="text-right">
            <div className="text-sm font-semibold text-accent">{me.coins} <span aria-label="монет" role="img" className="inline-block size-3 rounded-full border-2 border-amber-500 bg-amber-200" /></div>
            <NavLink to="/progress" className="block rounded text-xs text-mist-300 hover:underline">{me.xp_total} опыта</NavLink>
          </div>
        </div>
        <SyncPanel key={me.id} member={me.id}/>
      </header>

      <main className={clsx('safe-content mx-auto w-full px-4 pt-4 pb-28', camp || expedition ? 'max-w-6xl' : pals || holidays || den || winter || life || pulse || guide || album || news || levelMap ? 'max-w-5xl' : 'max-w-md')}>
        {isAdmin && camp && !hub && <NavLink className="mb-2 inline-flex min-h-11 items-center text-sm text-accent" to="/admin">Управление семьёй →</NavLink>}
        {!news && !hub && !life && <WhatsNewBanner key={me.id} memberId={me.id} />}
        {camp && !!prefs?.mail && <NavLink className="mb-3 block rounded-xl bg-accent-soft p-3 text-accent" to="/mail">✉ Можно открыть · {prefs.mail}</NavLink>}
        {!hub && (camp || expedition) && (me.today.slice(5,7)==='12' || me.today.slice(5)<='01-07') && <NavLink className="mb-3 flex min-h-12 items-center justify-between rounded-2xl bg-gradient-to-r from-teal-900 to-indigo-950 px-4 font-semibold text-amber-100" to="/winter">🎄 Новогодняя ёлка <span>{me.today.slice(5,7)==='12'?'К подаркам →':'К салюту →'}</span></NavLink>}
        {camp && !hub && <PalLink key={me.id} id={me.id} />}
        <Outlet context={me} />
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-white/10 bg-ink-950/95 backdrop-blur safe-bottom">
        <div className="safe-content mx-auto flex max-w-xl items-stretch">
          {tabs.map((tab,index) => (
            <Link
              key={tab.to}
              aria-current={camp && index===(!view || view==='home'?0:view==='create'?2:view==='world'||view==='game'?3:view==='more'?4:1)?'page':'false'}
              to={tab.to}
              className={
                clsx(
                  'flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[10px] min-[370px]:text-[11px] transition-colors',
                  'aria-[current=page]:text-accent text-mist-300 hover:text-accent',
                )
              }
            >
              <span aria-hidden="true" className="text-lg leading-none">{tab.icon}</span>
              {tab.label}
            </Link>
          ))}
        </div>
      </nav>

      {celebrate && <LevelUp level={celebrate} onDone={() => setCelebrate(null)} />}
    </div>
  )
}
