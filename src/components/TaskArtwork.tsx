import type { PersonalWorkMode, TaskImage } from '../lib/types'
import { Badge } from './ui'

const WORK_MODE_LABEL: Record<PersonalWorkMode, string> = {
  self: 'Самостоятельно',
  help: 'Нужна помощь',
  together: 'Вместе',
}

export function WorkModeBadge({ mode }: { mode: PersonalWorkMode }) {
  return <Badge tone={mode === 'help' ? 'accent' : 'default'}>{WORK_MODE_LABEL[mode]}</Badge>
}

export const TASK_ART = {
  home: { label: 'Дом', path: 'M3 11 12 3l9 8M5 10v10h14V10m-9 10v-6h4v6' },
  dishes: { label: 'Посуда', path: 'M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0zm-3 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM2 5v6m0-3h2m-2 3v8m20-14-2 5h2v9' },
  cooking: { label: 'Готовка', path: 'M5 10h14v7a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zm-3 2h3m14 0h3M4 8h16m-10 0V6h4v2M9 3v1m6-1v1' },
  cleaning: { label: 'Уборка', path: 'm9 15 9-12 2 2-9 12m-3-3-4 1-2 6 7-1 3-4zM7 16l-2 3m14-8v6m-3-3h6' },
  laundry: { label: 'Стирка', path: 'M5 3h14v18H5zm0 5h14M8 5.5h.01m3 0h.01M16 14a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm-8 0c3-3 5 3 8 0' },
  trash: { label: 'Мусор', path: 'M4 7h16M8 7V4h8v3M6 7l1 13h10l1-13m-9 4v5m4-5v5' },
  pet: { label: 'Питомец', path: 'M7 16c0-2 3-5 5-5s5 3 5 5-2 3-5 2c-3 1-5 0-5-2zM6 10a1.5 2 0 1 1-3 0 1.5 2 0 0 1 3 0zm5-4a1.5 2 0 1 1-3 0 1.5 2 0 0 1 3 0zm5 0a1.5 2 0 1 1-3 0 1.5 2 0 0 1 3 0zm5 4a1.5 2 0 1 1-3 0 1.5 2 0 0 1 3 0z' },
  book: { label: 'Учёба', path: 'M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zm0 0v14M6 8l3 1m-3 3 3 1m6-4 3-1m-3 5 3-1' },
  garden: { label: 'Растения', path: 'M6 15h12l-2 6H8zm6 0V9m0 1c-4 0-6-2-6-6 4 0 6 2 6 6zm0 2c0-4 2-6 6-6 0 4-2 6-6 6z' },
  family: { label: 'Семья', path: 'M12 20 4 12c-5-6 4-11 8-5 4-6 13-1 8 5zm-6-8h3l2-3 2 6 2-3h3' },
  paper: { label: 'Документы', path: 'M6 3h8l4 4v14H6zm8 0v5h4M9 11h6m-6 4h6m-6 3h4' },
  yard: { label: 'Участок', path: 'M3 21h18M6 17V9m0 0L2 12m4-3 4 3M15 17V9m0-6-4 6h3l-5 5h12l-5-5h3l-4-6zM4 21v-4h4v4m4 0v-4h5v4' },
  shop: { label: 'Магазин', path: 'M2 3h3l3 13h11l3-9H6M9 20a1 1 0 1 1-2 0 1 1 0 0 1 2 0zm11 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0zM10 10h8m-7 3h6' },
} satisfies Record<TaskImage, { label: string; path: string }>

const taskEffects: Record<TaskImage, { shape: string; motion: 'rise' | 'sweep' | 'spark' | 'spin' }> = {
  home: { shape: 'M8 13h2v2H8zm6 0h2v2h-2z', motion: 'spark' },
  dishes: { shape: 'M6 4h.01M10 2h.01M16 4h.01M13 5h.01', motion: 'rise' },
  cooking: { shape: 'M7 7c-3-2 2-3-1-5m6 5c-3-2 2-3-1-5m6 5c-3-2 2-3-1-5', motion: 'rise' },
  cleaning: { shape: 'M2 19h2m1 3h4m-7 0h.01', motion: 'sweep' },
  laundry: { shape: 'M13 11.6l1.5 2.4L16 11.6m-2.5 4.8 1.5 2.4 1.4-2.4', motion: 'spin' },
  trash: { shape: 'M18 5l2-2m-5 1V2m5 5h2', motion: 'spark' },
  pet: { shape: 'M6 3h.01m6-2h.01m6 2h.01', motion: 'rise' },
  book: { shape: 'M7 11h2m-2 2h2m6-2h2m-2 2h2', motion: 'sweep' },
  garden: { shape: 'M6 4c1-1 2-1 3 0m7 1c1-1 2-1 3 0M12 2h.01', motion: 'spark' },
  family: { shape: 'M12 4c-2-2-4 0 0 3 4-3 2-5 0-3z', motion: 'rise' },
  paper: { shape: 'm9 15 2 2 4-4', motion: 'sweep' },
  yard: { shape: 'M3 9c2-1 3-1 4 0m10-4c2-1 3-1 4 0', motion: 'sweep' },
  shop: { shape: 'M10 5h2m1-3h4m1 3h2', motion: 'spark' },
}

export function TaskArtwork({ image }: { image: TaskImage }) {
  const art = TASK_ART[image] ?? TASK_ART.home
  const effect = taskEffects[image] ?? taskEffects.home
  return (
    <span className="task-illustration inline-flex size-12 shrink-0 items-center justify-center rounded-xl border border-indigo-300/25 bg-[#182c48] text-amber-200">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="reward-art-mark size-7" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
        <path d={art.path} />
        <path className="task-art-effect" data-effect={effect.motion} d={effect.shape} stroke="#bce9ff" />
      </svg>
    </span>
  )
}

const categoryImages: Record<string, TaskImage> = {
  дом: 'home', кухня: 'cooking', мусор: 'trash', уборка: 'cleaning',
  питомцы: 'pet', развитие: 'book', семья: 'family', бюрократия: 'paper',
  участок: 'yard', магазин: 'shop',
}

export function TaskArtFor({ task }: { task: { title: string; category?: string; task_image?: TaskImage | null } }) {
  if (task.task_image) return <TaskArtwork image={task.task_image} />
  const title = task.title.toLocaleLowerCase('ru-RU')
  const image = /посуд|чашк|тарелк/.test(title) ? 'dishes'
    : /стирать|стирк/.test(title) ? 'laundry'
    : /готовить|готовк/.test(title) ? 'cooking'
    : /прибрать|убрать|уборк/.test(title) ? 'cleaning'
    : categoryImages[task.category ?? ''] ?? 'home'
  return <TaskArtwork image={image} />
}
