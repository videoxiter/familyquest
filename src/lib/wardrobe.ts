import { useQuery } from '@tanstack/react-query'
import type { Kind } from '../components/Animal'
import { rpc } from './api'

export const sections = {
  hat:['Шапки',{beret:'Берет',wizard:'Волшебник',winter:'Новогодний колпак',crown:'Корона'}],
  eyes:['Очки',{round:'Круглые',sun:'Солнечные'}],
  scarf:['Шарфы',{mint:'Мятный',red:'Вишнёвый',blue:'Небесный'}],
  badge:['Значки',{bow:'Бант',star:'Звезда'}],
  coat:['Одежда',{sweater:'Свитер',cape:'Плащ'}],
  back:['За спиной',{bag:'Рюкзак',wings:'Крылья'}],
  sky:['Фон',{forest:'Лес',space:'Космос',aurora:'Северное сияние'}],
  spark:['Эффекты',{snow:'Снежинки',lights:'Светлячки'}],
} as const
export type Section=keyof typeof sections
export type Look=Partial<Record<Section,string>>
export type Closet={
  outfits:Partial<Record<Kind,Record<number,Look>>>
  worn:Partial<Record<Kind,number>>
  december:boolean;winter:boolean;revision:number
}
export const levels:Record<string,number>={mint:5,red:5,blue:5,star:15,cape:30,crown:30,aurora:50}
export const scarves:Record<string,string>={mint:'#0ab99d',red:'#dd2747',blue:'#49a4ff'}
export const wardrobeKey=(id:string)=>['wardrobe',id]
export function useWardrobe(id:string){
  return useQuery({queryKey:wardrobeKey(id),queryFn:()=>rpc<Closet>('my_wardrobe'),staleTime:15000,refetchInterval:60000})
}
export function worn(data:Closet|undefined,kind:Kind){
  return data?.outfits[kind]?.[data.worn[kind]??1]
}
export function outfit(done:number,look?:Look):Look{
  const result:Look={scarf:done>=5?'mint':'none',badge:done>=15?'star':'none',hat:done>=30?'crown':'none',
    coat:done>=30?'cape':'none',sky:done>=50?'aurora':'none',back:'none',eyes:'none',spark:'none'}
  for(const key of Object.keys(look??{}) as Section[]){
    const item=look?.[key]
    if(item)result[key]=item
  }
  return result
}
