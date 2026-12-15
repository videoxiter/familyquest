export const rooms=['Весь дом','Гостиная','Кухня','Спальня','Игровая','Двор','Сад','Оранжерея','Прихожая','Прачечная','Ванная','Учебная','Кладовая','Беседка','Фруктовый сад']
export const seasons=['Зима','Весна','Лето','Осень']
export const ingredients={flour:'Мука',milk:'Молоко',honey:'Мёд',apple:'Яблоко',carrot:'Морковь',potato:'Картофель',fish:'Рыба',crop:'Урожай'}
export type Part=keyof typeof ingredients
export const recipes={
  cookie:['Новогоднее печенье','flour','milk','honey'],
  soup:['Морковный суп','carrot','potato'],
  pie:['Яблочный пирог','apple','flour'],
  fish:['Рыба с картофелем','fish','potato'],
  porridge:['Медовая каша','milk','honey'],
  salad:['Хрустящий салат','carrot','apple'],
  garden:['Садовый десерт','crop','honey']
} as const satisfies Record<string,readonly [string,...Part[]]>
export type Dish=keyof typeof recipes
export const favorite={fox:'pie',rabbit:'soup',cat:'fish',squirrel:'cookie',owl:'porridge',penguin:'salad'} as const
export const crops={carrot:'Морковь',berry:'Клубника',pumpkin:'Тыква'}
export const changes={
  dishes:[2,'Посуда','В мойке','На сушилке'],cooking:[2,'Готовка','Пустой поднос','Готовая выпечка'],
  cleaning:[1,'Уборка внизу','Пыль на полу','Чистый пол'],upstairs:[3,'Уборка наверху','Пыль у кроватей','Чистый пол'],
  bed:[3,'Постель','Смятое покрывало','Заправленная кровать'],laundry:[3,'Стирка','Корзина с бельём','Сложенные вещи'],
  trash:[5,'Мусор','Пакеты во дворе','Убрано'],pet:[1,'Питомцы','Пустая миска','Полная миска'],
  garden:[6,'Растения','Поникшие стебли','Цветы'],yard:[5,'Участок','Листья на дорожке','Дорожка чистая'],
  book:[4,'Учёба','Книги на полу','Книги на полке'],toys:[4,'Игрушки','Мячи на полу','Мячи в корзине'],
  paper:[1,'Документы','Разбросанные листы','Стопка бумаг'],shop:[2,'Покупки','Пустая корзина','Фрукты'],
  family:[1,'Семья','Рамка на стене','Сердце в рамке'],home:[1,'Другие дела','Огоньки ждут','Зажжённые огоньки']
} as const
export type Effect=keyof typeof changes
export type Effects=Partial<Record<Effect,{todo:number;review:number;finished:number}>>
export type Home={effects?:Effects;revision:number;day:string;dish:Dish|null;dinners:number;seed:keyof typeof crops|null;harvest:number;seconds:number|null;picked:string[];done:number;lights:boolean;piano:boolean;greenhouse:boolean}
export type Bedding={bed:number;blanket:number;pillow:number;lamp:number;toy:number}
export const defaultBed:Bedding={bed:0,blanket:0,pillow:0,lamp:0,toy:0}
export type Point3=[number,number,number]
export type Call={zone:number;activity:string;pet?:number}
export function season(day:string){return Math.floor(Number(day.slice(5,7))%12/3)}
export const level=5
export const stair:Point3[]=Array.from({length:15},(_,i)=>[-2.1+i*.3,level*i/14,.56])
export const upstairs=(z:number)=>z===3||z===4||z===10||z===11
export const outdoors=(z:number)=>(z>=5&&z<=7)||z===13||z===14
export const wingCenters=[-15,15,-15,15,23,-15,15]
export const activities=['','У камина','На кухне','Сон','Танцы','На прогулке','На грядке','Среди цветов',
  'Чистит лапы','Стирает','Чистит зубы','Читает','Считает запасы','Пьёт чай','Собирает яблоки']
export const projects=[
  {name:'Кормушка',start:0,cost:5,zone:14},
  {name:'Беседка',start:5,cost:25,zone:13},
  {name:'Фруктовый сад',start:30,cost:30,zone:14},
  {name:'Домик на дереве',start:60,cost:40,zone:14}
]
export function progress(done:number,project:typeof projects[number]){
  return Math.max(0,Math.min(1,(done-project.start)/project.cost))
}
export function spot(zone:number,index:number,activity=''):Point3{
  const x=index*1.76
  if(zone>=8)return [wingCenters[zone-8]-2.46+index*1.64,upstairs(zone)?level:0,outdoors(zone)?7.4:1.55]
  switch(zone){
    case 1:return [-7.88+index*1.52,0,1.58]
    case 2:return [4.08+x,0,1.66]
    case 3:return [-9.36+index*2,level,-.32]
    case 4:return [3.53+x,level,1.47]
    case 5:
      if(activity==='Качели')return [-9.1,0,5.25]
      if(activity==='Горка')return [-6.25,0,5]
      if(activity==='Батут')return [-3.6,0,7.67]
      if(activity==='Песочница')return [-8,0,8.35]
      if(activity==='Санки')return [-5.4,0,6.6]
      return [-2.16+index*1.23,0,5.1+index*.93]
    case 7:return [6.8+index*.99,0,4.52]
    default:return [4.1+index*1.68,0,7.12]
  }
}
// Rooms share a front passage on both floors. Both directions use the same treads.
export function itinerary(from:number,to:number,i:number,activity=''):Point3[]{
  const steps:Point3[]=[]
  const start=spot(from,i),end=spot(to,i,activity)
  const upper=upstairs(from)
  if(from===to&&!outdoors(from))return [end]
  if(from===3)steps.push([start[0],level,1.92])
  if(from===7)steps.push([6,0,4.52],[6,0,6.85])
  if(from===13||from===14)steps.push([start[0],0,6.42])
  if(outdoors(from))steps.push([1,0,6.42],[1,0,2.1])
  if(upper!==upstairs(to)){
    const flight=upper?[...stair].reverse():stair
    const lane=flight.map(([x,y,z]):Point3=>[x,y,z+(upper?-.39:.39)])
    steps.push([lane[0][0],start[1],1.92],...lane,[lane.at(-1)![0],end[1],1.92])
  }
  if(outdoors(to))steps.push([1,0,2.1],[1,0,6.42])
  if((to===5&&end[0]<-3)||to===13||to===14)steps.push([end[0],0,6.42])
  if(to===3)steps.push([end[0],level,1.92])
  if(to===7)steps.push([6,0,6.85],[6,0,4.52])
  steps.push(end)
  return steps
}

export type ProgressSnapshot=Pick<Home,'day'|'effects'>
export function completed(h:ProgressSnapshot,k:Effect){
  const row=h.effects?.[k]
  return row?row.review+row.finished:0
}
export function newScenes(before:ProgressSnapshot,after:ProgressSnapshot){
  if(before.day!==after.day)return []
  return (Object.keys(changes) as Effect[]).filter(k=>completed(after,k)>completed(before,k))
}
export const upgrades=[
  [20,'Цветочные ящики','на обоих этажах'],
  [35,'Фонарики','вдоль дорожки'],
  [60,'Часы с кукушкой','над лестницей'],
  [100,'Цветочная арка','у калитки']
] as const
export const workNames={
  dishes:'Моет посуду',cleaning:'Подметает пол',upstairs:'Подметает наверху',
  garden:'Поливает цветы',laundry:'Стирает бельё',bed:'Стелет одеяло',
  yard:'Сметает листья',book:'Ставит книгу на полку',paper:'Собирает бумаги',
  toys:'Убирает мяч',trash:'Выносит мусор',shop:'Разбирает покупки',
  pet:'Наполняет миску',cooking:'Печёт булочки',family:'Дарит сердце',home:'Зажигает огонёк'
} satisfies Record<Effect,string>
