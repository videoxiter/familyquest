import { useQuery } from '@tanstack/react-query'
import { rpc } from './api'

export const backgrounds = {
  default:'Стандартный', forest:'Таинственный лес', winter:'Зимняя сказка',
  space:'Космическое путешествие', dawn:'Горный рассвет', sea:'Морское приключение', city:'Ночной город',
}
export const sections = {
  priority:'Быстрые действия и таймер', tasks:'Списки дел', scene:'Панорама лагеря',
  bank:'Общая копилка', pet:'Искра', summary:'Маршрут и прогресс',
}
export type Block = keyof typeof sections
export type Backdrop = keyof typeof backgrounds
export type HomeView = {backdrop:Backdrop; blocks:Block[]}

export function useHomeView(id:string) {
  return useQuery({
    queryKey:['home-view',id],queryFn:()=>rpc<HomeView>('home_view'),staleTime:15000,refetchInterval:60000,
  })
}
