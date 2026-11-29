import clsx from 'clsx'
import {
  playSound, playVoice, previewMusic, setAudioVolume, setMotionEnabled,
  setMusicEnabled, setSoundEnabled, setVoiceEnabled, stopAudioPreview, type AudioChannel,
} from '../lib/audio'
import { useAudio } from '../lib/useAudio'
import { Button, Card, SectionTitle } from './ui'

export function SoundSettings({ login }: { login: string }) {
  const { music, sound, voice, musicVolume, soundVolume, voiceVolume } = useAudio()
  return (
    <section>
      <SectionTitle>Звук</SectionTitle>
      <Card className="space-y-4">
        <SoundControl name="Музыка" channel="music" value={musicVolume} enabled={music} toggle={setMusicEnabled} />
        <SoundControl name="Эффекты" channel="sound" value={soundVolume} enabled={sound} toggle={setSoundEnabled} />
        <SoundControl name="Голоса" channel="voice" value={voiceVolume} enabled={voice} toggle={setVoiceEnabled} />
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={previewMusic}>Пример музыки</Button>
          <Button variant="ghost" onClick={() => {
            stopAudioPreview()
            void playSound('prize', true)
          }}>Пример эффекта</Button>
          <Button variant="ghost" onClick={() => {
            stopAudioPreview()
            void playVoice('task_done', login, true)
          }}>Пример голоса</Button>
          <Button variant="ghost" onClick={stopAudioPreview}>Остановить пример</Button>
        </div>
        <a href="https://suno.com/song/888b8f72-8cca-4928-9fde-5cb3cede008e" target="_blank" rel="noreferrer" className="text-xs text-accent hover:underline">
          «У домашнего очага» · музыка Suno
        </a>
      </Card>
    </section>
  )
}

export function MotionSettings() {
  const { motion } = useAudio()
  return (
    <section>
      <SectionTitle>Оформление</SectionTitle>
      <Card className="flex items-center justify-between gap-3">
        <span className="font-medium">Анимация</span>
        <Toggle label="Анимация" checked={motion} onChange={setMotionEnabled} />
      </Card>
    </section>
  )
}

function SoundControl({ name, channel, value, enabled, toggle }: {
  name: string; channel: AudioChannel; value: number; enabled: boolean; toggle: (value: boolean) => void
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">{name}</span>
        <Toggle label={name} checked={enabled} onChange={toggle} />
      </div>
      <label className="flex items-center gap-3">
        <span className="sr-only">Громкость · {name}</span>
        <input className="min-w-0 flex-1 accent-accent" type="range" min={0} max={100} value={value}
          aria-valuetext={`${value}%`} onChange={(event) => setAudioVolume(channel, Number(event.target.value))} />
        <span aria-hidden="true" className="w-10 text-right text-xs tabular-nums text-mist-300">{value}%</span>
      </label>
    </div>
  )
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-label={label} aria-checked={checked}
      onClick={() => onChange(!checked)} className="flex min-h-11 min-w-12 items-center rounded-xl">
      <span className={clsx('relative h-7 w-12 rounded-full transition-colors', checked ? 'bg-accent' : 'bg-white/15')}>
        <span className={clsx('absolute top-1 h-5 w-5 rounded-full bg-white transition-all', checked ? 'left-6' : 'left-1')} />
      </span>
    </button>
  )
}
