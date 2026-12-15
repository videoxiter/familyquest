import { Link } from 'react-router-dom'
import { RewardArtwork } from '../components/RewardArtwork'
import { RouteArt } from '../components/Camp'
import { TaskArtwork } from '../components/TaskArtwork'
import { LevelStyleArt } from '../components/LevelStyle'
import { NewsArt } from '../components/WhatsNewBanner'
import { Card } from '../components/ui'

export default function WhatsNew() {
  return (
    <section className="space-y-5">
      <Link to="/today" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Вернуться на «Сегодня»</Link>
      <header className="camp-news-hero">
        <NewsArt />
        <div className="space-y-2 px-4 py-4">
          <h1 className="text-2xl font-bold text-amber-100">Что нового</h1>
          <p><strong>Семейный центр.</strong> На главной видны твои открытые дела на сейчас. Нажми «Мои дела» и выбери «Планы», чтобы посмотреть будущие назначения. Отправленные дела переходят в «На проверку».</p>
          <Link className="block py-3 font-bold text-accent" to="/today?view=tasks">Открыть задания →</Link>
          <p>Открой «Дела семьи» и нажми «Только в работе». В «Общем бэклоге» выбери «Взять себе» или «Взять и начать». Таймер можно поставить на паузу. Заверши дело вручную.</p>
          <p>Нажми «Создать» и выбери исполнителя. В «Созданные мной» дело останется после передачи. Через «Детали» добавь шаг, комментарий или фото. Их увидят автор, текущий исполнитель и администраторы. При передаче доступ к истории получит новый исполнитель. Автор или администратор может выбрать влияние на дом.</p>
          <p>Открой «Регулярные дела» для расписания и отметок за семь дней. Администратор может создать серию и задать очередь. Для изменения одного дня открой конкретное дело. Проверяющий может отметить несколько дел, сверить суммы и подтвердить группу.</p>
          <p>В «Ещё» выбери стартовый экран и порядок ссылок. В «Наш мир» остались дом, лагерь и игровая главная.</p>
          <p><strong>Живая семья.</strong> Искра и друзья сами находят занятия. Выбери «Наблюдать» для автоматической камеры или нажми «Следить» и выбери зверька. «Панорама» покажет обе пристройки и весь участок.</p>
          <Link className="inline-flex min-h-11 items-center font-bold text-amber-100" to="/den?view=house">Открыть большой дом →</Link>
          <p>Под сценой выбери питомца. В блоке «Живая семья» нажми «Тяжёлая корзина», «Печём вместе» или «Мяч вдвоём». Дождись конца встречи, чтобы укрепить дружбу. Для парных игр нужен свой спутник или гость, разрешивший показ. Если Искра одна, она сама справится с делами.</p>
          <p>В прихожей зверята чистят лапы, в ванной чистят зубы. Загляни в прачечную, учебную и кладовую. Нажми «Собрать всех», чтобы позвать компанию. Ускорить распорядок можно в списке «Время семьи». Настоящие сроки от этого не изменятся.</p>
          <p>Открой «Строим вместе». За 5, 30, 60 и 100 одобренных дел семья достроит кормушку, беседку, фруктовый сад и домик на дереве. Когда к вечеру все учтённые в доме дела одобрены, зверята могут устроить праздник.</p>
          <p>Нажми «Включить звуки» или скачай «Семейное фото». В «Летописи дома» хранятся события этого браузера. После перерыва от получаса появится пример дня по распорядку. Питомцы не отмечают настоящие задания за тебя.</p>
          <p><strong>Живой мир семейных дел.</strong> На экране «Сегодня» нажми «Выполнил», затем «Посмотреть, как изменился дом». Искра покажет, как справилась с делом, и поблагодарит за помощь.</p>
          <p>В разделе «Как дела меняют дом» выбери питомца под сценой и нажми строку «▶ Показать». Можно повторять сколько угодно. «Пропустить» вернёт тебя к прогулке. На паузе или с отключёнными движениями сразу виден результат.</p>
          <p>В открытом доме новые дела семьи оживляют общий план или выбранную комнату. Для скрытых дел зажигаются огоньки. Предмет меняется уже при отправке на проверку и возвращается при доработке.</p>
          <p>За 20 одобренных дел на окнах появятся цветы, за 35 вдоль дорожки зажгутся фонарики, за 60 над лестницей появятся часы с кукушкой, за 100 у калитки вырастет цветочная арка.</p>
          <p><strong>Большой семейный дом.</strong> Зайди в домик Искры, нажми «Большой семейный дом» и выбери комнату. Зверята ходят с этажа на этаж. Чтобы позвать одного, выбери его имя под сценой. «Собрать всех» приведёт всю компанию.</p>
          <p>Дела меняют 3D-дом. Вымой посуду и отметь дело — тарелки окажутся на сушилке. Уборка очистит нужный этаж, а полив оживит растения. Нажми на строку «Как дела меняют дом», чтобы найти предмет.</p>
          <p>На кухне выбери рецепт и продукты, нажми «Приготовить» и «Семейный ужин». В саду посади семена, полей и через минуту собери урожай для десерта. Кухня и грядка общие для семьи.</p>
          <p>В спальне настрой кроватку и почитай сказку. В игровой пройди полосу препятствий, собери радугу, сыграй партию в гонку или запиши мелодию. Во дворе попробуй качели и зимние развлечения. Сезоны меняются под сценой.</p>
          <p>За 3 одобренных дела зажжётся гирлянда, за 8 появится пианино, за 15 откроется оранжерея. Анимации работают на твоём экране, оформление спальни хранится в браузере.</p>
          <details><summary className="cursor-pointer py-3 text-accent">Игры в гостиной и дружба</summary>
          <p><strong>Характер и эмоции.</strong> Погладь зверька и посмотри на его мысли. В «Дружбе питомцев» выбери пару, нажми «Обняться», «Прятки» или «Догонялки». За 3 сердца открывается танец, за 6 — двойной прыжок.</p>
          <p>Нажми «Перенести зверька» и потяни его на ковёр или в кресло. Кнопка «Пора спать» покажет именные кроватки и пижамы. После одобренного дела загляни в гостиную в тот же день за конфетти.</p>
          <p>Первая встреча, игры, праздники и победы попадают в <Link className="text-accent" to="/album">альбом</Link>. До 12 снимков хранятся в этом браузере для твоего профиля. Дружба пары общая для семьи и сохраняется между устройствами.</p>
          <p>В домике Искры открой «Гостиная в 3D». Днём питомцы гуляют и сами начинают игры. Ночью нажми «Играть в мяч», чтобы их разбудить. Без гостей Искра подбрасывает мяч самостоятельно.</p>
          <p>Коснись мебели или открой «Позвать к предмету». Попробуй кресло, торшер и цветок. «Пауза для фото» остановит питомцев, «Скачать PNG» сохранит снимок на устройство.</p>
          <p>Игры видны на твоём экране и не расходуют угощения. Если движения отключены на устройстве или в приложении, зверьки останутся на месте.</p>
          </details>
          <div className="flex flex-wrap gap-x-4"><Link className="inline-flex min-h-11 items-center text-amber-100" to="/pals">Выбрать зверька →</Link><Link className="inline-flex min-h-11 items-center text-amber-100" to="/holidays">Праздники семьи →</Link></div>
          <Link to="/how-to-play" className="inline-flex min-h-11 items-center text-accent hover:underline">Открыть инструкции</Link>
        </div>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="camp-panel space-y-3"><h2 className="font-semibold">Домик Искры</h2><p>Расставляй мебель, выбирай угощения и сохраняй снимки. С пингвином в игре «Найди пары» можно подсмотреть карточки.</p><Link to="/den" className="inline-flex min-h-11 items-center text-accent">В домик Искры →</Link></Card>
        <Card className="camp-panel space-y-3"><h2 className="font-semibold">Новогоднее приключение</h2><p>В декабре открывайте подарки, украшайте ёлку и пишите Деду Морозу. Подробные инструкции доступны по кнопке «?».</p><Link to="/winter" className="inline-flex min-h-11 items-center text-accent">К новогодней ёлке →</Link></Card>
        <Card className="camp-panel space-y-3">
          <h2 className="font-semibold">Твой экран «Сегодня»</h2>
          <p>Передвигай блоки стрелками, скрывай ненужное. При своём порядке они выстроятся в одну колонку. Чтобы вернуть обычное расположение, нажми «Сбросить фон и порядок».</p>
          <Link className="inline-flex min-h-11 items-center text-accent" to="/settings">Настроить главную</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="font-semibold">Личный сюрприз</h2>
          <p>Получатель увидит коробку сразу. Текст станет доступен после распаковки в назначенный день. Монеты не тратятся, а в отправленных видна дата открытия.</p>
          <Link className="inline-flex min-h-11 items-center text-accent" to="/mail">Семейная почта</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="font-semibold">Один профиль на разных устройствах</h2>
          <p>В настройках выбери цвет и главную страницу. Прежний вид можно перенести кнопкой «Сохранить текущий вид». Старые шаблоны сохрани повторно. Для прежних звёзд нажми «Сохранить звёзды в профиле» в приключении Искры.</p>
          <Link className="inline-flex min-h-11 items-center text-accent" to="/settings">Настроить оформление</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="font-semibold">Ваши успехи и планы</h2>
          <p>Переключай дела и монеты за 7 или 30 дней. В календаре раскрой «Нагрузка семьи», чтобы сравнить плановые минуты за день или неделю.</p>
          <div className="flex flex-wrap gap-4 text-accent"><Link to="/pulse">Активность и медали</Link><Link to="/calendar">Календарь</Link></div>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="font-semibold">Копим всей семьёй</h2>
          <p>Пока награда не подтверждена, введи сумму и нажми «Вернуть себе», чтобы вернуть свой вклад. При отмене сбора монеты вернутся всем. После получения награды администратор закрывает цель.</p>
          <Link className="inline-flex min-h-11 items-center text-accent" to="/goals">Копилка и итоги недели</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="font-semibold">Искра растёт вместе с семьёй</h2>
          <p>Покорми Искру и нажми на шкалу под лисёнком. За 15 съеденных угощений появится рюкзак, за 25 — фонарь, за 40 — корона. Награды останутся у семьи в следующем месяце. Звёзды приключения сохраняются в твоём профиле на текущий месяц.</p>
          <Link className="inline-flex min-h-11 items-center text-accent" to="/expedition">К Искре и приключению</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="font-semibold">Общая доска</h2>
          <p>Открой «Семья», чтобы добавить покупки, закрепить записку или выбрать фильм голосованием. В календаре выбери дату для нового дела.</p>
          <Link className="inline-flex min-h-11 items-center text-accent" to="/board">Открыть доску</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="font-semibold">Своя главная</h2>
          <p>«Ясный день» показывает дела в начале страницы. «Вместе с Искрой» встречает лисёнком. «Живая тропа» начинает день с панорамы лагеря. Лента и напоминания открываются сверху.</p>
          <Link className="inline-flex min-h-11 items-center text-accent" to="/settings">Выбрать оформление</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="font-semibold">Одно дело и таймер</h2>
          <p>На «Сегодня» нажми «Одно дело». Выбери задание, возьми его из очереди и нажми «Начать». Войди с другого устройства в тот же профиль и открой «Сегодня». Подожди до 10 секунд. Если раньше отсчёт был только на устройстве, открой то же дело и нажми «Перенести таймер с устройства». Для управления нужна сеть. После сигнала на экране добавь 5 минут или отметь выполнение.</p>
          <Link className="inline-flex min-h-11 items-center text-accent" to="/today">Выбрать дело</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="font-semibold">Планы и благодарности</h2>
          <p>В календаре выбери день и имя, чтобы увидеть занятость. В ленте под выполненным делом нажми «Сказать спасибо». За 1, 5 и 20 благодарностей открываются значки.</p>
          <div className="flex flex-wrap gap-3 text-accent"><Link to="/calendar">Календарь семьи</Link><Link to="/feed">Лента</Link></div>
        </Card>
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><TaskArtwork image="dishes" /><h2 className="text-lg font-semibold">Дело на свободную минуту</h2></div>
          <p className="text-sm text-mist-300">На «Сегодня» раскрой «Подобрать дело» и выбери 5, 15 или 30 минут. В подборку попадут дела с указанной длительностью до этого времени. Нажми «Все», чтобы снять ограничение. Кнопки «Мои» и «Очередь» ведут к полным спискам.</p>
          <Link to="/today" className="inline-flex min-h-11 items-center text-accent">Подобрать дело</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><LevelStyleArt reward={{ kind: 'camp', code: 'camp_lantern' }} /><h2 className="text-lg font-semibold">Следующая награда</h2></div>
          <p className="text-sm text-mist-300">Посмотри под шкалой опыта, какой предмет откроется следующим. Каждые 20 опыта за месяц дают награду. Нажми «Получить» и выбери свободное место. Бонус действует до конца месяца, пока предмет в лагере.</p>
          <Link to="/expedition" className="inline-flex min-h-11 items-center text-accent">Посмотреть награду</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="text-lg font-semibold">Лагерь месяца</h2>
          <RouteArt theme="forest" />
          <p className="text-sm text-mist-300">В разделе «Лагерь на следующий месяц» выбери одну из трёх тем. Победившая тема включится 1-го числа. До этой даты голос можно изменить.</p>
          <Link to="/expedition" className="inline-flex min-h-11 items-center text-accent hover:underline">Проголосовать за лагерь</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <h2 className="text-lg font-semibold">Месячная открытка</h2>
          <RouteArt theme="space" />
          <p className="text-sm text-mist-300">Закройте вместе 45 ежедневных дел вовремя за месяц. После окончания месяца открытка появится в альбоме. В лагере видны семейный счётчик и личная цель в 8 дней участия.</p>
          <Link to="/album" className="inline-flex min-h-11 items-center text-accent hover:underline">Открыть альбом</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><TaskArtwork image="cooking" /><h2 className="text-lg font-semibold">Награды за дела</h2></div>
          <p className="text-sm text-mist-300">Разница по выполненным делам записана отдельными строками в истории прогресса. В совместных делах цена применяется к каждому участнику.</p>
          <Link to="/progress/history" className="inline-flex min-h-11 items-center text-accent hover:underline">Открыть историю прогресса</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><RewardArtwork illustration="chest" /><h2 className="text-lg font-semibold">Призы за монеты</h2></div>
          <p className="text-sm text-mist-300">Обычные призы доступны по балансу. В «Призах» можно выбрать цель, расположить каталог по цене и обменять накопленные монеты.</p>
          <Link to="/rewards" className="inline-flex min-h-11 items-center text-accent hover:underline">Открыть призы</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><LevelStyleArt reward={{ kind: 'camp', code: 'camp_lantern' }} /><h2 className="text-lg font-semibold">Оформление за опыт</h2></div>
          <p className="text-sm text-mist-300">Флажки, фонари и рамки открываются, когда набирается указанный опыт. Посмотри доступные варианты в «Моём оформлении».</p>
          <Link to="/levels" className="inline-flex min-h-11 items-center text-accent hover:underline">Выбрать оформление</Link>
        </Card>
        <Card className="camp-panel space-y-3">
          <div className="flex items-center gap-3"><TaskArtwork image="book" /><h2 className="text-lg font-semibold">Оценки Алёши</h2></div>
          <p className="text-sm text-mist-300">Открой «Сравнение семьи» → «Записать оценку Алёше». За пятёрку начисляется 10 монет и 12 опыта, за четвёрку — 5 монет и 6 опыта.</p>
          <Link to="/family" className="inline-flex min-h-11 items-center text-accent hover:underline">Записать оценку</Link>
        </Card>
      </div>
    </section>
  )
}
