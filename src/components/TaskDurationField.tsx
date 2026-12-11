import { coinsForMinutes, MAX_TASK_MINUTES } from '../lib/taskDuration'

export function TaskDurationField({ value, onChange, disabled, fieldClass, together, required = true }: {
  value: string
  onChange: (value: string) => void
  fieldClass: string
  disabled?: boolean
  together?: boolean
  required?: boolean
}) {
  const minutes = Number(value)
  const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_TASK_MINUTES
  return (
    <label className="block min-w-0 text-sm">
      Длительность, мин
      <input className={fieldClass} type="number" inputMode="numeric" min={1} max={MAX_TASK_MINUTES}
        required={required} disabled={disabled} value={value} onChange={(event) => onChange(event.target.value)} />
      {!disabled && valid && <span className="mt-1 block text-xs text-accent">
        {coinsForMinutes(minutes)} 🪙{together ? ' каждому' : ''}
      </span>}
    </label>
  )
}
