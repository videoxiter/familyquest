import { useSyncExternalStore } from 'react'
import { getAudioVolume, getMotionEnabled, getMusicEnabled, getSoundEnabled, getVoiceEnabled, subscribeAudio } from './audio'

/** Текущее состояние переключателей звука, синхронное между компонентами. */
export function useAudio() {
  const music = useSyncExternalStore(subscribeAudio, getMusicEnabled, () => false)
  const sound = useSyncExternalStore(subscribeAudio, getSoundEnabled, () => true)
  const voice = useSyncExternalStore(subscribeAudio, getVoiceEnabled, () => true)
  const motion = useSyncExternalStore(subscribeAudio, getMotionEnabled, () => true)
  const musicVolume = useSyncExternalStore(subscribeAudio, () => getAudioVolume('music'), () => 18)
  const soundVolume = useSyncExternalStore(subscribeAudio, () => getAudioVolume('sound'), () => 55)
  const voiceVolume = useSyncExternalStore(subscribeAudio, () => getAudioVolume('voice'), () => 100)
  return { music, sound, voice, motion, musicVolume, soundVolume, voiceVolume }
}
