import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card } from '../components/ui'
import { useSession } from '../session'
import { enablePush, pushConfigured, pushSupported, sendTestPush } from '../lib/push'

export default function PushHelp() {
  const { session } = useSession()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  async function run(action: typeof enablePush) {
    setBusy(true)
    try {
      setNote((await action()).message)
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Действие не удалось. Попробуй ещё раз.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <Link to="/reminders" className="text-sm text-accent underline">← Напоминания</Link>
      <h1 className="text-2xl font-bold">Как включить уведомления</h1>
      <Card className="space-y-3">
        <h2 className="font-semibold">На iPhone и iPad</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-mist-300">
          <li>Открой FamilyQuest в <strong>Safari</strong>. Нужна iOS или iPadOS 16.4 либо новее.</li>
          <li>Нажми <strong>Поделиться</strong> (квадрат со стрелкой вверх) → <strong>На экран «Домой»</strong>. Если есть переключатель <strong>Открыть как веб-приложение</strong>, включи его. Нажми <strong>Добавить</strong>.</li>
          <li>Перейди на экран «Домой». Открой значок <strong>FamilyQuest</strong> и войди под своим именем.</li>
          <li>В приложении открой <strong>Напоминания → Как включить уведомления</strong>. Нажми <strong>Разрешить уведомления</strong> и подтверди запрос устройства.</li>
          <li>Нажми <strong>Проверить доставку</strong> и сверни приложение. Проверь экран блокировки или Центр уведомлений. Повтори на каждом iPhone и iPad, где хочешь получать напоминания.</li>
        </ol>
        <p className="text-sm text-mist-300">
          После включения можно свернуть или закрыть FamilyQuest и заблокировать экран.
          Уведомления приходят через систему. Для получения нужны интернет и разрешение
          в «Настройки → Уведомления → FamilyQuest». Режим «Фокусирование» может заглушать уведомления.
        </p>
      </Card>
      <Card className="space-y-3">
        <h2 className="font-semibold">О каких действиях приходят уведомления</h2>
        <p className="text-sm text-mist-300">
          О создании, планировании, взятии, возврате, изменении, выполнении и проверке дел,
          совместном участии, Красной кнопке, призах, подарках, передаче монет, лайках,
          пожеланиях, новых уровнях и значках. Поменять режим можно в настройках аккаунта.
        </p>
        {session && <Link to="/settings" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Выбрать режим уведомлений</Link>}
        <p className="text-sm text-mist-300">
          Личные напоминания получает их владелец. Чтобы проверить доставку при закрытом приложении,
          нажми «Проверить доставку», перейди на экран «Домой» и дождись уведомления.
        </p>
      </Card>
      <Card className="space-y-3">
        <h2 className="font-semibold">На Android</h2>
        <p className="text-sm text-mist-300">Открой FamilyQuest в Chrome. Чтобы добавить значок, открой меню ⋮ → «Добавить на главный экран» или «Установить приложение». Открой эту инструкцию, разреши уведомления и проверь доставку.</p>
      </Card>
      <Card className="space-y-3">
        <h2 className="font-semibold">На этом устройстве</h2>
        {!session ? <Link to="/today" className="text-sm text-accent underline">Войти, чтобы включить уведомления</Link> : !pushConfigured ? <p className="text-sm text-mist-300">Отправка уведомлений ещё не настроена на сайте. Сами напоминания доступны в приложении.</p>
          : !pushSupported() ? <p className="text-sm text-mist-300">Здесь разрешение недоступно. На iPhone и iPad открой FamilyQuest со значка на экране «Домой».</p>
          : <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void run(enablePush)}>Разрешить уведомления</Button>
            <Button variant="ghost" disabled={busy} onClick={() => void run(sendTestPush)}>Проверить доставку</Button>
          </div>}
        {note && <p role="status" className="text-sm text-accent">{note}</p>}
        <p className="text-sm text-mist-300">Если разрешение уже отклоняли, открой «Настройки» устройства → «Уведомления» → FamilyQuest. Проверь разрешение и режим «Фокусирование».</p>
      </Card>
    </div>
  )
}
