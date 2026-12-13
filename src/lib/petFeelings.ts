import type { Species } from '../components/petModel'

export const nature = {
  fox: ['Заботливая','Давай обнимемся!',1.7,'hug','#e77159'],
  rabbit: ['Непоседа','Кто быстрее?',2.4,'race','#cf557a'],
  cat: ['Мечтатель','Спрячемся?',1.45,'hide','#458ab9'],
  owl: ['Знаток','Почитаем?',1.86,'book','#9267bf'],
  penguin: ['Весельчак','Где мой мяч?',1.93,'ball','#297c95'],
  squirrel: ['Искательница','Найди меня!',2.15,'hide','#c36936']
} as const satisfies Record<Species,readonly [string,string,number,string,string]>
export const feelings={
  joy:'😊 Радость', wonder:'😮 Удивление', curious:'🔎 Любопытство', play:'⚽ Хочется играть',
  love:'💕 Нежность', sleep:'🌙 Сонливость', cheer:'🎉 Восторг'
}
export type Mood=keyof typeof feelings
export type Game='hug'|'race'|'hide'|'dance'|'jump'|'sleep'|'cheer'
export type Moment={title:string;key:string;pair?:number[]}
export type Signals={
  mood:(index:number,mood:Mood)=>void
  moment:(event:Moment)=>void
  hearts:(a:number,b:number)=>number
}
export function bond(a:string,b:string){return [a,b].sort().join('|')}
export function rank(n:number){return n>=6?'Неразлучные':n>=3?'Друзья':n?'Приятели':'Знакомство'}

export type Shot={id:string;day:string;title:string;image:string}
export function shots(id:string):Shot[]{
  try{
    const rows=JSON.parse(localStorage.getItem('fq-moments:'+id)??'[]')
    return Array.isArray(rows)?rows.filter(s=>typeof s?.image==='string'&&s.image.startsWith('data:image/jpeg;')):[]
  }catch{return []}
}
export function saveShots(id:string,rows:Shot[]){
  localStorage.setItem('fq-moments:'+id,JSON.stringify(rows.slice(0,12)))
}
