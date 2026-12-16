export const skies=['☀️ Солнечно','☁️ Облачно','❄️ Снег','🌫️ Туман','🍃 Ветер','☁️ Пасмурно','🌧️ Дождь']
export const plots=['Морковь','Клубника','Тыква']
export const phases=['Семена','Росток','Листья','Цветение','Урожай']
export const parks=['Пруд с рыбками','Мостик','Летняя кухня','Бассейн','Детская площадка','Фонтан','Парк','Обсерватория']
export const wildlife=['bird','butterfly','squirrel','hedgehog','lights','umbrella','shelter','fire','snowman','shovel','splash','sunbathe','shade','tend'] as const
export const party=['facade','tree','garland','table','gifts','toast','salute'] as const
export const cues={
  bird:'Кормит птиц',butterfly:'Любуется бабочками',squirrel:'Угощает белочку',hedgehog:'Встречает ёжика',lights:'Ловит светлячков',
  umbrella:'Под зонтом',shelter:'Под крышей',fire:'Греется у камина',snowman:'Лепит снеговика',shovel:'Чистит дорожку',splash:'Прыгает по лужам',
  sunbathe:'Принимает солнечные ванны',shade:'В тени деревьев',tend:'Ухаживает за грядками',
  facade:'Украшает фасад',tree:'Ставит ёлку',garland:'Вешает гирлянду',table:'Накрывает стол',gifts:'Кладёт подарки',toast:'Встречает Новый год',salute:'Смотрит салют',park:'Строит за беседкой'
}
export type Cue=keyof typeof cues
export type Land={
  revision:number;sky:{season:number;hour:number;minute:number;weather:number;previous:number;phase:number;newyear:boolean}
  plots:({seed:number;stage:number;done:number;seconds:number;care:number}|null)[]
  festive:number;year:number;completed:number[];project:number|null;points:number;votes:number[];mine:number|null;deadline:number|null
}
export function site(i:number){return {x:-33+(i%4)*3.9,z:i<4?3.9:9.1}}
export function activitySpot(c:Cue,i:number,n:number,project:number):[number,number,number]{
  const side=(i-(n-1)/2)*1.48
  if(c==='park'){const p=site(project);return [p.x+side,0,p.z+1.6]}
  if(c==='fire')return [-6.4+side,0,1.35]
  if(c==='table')return [6.4+side,0,1.6]
  if(c==='bird'||c==='squirrel')return [14.3+side,0,6.65]
  if(c==='shelter')return [-15+side,0,6.87]
  if(['tend','butterfly','lights','hedgehog','shade'].includes(c))return [(c==='shade'?5.1:6.5)+side,0,c==='shade'?5.81:7.09]
  if(c==='snowman')return [-1.45+side+(side>0?.59:-.59),0,5.95]
  return [-1+side,0,6.2+(i%2)*.24]
}
