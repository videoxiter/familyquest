import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { prettyError, rpc } from '../lib/api'
import { Card } from './ui'

const modes = [
  { id: 'all', title: 'Все действия', description: 'Дела, шаги, таймеры, помощь, покупки, миссии, доска, дом и награды. Личные обсуждения видят только участники с доступом.' },
  { id: 'important', title: 'Только важные', description: 'Назначения, сроки и результаты проверки твоих дел, Красная кнопка и призы, которые тебя касаются. Папа также получает дела на проверку.' },
  { id: 'digest', title: 'Сводка за день', description: 'Одно уведомление около 20:00 по времени семьи, если были события. Более поздние события попадут в следующую сводку.' },
] as const
type Mode = typeof modes[number]['id']

export function FamilyPushSettings({ memberId }: { memberId: string }) {
  const client = useQueryClient()
  const key = ['family-push-mode', memberId]
  const mode = useQuery({ queryKey: key, queryFn: () => rpc<Mode>('my_family_push_mode') })
  const save = useMutation({
    mutationFn: (selected: Mode) => rpc<Mode>('set_my_family_push_mode', { p_mode: selected }),
    onSuccess: selected => client.setQueryData(key, selected),
  })

  return (
    <Card id="family-push" className="camp-panel space-y-3">
      <h2 className="font-semibold">Уведомления семьи</h2>
      {mode.isLoading && <p className="text-sm text-mist-300">Загружаем настройки…</p>}
      {mode.isError && <p role="alert" className="text-sm text-amber-200">Не удалось загрузить настройки. <button className="min-h-11 underline" onClick={() => void mode.refetch()}>Повторить</button></p>}
      {mode.isSuccess && (
        <fieldset className="space-y-2" disabled={save.isPending}>
          <legend className="sr-only">Режим уведомлений семьи</legend>
          {modes.map(option => (
            <label key={option.id} className="push-mode-option">
              <input type="radio" name="family-push-mode" className="mt-1 accent-accent" checked={(save.isPending ? save.variables : mode.data) === option.id}
                onChange={() => save.mutate(option.id)} />
              <span>
                <strong className="block text-sm">{option.title}</strong>
                <span className="mt-0.5 block text-xs text-mist-300">{option.description}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {save.isPending && <p role="status" className="text-sm text-accent">Сохраняем…</p>}
      {save.isSuccess && <p role="status" className="text-sm text-accent">Режим сохранён на всех твоих устройствах.</p>}
      {save.isError && <p role="alert" className="text-sm text-amber-200">{prettyError(save.error)}</p>}
      <p className="text-xs text-mist-300">Личные напоминания, предупреждения о сроках и новости об обновлениях приходят отдельно.</p>
      <Link to="/push-help" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Как включить уведомления</Link>
    </Card>
  )
}
