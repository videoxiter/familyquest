import { Link, useOutletContext } from 'react-router-dom'
import { PasswordSettings } from '../components/PasswordSettings'
import { MotionSettings, SoundSettings } from '../components/SoundSettings'
import type { Profile } from '../lib/types'

export default function Settings() {
  const profile = useOutletContext<Profile>()
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Настройки</h1>
      <SoundSettings login={profile.login} />
      <Link to="/push-help" className="block text-sm text-accent underline">Как включить уведомления</Link>
      <MotionSettings />
      <PasswordSettings />
    </div>
  )
}
