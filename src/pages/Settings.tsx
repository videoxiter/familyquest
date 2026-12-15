import { HomeSettings } from '../components/HomeSettings'
import { OfflineSettings } from '../components/SyncPanel'
import { Link, useOutletContext } from 'react-router-dom'
import { Appearance } from '../components/Appearance'
import { PasswordSettings } from '../components/PasswordSettings'
import { FamilyPushSettings } from '../components/FamilyPushSettings'
import { MotionSettings, SoundSettings } from '../components/SoundSettings'
import type { Profile } from '../lib/types'

export default function Settings() {
  const profile = useOutletContext<Profile>()
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Настройки</h1>
      <OfflineSettings/>
      <Appearance key={profile.id} memberId={profile.id} />
      <HomeSettings key={profile.id} id={profile.id}/>
      <Link to="/how-to-play" className="inline-flex min-h-11 items-center text-accent">Все инструкции и поиск</Link>
      <SoundSettings login={profile.login} />
      <FamilyPushSettings memberId={profile.id} />
      <MotionSettings />
      <PasswordSettings />
      <Link to="/whats-new" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Что нового</Link>
    </div>
  )
}
