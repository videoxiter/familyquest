import type {Species} from '../components/petModel'
import type {Effects} from './homeWorld'

export const traits:Record<Species,[number,number,string]>={
  fox:[2,1,'Соберу всех за столом'],rabbit:[14,6,'Пора проверить морковку'],
  penguin:[9,5,'Порядок, а потом на горку!'],squirrel:[12,14,'Проверю запасы'],
  cat:[1,3,'Где самое тёплое местечко?'],owl:[11,4,'Кому почитать вслух?']
}
export const gatherings=[
  [4,'Мяч вдвоём','Лови мяч!','Теперь тебе!'],
  [12,'Тяжёлая корзина','Поможешь донести?','Берусь за вторую ручку!'],
  [1,'Плед для друга','Я немного вздремну…','Укрою тебя пледом.'],
  [11,'Чтение вдвоём','Почитаем вместе?','Я переверну страницу!'],
  [1,'Дай пять','Отличная команда!','Дай пять!'],
  [2,'Праздничный ужин','Сегодня мы молодцы!','Давайте танцевать!'],
  [2,'Печём вместе','Подержишь миску?','А я перемешаю тесто!'],
  [9,'Развесить бельё','Держи за уголок!','Прищепки у меня!'],
  [14,'Угостить яблоком','Я нашёл яблоко!','Спасибо за угощение!'],
  [2,'Суп для друга','Ты проголодался?','Давай попробуем суп!'],
  [2,'Моем и вытираем','Я помою тарелки!','Я их вытру!'],
  [11,'Рисуем вместе','Нарисуем солнышко?','А я добавлю лучи!'],
  [1,'Поддержать друга','Я рядом!','Спасибо за заботу!'],
] as const
export const nightHour=(hour:number)=>hour>=22||hour<6
export function routine(hour:number){
  return nightHour(hour)?3:hour<7?10:hour<9?2:hour<11?11:hour<12?6:hour<14?2:hour<15?1:hour<17?4:hour<19?9:hour<20?2:hour<21?1:10
}
export function familyClock(zone:string){
  const fmt=new Intl.DateTimeFormat('ru-RU',{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'})
  return (ms:number)=>{
    const [hour,min]=fmt.format(ms).split(':').map(Number)
    return hour+min/60
  }
}
export type Needs={energy:number;food:number;play:number;company:number}
export function initialNeeds(i:number):Needs{
  return {energy:84-i*9,food:59+i*8,play:46+i*10,company:55-i*6}
}
export function advance(n:Needs,zone:number,moving:boolean,together:boolean,dt:number){
  const add=(v:number,rate:number)=>Math.max(0,Math.min(100,v+rate*dt))
  const at=(...places:number[])=>!moving&&places.includes(zone)
  n.energy=add(n.energy,at(3,1)?6:moving?-1.4:-.53)
  n.food=add(n.food,at(2,12,13)?6:-.68)
  n.play=add(n.play,at(4,5,6,7,11,14)?5:-.72)
  n.company=add(n.company,together?7:-.59)
}
export function plan(kind:Species,n:Needs,hour:number,turn:number,index:number,wet:boolean,winter:boolean,greenhouse:boolean,habit:number){
  if(nightHour(hour)||n.energy<18)return 3
  if(n.food<24)return 2
  if(n.play<20)return wet?4:5
  const fav=traits[kind]
  const choices=[routine(hour),fav[0],winter?5:6,habit||fav[1],greenhouse?7:14,8,9,10,11,13,12,4,1,3]
  const place=choices[(turn+index*3)%choices.length]
  return wet&&[5,6,13,14].includes(place)?(turn%2?11:8):place
}
export function addHearts(current:Record<string,number>,incoming:Record<string,number>,tokens:string[]){
  const result={...current}
  for(const a of tokens)for(const b of tokens){
    if(!a||!b||a>=b)continue
    const key=a+'|'+b
    if(incoming[key]>0)result[key]=Math.max(result[key]??0,incoming[key])
  }
  return result
}
export function choosePartner(tokens:string[],bonds:Record<string,number>,i:number,round:number){
  const options=tokens.map((token,j)=>({j,value:(bonds[[tokens[i],token].sort().join('|')]??0)+((j+round)%tokens.length)}))
  return options.filter(o=>o.j!==i).sort((a,b)=>b.value-a.value)[0]?.j
}
export function readyToParty(e:Effects|undefined){
  const rows=Object.values(e??{})
  return rows.some(r=>r.finished>0)&&rows.every(r=>!r.todo&&!r.review)
}
export type Entry={at:number;title:string}
export function missed(last:number,now:number,hour:(ms:number)=>number,labels:string[]){
  if(!last||now-last<1800000)return []
  const list:Entry[]=[]
  for(let at=Math.floor(now/1800000)*1800000;at>Math.max(last,now-86400000)&&list.length<4;at-=1800000){
    const title=labels[routine(hour(at))]
    if(title!==list.at(-1)?.title)list.push({at,title})
  }
  return list
}
