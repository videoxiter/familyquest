import { useEffect,useRef,useState } from 'react'
import { rpc } from '../lib/api'
import { bond,shots,saveShots,type Mood,type Moment } from '../lib/petFeelings'
import type { RoomState } from './LivingRoom'

export type Circle={bonds:Record<string,number>;win:string|null}
export function usePetCircle(state:RoomState,id:string,circle:Circle){
  const tokens=['fox',...state.guests.map(g=>g.token)]
  const [moods,set]=useState<Mood[]>(()=>tokens.map(()=>state.house.phase==='night'?'sleep':'curious'))
  const [error,warn]=useState('')
  const [photo,show]=useState('')
  const [scores,update]=useState(circle.bonds)
  const ref=useRef(scores)
  const win=useRef(circle.win)
  useEffect(()=>{win.current=circle.win},[circle.win])
  function merge(next:Record<string,number>){
    const values={...ref.current}
    for(const [k,n] of Object.entries(next))values[k]=Math.max(values[k]??0,n)
    ref.current=values;update(values)
  }
  useEffect(()=>{merge(circle.bonds)},[circle.bonds])
  const hearts=(i:number,j:number)=>ref.current[bond(tokens[i],tokens[j])]??0
  const mood=(i:number,m:Mood)=>set(last=>last.map((v,j)=>j===i?m:v))
  function moment({pair}:Moment){
    if(!pair)return
    const [i,j]=pair
    if(!tokens[i]||!tokens[j]||hearts(i,j)>=6)return
    rpc<Record<string,number>>('room_bonds',{p_a:tokens[i],p_b:tokens[j]}).then(next=>{
      merge(next);warn('')
    }).catch(()=>warn('Не удалось сохранить дружбу. Проверь связь и состав гостей.'))
  }
  function capture(event:Moment,photo:()=>string){
    const day=state.house.date
    const key=event.key==='first'?event.key+tokens.slice().sort().join(','):
      event.key==='cheer'?'win'+win.current:day+event.key
    try{
      const list=shots(id)
      if(list.some(s=>s.id===key))return
      saveShots(id,[{id:key,title:event.title,day,image:photo()},...list])
      show('В альбоме · '+event.title)
    }catch{show('Снимок не сохранён. Проверь свободное место в браузере.')}
  }
  return {moods,error,photo,scores,signals:{mood,moment,hearts},capture}
}
