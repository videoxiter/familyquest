import { useSyncExternalStore } from 'react'
import { getMusicEnabled, getSoundEnabled, getVoiceEnabled, subscribeAudio } from './audio'

/** Текущее состояние переключателей звука, синхронное между компонентами. */
export function useAudio() {
  const music = useSyncExternalStore(subscribeAudio, getMusicEnabled, () => false)
  const sound = useSyncExternalStore(subscribeAudio, getSoundEnabled, () => true)
  const voice = useSyncExternalStore(subscribeAudio, getVoiceEnabled, () => true)
  return { music, sound, voice }
}
