export const milestones = [
  [1,'Знакомство','Основная способность'],
  [5,'Приятель','Шарф и приветствие'],
  [10,'Друг','Вторая способность'],
  [15,'Хороший друг','Звезда и любимая игрушка'],
  [20,'Верный спутник','Фирменный трюк'],
  [30,'Лучший друг','Корона и парадный плащ'],
  [40,'Неразлучные друзья','Игра вдвоём'],
  [50,'Легендарный спутник','Северное сияние'],
] as const

export function friendship(done:number){
  const level=Math.min(50,Math.max(1,done))
  const next=milestones.find(m=>m[0]>level)
  const current=milestones.filter(m=>m[0]<=level).at(-1)!
  return {level,current,next,remaining:next?next[0]-done:0}
}

export const traits = {
  rabbit:['Давай наперегонки до первой морковки!','Прыг-скок! Ещё одно дело позади!','Ушки щекотно!','Короткая дорожка','🥕','Пружинка'],
  owl:['У меня уже открыт блокнот. Что сегодня в планах?','Ставлю красивую галочку!','Ух-ты! Ещё за ушком!','Обзор дня','📚','Поклон'],
  squirrel:['Есть идея, на что будем копить?','Ещё одна победа в дупле!','Угощу тебя орешком!','План накоплений','🌰','Танец хвоста'],
  cat:['Мур-р! Я оставил тебе местечко у окна.','Заслужили передышку. Мур-р!','Ещё немножко, пожалуйста…','Уютная пауза','🧶','Потягушки'],
  penguin:['Лёд блестит. Потренируем память?','Дай ласту! Мы справились!','Щекотно под крылом!','Ледяной узор','🐟','Скольжение'],
} as const

export function fitTasks<T extends {duration_minutes?:number|null}>(ordered:T[],minutes:number){
  const plan:T[]=[]
  for(const task of ordered){
    const time=task.duration_minutes
    if(time && time>0 && time<=minutes){
      plan.push(task)
      minutes-=time
    }
  }
  return plan
}
