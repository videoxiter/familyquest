import { Link, useOutletContext } from 'react-router-dom'
import { GuideIndex } from '../components/SectionHelp'
import { useCancelPermission } from '../lib/queries'
import type { Profile } from '../lib/types'

type Step = {
  title: string
  instruction: string
  screen: string
  example: string
  action: string
  result: string
  icon: 'person' | 'task' | 'time' | 'coin' | 'gift' | 'key'
  to?: string
}

const participant: Step[] = [
  {
    title: 'Поставь личное напоминание',
    instruction: 'Открой «Напоминания», напиши, что нужно вспомнить, выбери дату и время и нажми «Добавить напоминание». На iPhone и iPad открой инструкцию на этой странице, чтобы получать уведомления со значка на экране «Домой».',
    screen: 'Напоминания',
    example: 'Взять папку с рисунками',
    action: 'Добавить напоминание',
    result: 'Напоминание видишь только ты',
    icon: 'time',
    to: '/reminders',
  },
  {
    title: 'Войди под своим именем',
    instruction: 'Нажми на свой аватар, введи свой пароль и нажми «Войти». Если заходишь впервые, попроси у Папы логин и одноразовый код и нажми «Присоединиться по коду».',
    screen: 'FamilyQuest',
    example: 'Мой аватар',
    action: 'Войти',
    result: 'Откроются твои дела на сегодня.',
    icon: 'person',
  },
  {
    title: 'Найди или возьми дело',
    instruction: 'Открой «Сегодня». В «Моих задачах» уже есть твои дела. Чтобы выбрать свободное дело, найди его в «Общей очереди» и нажми «Взять».',
    screen: 'Общая очередь',
    example: 'Полить растения',
    action: 'Взять',
    result: 'Дело появится в «Моих задачах».',
    icon: 'task',
    to: '/today',
  },
  {
    title: 'Добавь своё дело',
    instruction: 'На экране «Сегодня» нажми «Добавить дело». Впиши название, укажи длительность, выбери картинку и реши, кто будет делать. Для себя выбери «Сделаю сам». Чтобы назначить дело кому-то, выбери «Другой исполнитель» и его имя. Для команды выбери «Вместе», а для свободного дела — «В общий список».',
    screen: 'Сегодня',
    example: 'Полить растения · Сделаю сам',
    action: 'Добавить на сегодня',
    result: 'За 30 минут дела начисляется 4 монеты. Для будущего дела выбери дату и нажми «Запланировать».',
    icon: 'time',
    to: '/today',
  },
  {
    title: 'Отметь, что дело готово',
    instruction: 'Когда закончишь личное дело, нажми «Сделал — на проверку» и дождись решения Папы. В совместном деле каждый нажимает «Моя часть готова».',
    screen: 'Мои задачи',
    example: 'Полить растения',
    action: 'Выполнил',
    result: 'Если нужны исправления, прочитай подсказку в разделе «Нужно исправить». После доработки нажми «Отправить повторно».',
    icon: 'time',
    to: '/today',
  },
  {
    title: 'Проверь монеты и опыт',
    instruction: 'Задачи с наградой приносят монеты и опыт после выполнения в срок и проверки, если она нужна. В разделе «Я» можно посмотреть уровень и значки.',
    screen: 'Прогресс',
    example: 'Баланс и уровень',
    action: 'Я',
    result: 'Монеты обмениваются на призы. Накопленный опыт открывает оформление лагеря, флажки и рамки.',
    icon: 'coin',
    to: '/progress',
  },
  {
    title: 'Выбери приз',
    instruction: 'Открой «Призы», выбери приз по цене, нажми «Обменять» и подтверди. Особые права на помощь и освобождение доступны в месячном разделе.',
    screen: 'Призы',
    example: 'Выбор фильма на вечер · 40 монет',
    action: 'Обменять',
    result: 'Монеты спишутся, а приз появится в списке «Мои обмены».',
    icon: 'gift',
    to: '/rewards',
  },
  {
    title: 'Попроси помощь Красной кнопкой',
    instruction: 'На взятом деле нажми «Красная кнопка» и напиши, что мешает. Другой участник увидит просьбу и нажмёт «Я помогу».',
    screen: 'Мои задачи',
    example: 'Нужна помощь с готовкой',
    action: 'Красная кнопка',
    result: 'Половина доступных монет спишется только после подтверждения. С месячным правом на помощь монеты не спишутся.',
    icon: 'task',
    to: '/today',
  },
  {
    title: 'Посмотри семейный план на день',
    instruction: 'На экране «Сегодня» посмотри, сколько ежедневных дел сделала семья. Чтобы получить бонус, помоги выполнить хотя бы одно из них вовремя.',
    screen: 'Семейный план дня',
    example: '5 из 10 дел · +2 каждому участнику дня',
    action: 'Сегодня',
    result: 'Пороги бонуса: 50% — 2 монеты, 80% — 4, 100% — 6.',
    icon: 'coin',
    to: '/today',
  },
  {
    title: 'Предложи подарок за достижение',
    instruction: 'В «Призах» нажми «Предложить подарок». Выбери другого участника, придумай подарок, подбери картинку и выбери условие. Затем нажми «Отправить Папе».',
    screen: 'Подарки за достижения',
    example: 'Другу · за уровень 5',
    action: 'Предложить подарок',
    result: 'Когда Папа одобрит предложение, участник увидит подарок и условие.',
    icon: 'gift',
    to: '/rewards',
  },
  {
    title: 'Забери подарок за достижение',
    instruction: 'Открой «Призы». Если на подарке написано «Можно получить», нажми «Получить подарок».',
    screen: 'Подарки за достижения',
    example: 'Новая книга · можно получить',
    action: 'Получить подарок',
    result: 'Подарок появится у Папы в списке на выдачу. Монеты останутся у тебя.',
    icon: 'gift',
    to: '/rewards',
  },
]

const parent: Step[] = [
  {
    title: 'Настроить ежедневный план',
    instruction: 'В «Управление семьёй» → «Ежедневные» откройте нужное окно. Можно поменять время, монеты и исполнителя или выключить повтор.',
    screen: 'Админ / Ежедневные',
    example: 'Помыть посуду после обеда · 4 монеты',
    action: 'Сохранить расписание',
    result: 'Настройки применятся к тем делам, которые ещё не созданы.',
    icon: 'time',
    to: '/admin',
  },
  {
    title: 'Настроить призы и одобрить подарок',
    instruction: 'В «Управление семьёй» → «Призы» добавьте приз в каталог, задайте цену и выберите иллюстрацию. В списке подарков проверьте условие и нажмите «Одобрить предложение».',
    screen: 'Админ / Призы',
    example: 'Настольная игра · идеальный месяц',
    action: 'Одобрить предложение',
    result: 'Когда участник получит подарок, отметьте выдачу в админке.',
    icon: 'gift',
    to: '/admin',
  },
  {
    title: 'Выдать доступ участнику',
    instruction: 'Откройте «Управление семьёй» → «Семья». У нужного участника нажмите «Код входа». Передайте ему логин и код лично. При первом входе участник задаст пароль.',
    screen: 'Админ / Семья',
    example: 'Карточка участника',
    action: 'Код входа',
    result: 'Участник сможет открыть «Присоединиться по коду».',
    icon: 'key',
    to: '/admin',
  },
  {
    title: 'Добавить ежедневное дело',
    instruction: 'Откройте «Управление семьёй» → «Задачи» → «+ Новая задача». Заполните название, исполнителя и время. В поле «Повтор» выберите «каждый день», затем сохраните.',
    screen: 'Админ / Задачи',
    example: 'Убрать посуду · каждый день',
    action: '+ Новая задача',
    result: 'Задача будет появляться в списке выбранного участника по расписанию.',
    icon: 'time',
    to: '/admin',
  },
  {
    title: 'Проверить результат',
    instruction: 'В «Управление семьёй» → «Одобрение» найдите отправленное дело. Если всё готово, нажмите «Одобрить». Иначе нажмите «Вернуть», объясните, что исправить, и нажмите «Вернуть с комментарием».',
    screen: 'Админ / Одобрение',
    example: 'Разобрать покупки · на проверке',
    action: 'Одобрить',
    result: 'Участник увидит решение у себя в списке дел.',
    icon: 'task',
    to: '/admin',
  },
]

const cancellation: Step = {
  title: 'Отменить дело и посмотреть журнал',
  instruction: 'Откройте «Управление семьёй» → «Задачи», выберите день и нужное дело. Нажмите «Отменить задачу», напишите причину и подтвердите.',
  screen: 'Админ / История',
  example: 'Полить растения · списано 5 монет',
  action: 'История',
  result: 'В «Истории» видно причину и итоговый баланс. Участник увидит причину у задачи.',
  icon: 'task',
  to: '/admin',
}

const icons: Record<Step['icon'], string> = {
  person: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  task: 'M5 3h14v18H5zM8 12l3 3 5-6',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  coin: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v10m-2-8 2-2',
  gift: 'M4 9h16v12H4zM3 9h18M12 9v12m0-12c-7 0-8-7-4-6 2 0 4 4 4 6Zm0 0c7 0 8-7 4-6-2 0-4 4-4 6Z',
  key: 'M15 3a6 6 0 0 0-5 9L3 19v2h4v-3h3v-3l3-2a6 6 0 1 0 2-10Zm1 5h.01',
}

function GuideSteps({ steps, guest }: { steps: Step[]; guest: boolean }) {
  return (
    <ol className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-4">
      {steps.map((step, index) => (
        <li key={step.title} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-white/10 bg-ink-900 p-4">
          <h3 className="text-lg font-bold leading-snug">{index + 1}. {step.title}</h3>
          <p className="text-sm leading-relaxed text-mist-300">{step.instruction}</p>
          <figure
            aria-label={`Пример экрана «${step.screen}». ${step.example}. Выделена кнопка «${step.action}».`}
            className="anim-fade-up mt-auto rounded-xl border border-indigo-300/20 bg-[#182c48] p-3"
          >
            <div aria-hidden="true" className="space-y-2.5">
              <div className="text-xs font-semibold text-indigo-200">{step.screen}</div>
              <div className="flex items-center gap-2 rounded-lg bg-white/5 p-2 text-sm">
                <svg viewBox="0 0 24 24" className="size-6 shrink-0 text-amber-200" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d={icons[step.icon]} />
                </svg>
                <span>{step.example}</span>
              </div>
              <span className="inline-flex rounded-md bg-amber-200 px-2.5 py-1 text-xs font-bold text-slate-900">{step.action}</span>
            </div>
          </figure>
          <p className="text-sm text-mist-300">{step.result}</p>
          {!guest && step.to && (
            <Link to={step.to} className="inline-flex min-h-11 items-center text-sm font-semibold text-accent underline underline-offset-4">
              {step.to === '/admin' ? 'Открыть админку' : `Открыть «${step.to === '/today' ? 'Сегодня' : step.to === '/progress' ? 'Я' : step.to === '/reminders' ? 'Напоминания' : 'Призы'}»`}
            </Link>
          )}
        </li>
      ))}
    </ol>
  )
}

export default function HowToPlay({ guest = false }: { guest?: boolean }) {
  const profile = useOutletContext<Profile | null>()
  const canCancel = useCancelPermission(profile?.role === 'admin').data === true
  return (
    <div className={guest ? 'mx-auto max-w-5xl space-y-7 px-4 py-8' : 'space-y-7'}>
      <header className="space-y-2">
        {guest && (
          <Link to="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">
            Вернуться ко входу
          </Link>
        )}
        <h1 className="text-3xl font-bold tracking-tight">Как играть</h1>
        <p className="text-mist-300">Выбирай дела, выполняй их и копи монеты на призы.</p>
      </header>
      {!guest && <GuideIndex admin={profile?.role === 'admin'} />}
      <section aria-labelledby="guide-participant" className="space-y-3">
        <h2 id="guide-participant" className="text-xl font-semibold">Участнику</h2>
        <GuideSteps steps={participant} guest={guest} />
      </section>
      {profile?.role === 'admin' && (
        <section aria-labelledby="guide-parent" className="space-y-3">
          <h2 id="guide-parent" className="text-xl font-semibold">Папе</h2>
          <GuideSteps steps={canCancel ? [...parent, cancellation] : parent} guest={false} />
        </section>
      )}
    </div>
  )
}
