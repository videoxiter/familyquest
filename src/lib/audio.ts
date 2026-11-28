/**
 * Звук в приложении: фоновая музыка, эффекты событий и голосовые реплики членов семьи.
 *
 * Правила:
 *  - музыка, эффекты и голоса включаются независимо;
 *  - браузеры не дают играть звук до первого касания, поэтому unlockAudio()
 *    вызывается на первый клик/клавишу;
 *  - голос звучит только от другого члена семьи (свой голос человек не слышит);
 *  - если файла нет — просто тишина, никаких ошибок в консоли.
 */

const MUSIC_KEY = 'fq:music'
const SOUND_KEY = 'fq:sound'
const VOICE_KEY = 'fq:voice'
const AUDIO_VERSION = 'expedition-1'

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : raw === '1'
  } catch {
    return fallback
  }
}

let musicEnabled = readFlag(MUSIC_KEY, false)
let soundEnabled = readFlag(SOUND_KEY, true)
let voiceEnabled = readFlag(VOICE_KEY, soundEnabled)

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())

export function subscribeAudio(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export const getMusicEnabled = () => musicEnabled
export const getSoundEnabled = () => soundEnabled
export const getVoiceEnabled = () => voiceEnabled

let music: HTMLAudioElement | null = null
let musicFade = 0
let musicPreview = 0
let voice: HTMLAudioElement | null = null
let voiceRun = 0
let effect: HTMLAudioElement | null = null
let finishEffect: (() => void) | null = null

function musicElement(): HTMLAudioElement {
  if (!music) {
    music = new Audio(`./audio/music-loop.wav?v=${AUDIO_VERSION}`)
    music.loop = true
    music.volume = 0
    music.preload = 'none'
  }
  return music
}

function fadeMusic() {
  if (!music) return
  const element = music
  const from = element.volume
  const to = musicEnabled || musicPreview ? (voice ? 0.05 : 0.18) : 0
  const started = performance.now()
  cancelAnimationFrame(musicFade)
  const frame = (time: number) => {
    const progress = Math.max(0, Math.min(1, (time - started) / 220))
    element.volume = from + (to - from) * progress
    if (progress < 1) musicFade = requestAnimationFrame(frame)
    else if (to === 0) element.pause()
  }
  musicFade = requestAnimationFrame(frame)
}

function startMusic() {
  void musicElement().play().catch(() => undefined)
  fadeMusic()
}

export function setMusicEnabled(on: boolean): void {
  musicEnabled = on
  try {
    localStorage.setItem(MUSIC_KEY, on ? '1' : '0')
  } catch {
    /* приватный режим — просто не запоминаем */
  }
  emit()
  window.clearTimeout(musicPreview)
  musicPreview = 0
  if (on) startMusic()
  else fadeMusic()
}

export function setSoundEnabled(on: boolean): void {
  soundEnabled = on
  try {
    localStorage.setItem(SOUND_KEY, on ? '1' : '0')
  } catch {
    /* приватный режим */
  }
  if (!on) finishEffect?.()
  emit()
}

export function setVoiceEnabled(on: boolean): void {
  voiceEnabled = on
  try {
    localStorage.setItem(VOICE_KEY, on ? '1' : '0')
  } catch {
    /* приватный режим */
  }
  if (!on) stopVoice()
  emit()
}

// ───────────────────────────── эффекты ─────────────────────────────────────

export type SoundName =
  | 'award'
  | 'levelup'
  | 'claim'
  | 'release'
  | 'approve'
  | 'reject'
  | 'remind'
  | 'badge'
  | 'add'
  | 'plan'
  | 'save'
  | 'submit'
  | 'help'
  | 'help-confirm'
  | 'prize'
  | 'deliver'

export function playSound(name: SoundName, preview = false): Promise<void> {
  if (!soundEnabled && !preview) return Promise.resolve()
  finishEffect?.()

  const element = new Audio(`./audio/sfx/${name}.wav?v=${AUDIO_VERSION}`)
  element.volume = 0.55
  effect = element
  return new Promise((resolve) => {
    const finish = () => {
      if (effect === element) {
        element.pause()
        effect = null
        finishEffect = null
      }
      resolve()
    }
    finishEffect = finish
    element.addEventListener('ended', finish, { once: true })
    element.addEventListener('error', finish, { once: true })
    void element.play().catch(finish)
  })
}

// ───────────────────────────── голоса ──────────────────────────────────────

type VoiceMap = Record<string, string>

let voiceMap: VoiceMap = {}
let voiceLoad: Promise<void> | null = null

/** manifest.json собирается скриптом scripts/scan-voices.mjs из файлов в public/audio/voice. */
export function loadVoices(): Promise<void> {
  if (voiceLoad) return voiceLoad

  voiceLoad = fetch('./audio/voice/manifest.json')
    .then((response) => (response.ok ? response.json() : {}))
    .then((data: unknown) => {
      voiceMap = data && typeof data === 'object' ? (data as VoiceMap) : {}
    })
    .catch(() => {
      voiceMap = {}
    })

  return voiceLoad
}

const SPEAKERS = ['papa', 'mama', 'alyosha']

/** Все события, для которых существуют голосовые реплики (проверяется скриптом voices). */
export const VOICE_EVENTS = [
  'task_done',
  'task_claimed',
  'task_approved',
  'task_rejected',
  'task_late',
  'level_up',
  'achievement',
  'streak_7',
  'daily_reminder',
] as const

function stopVoice() {
  voiceRun++
  voice?.pause()
  voice = null
  fadeMusic()
}

/** Реплики «1» и «2» берутся из записей других членов семьи. */
export async function playVoice(
  event: string,
  listenerLogin: string | null,
  preview = false,
): Promise<void> {
  if (!voiceEnabled && !preview) return
  stopVoice()
  const run = voiceRun
  await loadVoices()
  if (run !== voiceRun) return

  const others = SPEAKERS.filter((speaker) => speaker !== listenerLogin)
  const first = others[0]
  const second = others[1]

  const line1 =
    voiceMap[`${event}-1-${first}`] ?? (second ? voiceMap[`${event}-1-${second}`] : undefined)
  const line2 =
    voiceMap[`${event}-2-${second}`] ?? (first ? voiceMap[`${event}-2-${first}`] : undefined)

  const sequence = [line1, line2].filter((url): url is string => Boolean(url))
  if (sequence.length === 0) return

  const playAt = (index: number) => {
    if (run !== voiceRun) return
    if (index >= sequence.length) {
      stopVoice()
      return
    }
    const element = new Audio(sequence[index])
    voice = element
    fadeMusic()
    let finished = false
    const next = () => {
      if (finished) return
      finished = true
      window.setTimeout(() => playAt(index + 1), 200)
    }
    element.addEventListener('ended', next, { once: true })
    element.addEventListener('error', next, { once: true })
    void element.play().catch(next)
  }

  playAt(0)
}

let feedback = 0

export async function playFeedback(name: SoundName, event: string, login: string | null) {
  const run = ++feedback
  const canSpeak = voiceEnabled
  stopVoice()
  await playSound(name)
  if (run === feedback && canSpeak) await playVoice(event, login)
}

export function stopAudioPreview() {
  feedback++
  window.clearTimeout(musicPreview)
  musicPreview = 0
  finishEffect?.()
  stopVoice()
}

export function previewMusic() {
  stopAudioPreview()
  musicPreview = window.setTimeout(() => {
    musicPreview = 0
    fadeMusic()
  }, 6000)
  startMusic()
}

// ───────────────────────────── разблокировка ───────────────────────────────

let unlocked = false

/** Вызывается на первое касание: браузер разрешает звук только после жеста. */
export function unlockAudio(): void {
  if (unlocked) return
  unlocked = true
  if (musicEnabled) startMusic()
  void loadVoices()
}
