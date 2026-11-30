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
const MOTION_KEY = 'fq:motion'
const AUDIO_VERSION = 'expedition-1'
export type AudioChannel = 'music' | 'sound' | 'voice'
const DEFAULT_VOLUME: Record<AudioChannel, number> = { music: 18, sound: 55, voice: 100 }
let profileId: string | null = null

function storedKey(key: string) {
  return profileId ? `${key}:${profileId}` : key
}

function readPreference(key: string): string | null {
  try {
    return localStorage.getItem(storedKey(key)) ?? localStorage.getItem(key)
  } catch {
    return null
  }
}

function savePreference(key: string, value: string) {
  try {
    localStorage.setItem(storedKey(key), value)
  } catch {
    /* Настройки остаются действующими до закрытия окна. */
  }
}

function readFlag(key: string, fallback: boolean): boolean {
  const raw = readPreference(key)
  return raw === null ? fallback : raw === '1'
}

let musicEnabled = readFlag(MUSIC_KEY, false)
let soundEnabled = readFlag(SOUND_KEY, true)
let voiceEnabled = readFlag(VOICE_KEY, true)
let motionEnabled = readFlag(MOTION_KEY, true)
const volumes = { ...DEFAULT_VOLUME }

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
export const getMotionEnabled = () => motionEnabled
export const getAudioVolume = (channel: AudioChannel) => volumes[channel]

let music: HTMLAudioElement | null = null
let musicFade = 0
let musicPreview = 0
let voiceContext: AudioContext | null = null
let voiceGain: GainNode | null = null
let voiceSource: AudioBufferSourceNode | null = null
const voiceBuffers = new Map<string, Promise<AudioBuffer>>()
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
  const shouldPlay = musicEnabled || Boolean(musicPreview)
  const to = shouldPlay ? volumes.music / 100 * (voiceSource ? 0.28 : 1) : 0
  element.muted = shouldPlay && volumes.music === 0
  const started = performance.now()
  cancelAnimationFrame(musicFade)
  const frame = (time: number) => {
    const progress = Math.max(0, Math.min(1, (time - started) / 220))
    element.volume = from + (to - from) * progress
    if (progress < 1) musicFade = requestAnimationFrame(frame)
    else if (!shouldPlay) element.pause()
  }
  musicFade = requestAnimationFrame(frame)
}

function startMusic() {
  void musicElement().play().catch(() => undefined)
  fadeMusic()
}

export function setMusicEnabled(on: boolean): void {
  musicEnabled = on
  savePreference(MUSIC_KEY, on ? '1' : '0')
  emit()
  window.clearTimeout(musicPreview)
  musicPreview = 0
  if (on) startMusic()
  else fadeMusic()
}

export function setSoundEnabled(on: boolean): void {
  soundEnabled = on
  savePreference(SOUND_KEY, on ? '1' : '0')
  if (!on) finishEffect?.()
  emit()
}

export function setVoiceEnabled(on: boolean): void {
  voiceEnabled = on
  savePreference(VOICE_KEY, on ? '1' : '0')
  if (!on) stopVoice()
  emit()
}

export function setMotionEnabled(on: boolean) {
  motionEnabled = on
  savePreference(MOTION_KEY, on ? '1' : '0')
  document.documentElement.dataset.motion = on ? 'on' : 'off'
  emit()
}

function applyVolume(element: HTMLAudioElement | null, volume: number) {
  if (!element) return
  element.volume = volume / 100
  element.muted = volume === 0
}

export function setAudioVolume(channel: AudioChannel, volume: number) {
  if (!Number.isFinite(volume)) return
  volumes[channel] = Math.round(Math.max(0, Math.min(100, volume)))
  savePreference(`fq:volume:${channel}`, String(volumes[channel]))
  if (channel === 'music') fadeMusic()
  else if (channel === 'sound') applyVolume(effect, volumes.sound)
  else if (voiceGain) voiceGain.gain.value = volumes.voice / 100
  emit()
}

export function scopeAudioSettings(memberId: string | null) {
  if (profileId === memberId) return
  stopAudioPreview()
  profileId = memberId
  musicEnabled = readFlag(MUSIC_KEY, false)
  soundEnabled = readFlag(SOUND_KEY, true)
  voiceEnabled = readFlag(VOICE_KEY, true)
  motionEnabled = readFlag(MOTION_KEY, true)
  document.documentElement.dataset.motion = motionEnabled ? 'on' : 'off'
  for (const channel of ['music', 'sound', 'voice'] as const) {
    const value = readPreference(`fq:volume:${channel}`)
    const number = value === null ? NaN : Number(value)
    volumes[channel] = Number.isFinite(number) && number >= 0 && number <= 100 ? number : DEFAULT_VOLUME[channel]
  }
  if (voiceGain) voiceGain.gain.value = volumes.voice / 100
  if (musicEnabled && unlocked) startMusic()
  else fadeMusic()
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
  applyVolume(element, volumes.sound)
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
    .then((response) => {
      if (!response.ok) throw new Error('Голосовые файлы недоступны')
      return response.json()
    })
    .then((data: unknown) => {
      voiceMap = data && typeof data === 'object' ? (data as VoiceMap) : {}
    })
    .catch(() => {
      voiceMap = {}
      voiceLoad = null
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
  if (voiceSource) {
    voiceSource.onended = null
    voiceSource.stop()
    voiceSource = null
  }
  fadeMusic()
}

function voiceAudioContext(): AudioContext {
  if (!voiceContext) {
    voiceContext = new AudioContext()
    voiceGain = voiceContext.createGain()
    voiceGain.gain.value = volumes.voice / 100
    voiceGain.connect(voiceContext.destination)
  }
  return voiceContext
}

function voiceBuffer(url: string): Promise<AudioBuffer> {
  let buffer = voiceBuffers.get(url)
  if (!buffer) {
    buffer = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error('Голосовой файл недоступен')
        return response.arrayBuffer()
      })
      .then((data) => voiceAudioContext().decodeAudioData(data))
      .catch((error: unknown) => {
        voiceBuffers.delete(url)
        throw error
      })
    voiceBuffers.set(url, buffer)
  }
  return buffer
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

  const playAt = async (index: number): Promise<void> => {
    if (run !== voiceRun) return
    if (index >= sequence.length) {
      stopVoice()
      return
    }
    try {
      const context = voiceAudioContext()
      const buffer = await voiceBuffer(sequence[index])
      if (context.state === 'suspended') await context.resume()
      if (run !== voiceRun) return
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(voiceGain!)
      voiceSource = source
      source.onended = () => {
        if (run !== voiceRun) return
        voiceSource = null
        window.setTimeout(() => void playAt(index + 1), 200)
      }
      fadeMusic()
      source.start()
    } catch {
      if (run === voiceRun) void playAt(index + 1)
    }
  }

  void playAt(0)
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
  // iOS может приостановить контекст после сворачивания приложения.
  try {
    const context = voiceAudioContext()
    if (context.state !== 'running') void context.resume().catch(() => undefined)
  } catch {
    /* Воспроизведение повторится при следующем действии. */
  }
  if (unlocked) return
  unlocked = true
  if (musicEnabled) startMusic()
  void loadVoices()
}
